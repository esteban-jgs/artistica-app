"""Borrar la cuenta como anonimizacion (lote 19), contra una base migrada.

Cada prueba termina en rollback, salvo la de la migracion, que corre alembic aparte.
El almacenamiento y la identidad son falsos. El servicio abre sus propias
transacciones con `sesiones_prueba`, que comparten la conexion de la prueba.
"""

import contextlib
import os
import random
import re
import string
import subprocess
import sys
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from pathlib import Path

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import func, select

from src.api.deps import get_identidad, get_sesiones
from src.core.config import settings
from src.identidad import (
    ErrorIdentidad,
    Identidad,
    construir_identidad,
    obtener_identidad,
)
from src.identidad.falsa import IdentidadFalsa
from src.identidad.supabase import IdentidadSupabase
from src.main import app
from src.models import (
    AccionModeracion,
    Cobro,
    Comentario,
    Consulta,
    Disputa,
    Entregable,
    EstadoCobro,
    EstadoConsulta,
    EstadoPedido,
    Follow,
    LedgerEntry,
    MediaAsset,
    MeGustaComentario,
    Mensaje,
    Obra,
    Pedido,
    PostView,
    Profile,
    Publicacion,
    Reaccion,
    Resena,
    RolPerfil,
    Servicio,
    TipoCobro,
    TipoEntregable,
    TipoPedido,
    TipoServicio,
)
from src.services import eliminacion
from src.storage import AlmacenamientoNoDisponible
from src.storage.falso import AlmacenamientoFalso

API = settings.API_V1_STR
YO = f"{API}/perfiles/yo"
EXPLORAR = f"{API}/feed/explorar"
BUSCAR_PUBLICACIONES = f"{API}/buscar/publicaciones"
BUSCAR_ARTISTAS = f"{API}/buscar/artistas"
RAIZ_BACKEND = Path(__file__).resolve().parents[1]
AHORA = datetime(2026, 11, 11, 12, 0, tzinfo=UTC)
CLAVE = "clave-de-servicio-ultra-secreta"


@pytest.fixture
def identidad_falsa():
    identidad = IdentidadFalsa()
    app.dependency_overrides[get_identidad] = lambda: identidad
    yield identidad
    app.dependency_overrides.pop(get_identidad, None)


@pytest.fixture
def cliente(
    async_client,
    sesion_api,  # noqa: ARG001  por su efecto
    sesiones_prueba,
    almacenamiento_falso,  # noqa: ARG001  por su efecto
    identidad_falsa,  # noqa: ARG001  por su efecto
):
    app.dependency_overrides[get_sesiones] = lambda: sesiones_prueba
    yield async_client
    app.dependency_overrides.pop(get_sesiones, None)


@pytest.fixture
def marca() -> str:
    """Una palabra que nadie mas usa, solo letras para que no la parta el parser."""
    return "zq" + "".join(random.choices(string.ascii_lowercase, k=10))  # noqa: S311  no es criptografico


# Fabricas


async def _agregar(sesion_api, fila):
    sesion_api.add(fila)
    await sesion_api.flush()
    return fila


async def _perfil(sesion_api, rol=RolPerfil.PUBLICO, *, nombre="Ana") -> Profile:
    return await _agregar(
        sesion_api,
        Profile(
            id=uuid.uuid4(),
            handle=f"u{uuid.uuid4().hex[:12]}",
            nombre=nombre,
            bio="Pinto acuarelas",
            provincia="San José",
            categorias=["pintura"],
            rol=rol,
        ),
    )


async def _consulta(sesion_api, cliente: Profile, artista: Profile, estado):
    return await _agregar(
        sesion_api,
        Consulta(cliente_id=cliente.id, artista_id=artista.id, estado=estado),
    )


async def _pedido(sesion_api, cliente: Profile, artista: Profile, estado) -> Pedido:
    consulta = await _consulta(sesion_api, cliente, artista, EstadoConsulta.CONVERTIDA)
    return await _agregar(
        sesion_api,
        Pedido(
            consulta_id=consulta.id,
            cliente_id=cliente.id,
            artista_id=artista.id,
            tipo=TipoPedido.ENCARGO,
            estado=estado,
            descripcion="Retrato",
            monto_total=Decimal("10000.00"),
            tarifa_porcentaje=Decimal("10"),
            anticipo_porcentaje=Decimal("50"),
        ),
    )


async def _medio(
    sesion_api, almacenamiento, dueno: Profile, bucket=None, **campos
) -> MediaAsset:
    bucket = bucket or settings.BUCKET_MEDIOS
    ruta = f"{dueno.id}/{uuid.uuid4()}.webp"
    medio = await _agregar(
        sesion_api,
        MediaAsset(
            id=uuid.uuid4(),
            propietario_id=dueno.id,
            tipo="imagen",
            storage_path=ruta,
            thumbnail_path=ruta.replace(".webp", "_min.jpg"),
            bucket=bucket,
            content_type="image/webp",
            tamano_bytes=10,
            subido_en=AHORA,
            **campos,
        ),
    )
    await almacenamiento.subir(bucket, medio.storage_path, b"x", "image/webp")
    await almacenamiento.subir(bucket, medio.thumbnail_path, b"x", "image/jpeg")
    return medio


async def _contar(sesion_api, modelo, *condiciones) -> int:
    stmt = select(func.count()).select_from(modelo).where(*condiciones)
    return (await sesion_api.execute(stmt)).scalar_one()


async def _recargar(sesion_api, modelo, fila_id):
    stmt = select(modelo).where(modelo.id == fila_id)
    return (
        await sesion_api.execute(stmt.execution_options(populate_existing=True))
    ).scalar_one()


async def _eliminar(cliente, confirmacion="ELIMINAR"):
    return await cliente.request("DELETE", YO, json={"confirmacion": confirmacion})


# Una cuenta con todo


async def test_01_una_cuenta_con_todo_queda_anonimizada_y_sin_contenido_visible(  # noqa: PLR0915  es una sola historia larga
    cliente,
    sesion_api,
    autenticar_como,
    almacenamiento_falso,
    identidad_falsa,
    marca,
):
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    otra = await _perfil(sesion_api, RolPerfil.ARTISTA)
    seguidor = await _perfil(sesion_api)
    handle_original = artista.handle

    foto = await _medio(sesion_api, almacenamiento_falso, artista)
    artista.avatar_medio_id = foto.id
    obra = await _agregar(
        sesion_api, Obra(id=uuid.uuid4(), artista_id=artista.id, titulo="Colibri")
    )
    medio_obra = await _medio(
        sesion_api, almacenamiento_falso, artista, obra_id=obra.id
    )
    servicio = await _agregar(
        sesion_api,
        Servicio(
            id=uuid.uuid4(),
            artista_id=artista.id,
            titulo="Retrato",
            precio_base=Decimal("10000"),
            tipo=TipoServicio.ENCARGO,
            activo=True,
        ),
    )
    publicacion = await _agregar(
        sesion_api,
        Publicacion(id=uuid.uuid4(), artista_id=artista.id, texto=f"Acuarela {marca}"),
    )
    medio_pub = await _medio(
        sesion_api, almacenamiento_falso, artista, publicacion_id=publicacion.id
    )
    ajena = await _agregar(
        sesion_api, Publicacion(id=uuid.uuid4(), artista_id=otra.id, texto="Ajena")
    )
    mi_comentario = await _agregar(
        sesion_api,
        Comentario(
            id=uuid.uuid4(),
            publicacion_id=ajena.id,
            profile_id=artista.id,
            texto="Que linda",
        ),
    )
    comentario_ajeno = await _agregar(
        sesion_api,
        Comentario(
            id=uuid.uuid4(),
            publicacion_id=ajena.id,
            profile_id=otra.id,
            texto="Gracias",
        ),
    )
    await _agregar(sesion_api, Follow(seguidor_id=seguidor.id, seguido_id=artista.id))
    await _agregar(sesion_api, Follow(seguidor_id=artista.id, seguido_id=otra.id))
    await _agregar(sesion_api, Follow(seguidor_id=otra.id, seguido_id=seguidor.id))
    await _agregar(
        sesion_api,
        Reaccion(publicacion_id=ajena.id, profile_id=artista.id, tipo="me_gusta"),
    )
    await _agregar(
        sesion_api,
        Reaccion(publicacion_id=ajena.id, profile_id=seguidor.id, tipo="me_gusta"),
    )
    await _agregar(
        sesion_api,
        MeGustaComentario(comentario_id=comentario_ajeno.id, profile_id=artista.id),
    )
    await _agregar(
        sesion_api,
        PostView(
            publicacion_id=ajena.id, profile_id=artista.id, dia=date(2026, 11, 10)
        ),
    )
    abierta = await _consulta(sesion_api, seguidor, artista, EstadoConsulta.ABIERTA)
    cotizada = await _consulta(sesion_api, artista, otra, EstadoConsulta.COTIZADA)
    convertida = await _consulta(
        sesion_api, seguidor, artista, EstadoConsulta.CONVERTIDA
    )
    mensaje = await _agregar(
        sesion_api,
        Mensaje(consulta_id=abierta.id, remitente_id=artista.id, texto="Hola"),
    )
    ids_archivos = [
        (m.bucket, ruta)
        for m in (foto, medio_obra, medio_pub)
        for ruta in (m.storage_path, m.thumbnail_path)
    ]
    assert all(almacenamiento_falso.existe(*a) for a in ids_archivos)

    # Antes, todo se ve
    autenticar_como(seguidor.id)
    r = await cliente.get(BUSCAR_PUBLICACIONES, params={"q": marca})
    assert [p["id"] for p in r.json()["items"]] == [str(publicacion.id)]
    assert (await cliente.get(f"{API}/perfiles/{handle_original}")).status_code == 200

    autenticar_como(artista.id)
    r = await _eliminar(cliente)

    assert r.status_code == 200, r.text
    assert r.json() == {"eliminada": True, "acceso_revocado": True}
    assert identidad_falsa.borrados == [artista.id]

    perfil = await _recargar(sesion_api, Profile, artista.id)
    assert perfil.handle == f"eliminada_{artista.id.hex[:16]}"
    assert len(perfil.handle) == 26
    assert re.fullmatch(r"[a-z0-9_]{3,30}", perfil.handle)
    assert perfil.nombre == "Cuenta eliminada"
    assert perfil.bio is None
    assert perfil.provincia is None
    assert perfil.categorias == []
    assert perfil.avatar_medio_id is None
    assert perfil.eliminado_en is not None

    for modelo, fila in (
        (Obra, obra),
        (Servicio, servicio),
        (Publicacion, publicacion),
        (Comentario, mi_comentario),
        (MediaAsset, foto),
        (MediaAsset, medio_obra),
        (MediaAsset, medio_pub),
    ):
        assert (await _recargar(sesion_api, modelo, fila.id)).deleted_at is not None
    # Lo ajeno no se toca
    assert (await _recargar(sesion_api, Publicacion, ajena.id)).deleted_at is None
    assert (
        await _recargar(sesion_api, Comentario, comentario_ajeno.id)
    ).deleted_at is None

    # Relaciones sociales: se van las de la cuenta, quedan las demas
    assert (
        await _contar(
            sesion_api,
            Follow,
            (Follow.seguidor_id == artista.id) | (Follow.seguido_id == artista.id),
        )
        == 0
    )
    assert await _contar(sesion_api, Follow, Follow.seguidor_id == otra.id) == 1
    assert await _contar(sesion_api, Reaccion, Reaccion.profile_id == artista.id) == 0
    assert await _contar(sesion_api, Reaccion, Reaccion.profile_id == seguidor.id) == 1
    assert (
        await _contar(
            sesion_api, MeGustaComentario, MeGustaComentario.profile_id == artista.id
        )
        == 0
    )
    assert await _contar(sesion_api, PostView, PostView.profile_id == artista.id) == 0

    # Consultas: las vivas se descartan, la convertida queda
    assert (await _recargar(sesion_api, Consulta, abierta.id)).estado == (
        EstadoConsulta.DESCARTADA
    )
    assert (await _recargar(sesion_api, Consulta, cotizada.id)).estado == (
        EstadoConsulta.DESCARTADA
    )
    assert (await _recargar(sesion_api, Consulta, convertida.id)).estado == (
        EstadoConsulta.CONVERTIDA
    )
    # Los mensajes se conservan
    assert (await _recargar(sesion_api, Mensaje, mensaje.id)).remitente_id == artista.id

    # Los archivos publicos se borraron del almacenamiento
    assert not any(almacenamiento_falso.existe(*a) for a in ids_archivos)

    # Registro de auditoria
    accion = (
        await sesion_api.execute(
            select(AccionModeracion).where(AccionModeracion.objetivo_id == artista.id)
        )
    ).scalar_one()
    assert accion.moderador_id is None
    assert accion.objetivo_tipo == "perfil"
    assert accion.accion == "cuenta_eliminada"

    # Ya no se ve en ningun lado
    autenticar_como(seguidor.id)
    r = await cliente.get(BUSCAR_PUBLICACIONES, params={"q": marca})
    assert r.json()["items"] == []
    r = await cliente.get(EXPLORAR)
    assert str(publicacion.id) not in {p["id"] for p in r.json()["items"]}
    for handle in (handle_original, perfil.handle):
        assert (await cliente.get(f"{API}/perfiles/{handle}")).status_code == 404
    r = await cliente.get(BUSCAR_ARTISTAS, params={"q": "Cuenta eliminada"})
    assert str(artista.id) not in {a["id"] for a in r.json()["items"]}


# Dinero


async def test_02_los_registros_de_dinero_quedan_intactos_y_el_entregable_tambien(
    cliente,
    sesion_api,
    autenticar_como,
    almacenamiento_falso,
    identidad_falsa,
):
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    comprador = await _perfil(sesion_api)
    pedido = await _pedido(sesion_api, comprador, artista, EstadoPedido.COMPLETADO)
    cobro = await _agregar(
        sesion_api,
        Cobro(
            pedido_id=pedido.id,
            tipo=TipoCobro.TOTAL,
            estado=EstadoCobro.CAPTURADO,
            monto=Decimal("10000.00"),
            pasarela="falsa",
            referencia_pasarela=f"ref-{uuid.uuid4()}",
            capturado_en=AHORA,
        ),
    )
    asiento = await _agregar(
        sesion_api,
        LedgerEntry(
            pedido_id=pedido.id,
            cobro_id=cobro.id,
            profile_id=artista.id,
            clave=f"clave-{uuid.uuid4()}",
            tipo_evento="captura",
            monto_bruto=Decimal("10000.00"),
            monto_neto_artista=Decimal("9000.00"),
            ocurrido_en=AHORA,
        ),
    )
    disputa = await _agregar(
        sesion_api,
        Disputa(pedido_id=pedido.id, abierta_por_id=comprador.id, motivo="Tarde"),
    )
    resena = await _agregar(
        sesion_api,
        Resena(
            pedido_id=pedido.id,
            autor_id=comprador.id,
            destinatario_id=artista.id,
            calificacion=5,
            texto="Excelente",
        ),
    )
    final = await _medio(
        sesion_api,
        almacenamiento_falso,
        artista,
        bucket=settings.BUCKET_ENTREGABLES,
    )
    entregable = await _agregar(
        sesion_api,
        Entregable(
            pedido_id=pedido.id, media_asset_id=final.id, tipo=TipoEntregable.FINAL
        ),
    )
    # Un entregable en el bucket publico, por error de datos, tampoco se toca
    raro = await _medio(sesion_api, almacenamiento_falso, artista)
    await _agregar(
        sesion_api,
        Entregable(
            pedido_id=pedido.id,
            media_asset_id=raro.id,
            tipo=TipoEntregable.VISTA_PREVIA,
        ),
    )

    autenticar_como(artista.id)
    r = await _eliminar(cliente)

    assert r.status_code == 200, r.text
    assert identidad_falsa.borrados == [artista.id]
    perfil = await _recargar(sesion_api, Profile, artista.id)
    assert perfil.nombre == "Cuenta eliminada"

    # El pedido sigue apuntando al perfil anonimizado
    pedido_despues = await _recargar(sesion_api, Pedido, pedido.id)
    assert pedido_despues.artista_id == artista.id
    assert pedido_despues.estado == EstadoPedido.COMPLETADO
    assert pedido_despues.monto_total == Decimal("10000.00")
    cobro_despues = await _recargar(sesion_api, Cobro, cobro.id)
    assert cobro_despues.estado == EstadoCobro.CAPTURADO
    assert cobro_despues.monto == Decimal("10000.00")
    asiento_despues = await _recargar(sesion_api, LedgerEntry, asiento.id)
    assert asiento_despues.profile_id == artista.id
    assert asiento_despues.monto_neto_artista == Decimal("9000.00")
    assert (await _recargar(sesion_api, Disputa, disputa.id)).motivo == "Tarde"
    assert (await _recargar(sesion_api, Resena, resena.id)).deleted_at is None
    assert (await _recargar(sesion_api, Entregable, entregable.id)).pedido_id == (
        pedido.id
    )

    # El archivo final es lo que el cliente compro: ni la fila ni el objeto
    assert (await _recargar(sesion_api, MediaAsset, final.id)).deleted_at is None
    assert almacenamiento_falso.existe(final.bucket, final.storage_path)
    assert (await _recargar(sesion_api, MediaAsset, raro.id)).deleted_at is None
    assert almacenamiento_falso.existe(raro.bucket, raro.storage_path)


async def test_23_una_subida_privada_sin_entregar_se_retira_y_el_entregable_no(
    cliente,
    sesion_api,
    autenticar_como,
    almacenamiento_falso,
):
    """DT41: el bucket privado tambien se limpia, salvo lo que se entrego."""
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    comprador = await _perfil(sesion_api)
    pedido = await _pedido(sesion_api, comprador, artista, EstadoPedido.COMPLETADO)
    suelta = await _medio(
        sesion_api, almacenamiento_falso, artista, bucket=settings.BUCKET_ENTREGABLES
    )
    final = await _medio(
        sesion_api, almacenamiento_falso, artista, bucket=settings.BUCKET_ENTREGABLES
    )
    await _agregar(
        sesion_api,
        Entregable(
            pedido_id=pedido.id, media_asset_id=final.id, tipo=TipoEntregable.FINAL
        ),
    )

    autenticar_como(artista.id)
    r = await _eliminar(cliente)

    assert r.status_code == 200, r.text
    assert (await _recargar(sesion_api, MediaAsset, suelta.id)).deleted_at is not None
    assert not almacenamiento_falso.existe(suelta.bucket, suelta.storage_path)
    assert not almacenamiento_falso.existe(suelta.bucket, suelta.thumbnail_path)
    assert (await _recargar(sesion_api, MediaAsset, final.id)).deleted_at is None
    assert almacenamiento_falso.existe(final.bucket, final.storage_path)


# Validaciones


@pytest.mark.parametrize("lado", ["cliente", "artista"])
async def test_03_un_pedido_activo_impide_eliminar_y_no_cambia_nada(
    cliente,
    sesion_api,
    autenticar_como,
    almacenamiento_falso,
    identidad_falsa,
    lado,
):
    yo = await _perfil(sesion_api, RolPerfil.ARTISTA)
    otro = await _perfil(sesion_api, RolPerfil.ARTISTA)
    publicacion = await _agregar(
        sesion_api, Publicacion(id=uuid.uuid4(), artista_id=yo.id, texto="Hola")
    )
    medio = await _medio(sesion_api, almacenamiento_falso, yo)
    # Dos activos y uno terminado: se cuentan solo los activos
    partes = (yo, otro) if lado == "cliente" else (otro, yo)
    await _pedido(sesion_api, *partes, EstadoPedido.EN_PROCESO)
    await _pedido(sesion_api, *partes, EstadoPedido.EN_DISPUTA)
    await _pedido(sesion_api, *partes, EstadoPedido.CANCELADO)
    autenticar_como(yo.id)

    r = await _eliminar(cliente)

    assert r.status_code == 409
    assert "2 pedidos activos" in r.json()["detail"]
    assert "cancelalos" in r.json()["detail"]
    perfil = await _recargar(sesion_api, Profile, yo.id)
    assert perfil.eliminado_en is None
    assert perfil.nombre == "Ana"
    assert (await _recargar(sesion_api, Publicacion, publicacion.id)).deleted_at is None
    assert (await _recargar(sesion_api, MediaAsset, medio.id)).deleted_at is None
    assert almacenamiento_falso.existe(medio.bucket, medio.storage_path)
    assert identidad_falsa.borrados == []
    assert (
        await _contar(
            sesion_api, AccionModeracion, AccionModeracion.objetivo_id == yo.id
        )
        == 0
    )


async def test_04_un_solo_pedido_activo_se_dice_en_singular(
    cliente, sesion_api, autenticar_como
):
    yo = await _perfil(sesion_api)
    otro = await _perfil(sesion_api, RolPerfil.ARTISTA)
    await _pedido(sesion_api, yo, otro, EstadoPedido.COTIZADO)
    autenticar_como(yo.id)

    r = await _eliminar(cliente)

    assert r.status_code == 409
    assert "1 pedido activo" in r.json()["detail"]


async def test_05_un_admin_no_se_elimina(
    cliente, sesion_api, autenticar_como, identidad_falsa
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    autenticar_como(admin.id)

    r = await _eliminar(cliente)

    assert r.status_code == 422
    assert (await _recargar(sesion_api, Profile, admin.id)).eliminado_en is None
    assert identidad_falsa.borrados == []


async def test_06_una_segunda_eliminacion_da_409(
    cliente, sesion_api, autenticar_como, identidad_falsa
):
    yo = await _perfil(sesion_api)
    autenticar_como(yo.id)
    assert (await _eliminar(cliente)).status_code == 200

    r = await _eliminar(cliente)

    assert r.status_code == 409
    assert identidad_falsa.borrados == [yo.id]
    acciones = await _contar(
        sesion_api, AccionModeracion, AccionModeracion.objetivo_id == yo.id
    )
    assert acciones == 1


@pytest.mark.parametrize("confirmacion", ["eliminar", "BORRAR", "", " ELIMINAR"])
async def test_07_otra_palabra_de_confirmacion_da_422_y_no_cambia_nada(
    cliente, sesion_api, autenticar_como, identidad_falsa, confirmacion
):
    yo = await _perfil(sesion_api)
    autenticar_como(yo.id)

    r = await _eliminar(cliente, confirmacion)

    assert r.status_code == 422
    assert (await _recargar(sesion_api, Profile, yo.id)).eliminado_en is None
    assert identidad_falsa.borrados == []
    # Sin cuerpo tampoco
    assert (await cliente.delete(YO)).status_code == 422


async def test_08_sin_token_da_401_y_sin_perfil_da_404(
    cliente, autenticar_como, identidad_falsa
):
    assert (await _eliminar(cliente)).status_code in (401, 403)

    autenticar_como(uuid.uuid4())
    assert (await _eliminar(cliente)).status_code == 404
    assert identidad_falsa.borrados == []


async def test_09_una_cuenta_suspendida_tambien_puede_eliminarse(
    cliente, sesion_api, autenticar_como
):
    yo = await _perfil(sesion_api)
    yo.suspendido_en = AHORA
    await sesion_api.flush()
    autenticar_como(yo.id)

    r = await _eliminar(cliente)

    assert r.status_code == 200, r.text


# Acceso


async def test_10_con_un_token_vigente_la_cuenta_eliminada_ya_no_entra(
    cliente, sesion_api, autenticar_como
):
    yo = await _perfil(sesion_api)
    autenticar_como(yo.id)
    assert (await cliente.get(YO)).status_code == 200

    assert (await _eliminar(cliente)).status_code == 200
    # En produccion cada peticion trae su sesion; aca la sesion es compartida y
    # guardaria el perfil de antes
    sesion_api.expunge_all()

    r = await cliente.get(YO)
    assert r.status_code == 401
    assert r.json()["detail"] == "Cuenta eliminada"
    assert (await cliente.patch(YO, json={"nombre": "Otra"})).status_code == 401
    assert (await cliente.get(f"{API}/feed/seguidos")).status_code == 401
    # Mirando como visitante, la cuenta eliminada es una persona sin sesion
    assert (await cliente.get(EXPLORAR)).status_code == 200


# Fallas de lo externo


async def test_11_si_la_identidad_falla_la_cuenta_queda_anonimizada_igual(
    cliente, sesion_api, autenticar_como, identidad_falsa, caplog
):
    yo = await _perfil(sesion_api)
    identidad_falsa.programar_falla()
    autenticar_como(yo.id)

    r = await _eliminar(cliente)

    assert r.status_code == 200, r.text
    assert r.json() == {"eliminada": True, "acceso_revocado": False}
    assert identidad_falsa.borrados == []
    perfil = await _recargar(sesion_api, Profile, yo.id)
    assert perfil.eliminado_en is not None
    assert perfil.nombre == "Cuenta eliminada"
    assert str(yo.id) in caplog.text
    assert (await cliente.get(YO)).status_code == 401


async def test_12_si_storage_falla_igual_se_anonimiza_y_se_borra_el_usuario(
    cliente, sesion_api, autenticar_como, almacenamiento_falso, identidad_falsa
):
    yo = await _perfil(sesion_api)
    medio = await _medio(sesion_api, almacenamiento_falso, yo)
    almacenamiento_falso.programar_falla("borrar", AlmacenamientoNoDisponible("caido"))
    autenticar_como(yo.id)

    r = await _eliminar(cliente)

    assert r.status_code == 200, r.text
    assert r.json() == {"eliminada": True, "acceso_revocado": True}
    assert identidad_falsa.borrados == [yo.id]
    assert (await _recargar(sesion_api, MediaAsset, medio.id)).deleted_at is not None


class _SesionesContadas:
    """Envuelve la fabrica de sesiones y cuenta las transacciones abiertas."""

    def __init__(self, reales) -> None:
        self._reales = reales
        self.abiertas = 0

    @contextlib.asynccontextmanager
    async def begin(self):
        self.abiertas += 1
        try:
            async with self._reales.begin() as sesion:
                yield sesion
        finally:
            self.abiertas -= 1


async def test_13_ni_storage_ni_la_identidad_se_llaman_con_una_transaccion_abierta(
    sesion_api, sesiones_prueba
):
    yo = await _perfil(sesion_api)
    otra = await _perfil(sesion_api)
    sesiones = _SesionesContadas(sesiones_prueba)
    abiertas_al_llamar: list[tuple[str, int]] = []

    class _Almacenamiento(AlmacenamientoFalso):
        async def borrar(self, bucket, rutas):
            abiertas_al_llamar.append(("storage", sesiones.abiertas))
            await super().borrar(bucket, rutas)

    class _Identidad:
        async def borrar_usuario(self, _usuario_id: uuid.UUID) -> None:
            abiertas_al_llamar.append(("identidad", sesiones.abiertas))

    almacenamiento = _Almacenamiento()
    await _medio(sesion_api, almacenamiento, yo)

    resultado = await eliminacion.eliminar_cuenta(
        sesiones, almacenamiento, _Identidad(), yo.id, AHORA
    )

    assert resultado == {"eliminada": True, "acceso_revocado": True}
    assert abiertas_al_llamar == [("storage", 0), ("identidad", 0)]
    assert (await _recargar(sesion_api, Profile, yo.id)).eliminado_en == AHORA
    assert (await _recargar(sesion_api, Profile, otra.id)).eliminado_en is None


# Identidad de Supabase


def _identidad(manejador) -> IdentidadSupabase:
    return IdentidadSupabase(
        url="https://proyecto.supabase.co/",
        clave=SecretStr(CLAVE),
        cliente=httpx.AsyncClient(transport=httpx.MockTransport(manejador)),
    )


async def test_14_supabase_borra_con_la_clave_en_los_encabezados():
    pedidos: list[httpx.Request] = []

    def manejador(peticion: httpx.Request) -> httpx.Response:
        pedidos.append(peticion)
        return httpx.Response(200, json={})

    usuario = uuid.uuid4()
    await _identidad(manejador).borrar_usuario(usuario)

    (peticion,) = pedidos
    assert peticion.method == "DELETE"
    assert str(peticion.url) == (
        f"https://proyecto.supabase.co/auth/v1/admin/users/{usuario}"
    )
    assert peticion.headers["apikey"] == CLAVE
    assert peticion.headers["Authorization"] == f"Bearer {CLAVE}"
    assert CLAVE not in str(peticion.url)


async def test_15_supabase_trata_el_404_como_exito():
    def manejador(_: httpx.Request) -> httpx.Response:
        return httpx.Response(404, json={"msg": "User not found"})

    await _identidad(manejador).borrar_usuario(uuid.uuid4())


@pytest.mark.parametrize("codigo", [400, 401, 403, 422, 500, 503])
async def test_16_supabase_levanta_error_y_no_deja_la_clave_en_el_mensaje(codigo):
    def manejador(_: httpx.Request) -> httpx.Response:
        # El proveedor devuelve la clave en el cuerpo: no puede salir
        return httpx.Response(codigo, json={"msg": f"Clave invalida {CLAVE}"})

    with pytest.raises(ErrorIdentidad) as excinfo:
        await _identidad(manejador).borrar_usuario(uuid.uuid4())

    assert CLAVE not in str(excinfo.value)
    assert CLAVE not in repr(excinfo.value)
    assert f"HTTP {codigo}" in str(excinfo.value)
    assert "**********" in str(excinfo.value)


@pytest.mark.parametrize(
    "falla", [httpx.ReadTimeout("lento"), httpx.ConnectError(f"sin red {CLAVE}")]
)
async def test_17_supabase_traduce_los_errores_de_red_sin_filtrar_nada(falla):
    def manejador(_: httpx.Request) -> httpx.Response:
        raise falla

    with pytest.raises(ErrorIdentidad) as excinfo:
        await _identidad(manejador).borrar_usuario(uuid.uuid4())

    assert CLAVE not in str(excinfo.value)
    assert excinfo.value.__cause__ is None


def test_18_la_clave_no_sale_en_el_repr_del_adaptador():
    identidad = _identidad(lambda _: httpx.Response(200))
    assert CLAVE not in repr(identidad)
    assert CLAVE not in repr(identidad._auth)
    with pytest.raises(ErrorIdentidad):
        IdentidadSupabase(url="https://x.supabase.co", clave=SecretStr("  "))


# La fabrica


def test_19_la_fabrica_elige_supabase_solo_con_clave_y_almacenamiento_supabase(
    monkeypatch,
):
    monkeypatch.setattr(settings, "ENVIRONMENT", "dev")
    monkeypatch.setattr(settings, "SUPABASE_SERVICE_KEY", CLAVE)
    monkeypatch.setattr(settings, "ALMACENAMIENTO", "supabase")
    assert isinstance(construir_identidad(), IdentidadSupabase)

    monkeypatch.setattr(settings, "ALMACENAMIENTO", "falso")
    assert isinstance(construir_identidad(), IdentidadFalsa)

    monkeypatch.setattr(settings, "ALMACENAMIENTO", "supabase")
    monkeypatch.setattr(settings, "SUPABASE_SERVICE_KEY", None)
    assert isinstance(construir_identidad(), IdentidadFalsa)
    assert isinstance(construir_identidad(), Identidad)


@pytest.mark.parametrize("entorno", ["production", "prod", " PROD "])
def test_20_en_produccion_la_fabrica_se_niega_a_usar_la_falsa(monkeypatch, entorno):
    monkeypatch.setattr(settings, "ENVIRONMENT", entorno)
    monkeypatch.setattr(settings, "SUPABASE_SERVICE_KEY", None)
    monkeypatch.setattr(settings, "ALMACENAMIENTO", "supabase")
    with pytest.raises(ValueError, match="produccion"):
        construir_identidad()

    monkeypatch.setattr(settings, "SUPABASE_SERVICE_KEY", CLAVE)
    monkeypatch.setattr(settings, "ALMACENAMIENTO", "falso")
    with pytest.raises(ValueError, match="produccion"):
        construir_identidad()


def test_21_obtener_identidad_da_una_sola_instancia_por_proceso(monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "dev")
    monkeypatch.setattr(settings, "SUPABASE_SERVICE_KEY", None)
    obtener_identidad.cache_clear()
    try:
        assert obtener_identidad() is obtener_identidad()
    finally:
        obtener_identidad.cache_clear()


# Migracion


def _alembic(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=RAIZ_BACKEND,
        env=os.environ.copy(),
        capture_output=True,
        text=True,
        check=False,  # cada prueba revisa el returncode que le importa
    )


def test_22_la_migracion_sube_baja_y_vuelve_a_subir():
    """Corre alembic aparte: al final la base queda en la cabeza."""
    assert _alembic("downgrade", "b7c8d9e0f1a2-1").returncode == 0
    try:
        # Sin la columna, el modelo y la base ya no coinciden
        assert _alembic("check").returncode != 0
    finally:
        subido = _alembic("upgrade", "head")
    assert subido.returncode == 0, subido.stderr
    comprobado = _alembic("check")
    assert comprobado.returncode == 0, comprobado.stderr
