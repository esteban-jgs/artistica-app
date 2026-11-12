"""Cuentas para moderacion contra una base migrada: buscar, detalle, suspender y
reactivar, lo que se oculta de una cuenta suspendida, y CORS.

Cada prueba termina en rollback. La busqueda de cuentas es global: cada prueba
usa una marca propia en los handles, asi que no la afecta lo que haya en la base.
"""

import random
import string
import uuid
from datetime import UTC, datetime
from decimal import Decimal

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError
from sqlalchemy import select

from src.core.config import Settings, settings
from src.ia.contrato import DIMENSIONES_VECTOR
from src.main import agregar_cors
from src.models import (
    AccionModeracion,
    Comentario,
    Consulta,
    EstadoConsulta,
    EstadoPedido,
    EstadoReporte,
    Follow,
    MediaAsset,
    Obra,
    Pedido,
    Profile,
    Publicacion,
    Reporte,
    Resena,
    RolPerfil,
    Servicio,
    TipoPedido,
    TipoServicio,
)

API = settings.API_V1_STR
CUENTAS = f"{API}/moderacion/cuentas"
INICIO = datetime(2026, 1, 1, tzinfo=UTC)


@pytest.fixture
def cliente(async_client, sesion_api, almacenamiento_falso):  # noqa: ARG001  por su efecto
    return async_client


@pytest.fixture
def marca() -> str:
    """Una palabra que nadie mas usa, solo letras para que no la parta el parser."""
    return "zq" + "".join(random.choices(string.ascii_lowercase, k=10))  # noqa: S311  no es criptografico


# Fabricas


async def _agregar(sesion_api, fila):
    sesion_api.add(fila)
    await sesion_api.flush()
    return fila


async def _perfil(
    sesion_api, rol=RolPerfil.PUBLICO, *, handle=None, nombre="Ana", categorias=()
) -> Profile:
    return await _agregar(
        sesion_api,
        Profile(
            id=uuid.uuid4(),
            handle=handle or f"u{uuid.uuid4().hex[:12]}",
            nombre=nombre,
            rol=rol,
            categorias=list(categorias),
        ),
    )


async def _pedido(sesion_api, cliente: Profile, artista: Profile, estado) -> Pedido:
    consulta = await _agregar(
        sesion_api,
        Consulta(
            cliente_id=cliente.id, artista_id=artista.id, estado=EstadoConsulta.ABIERTA
        ),
    )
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


async def _obra(sesion_api, artista: Profile, titulo="Colibri") -> Obra:
    return await _agregar(
        sesion_api, Obra(id=uuid.uuid4(), artista_id=artista.id, titulo=titulo)
    )


async def _servicio(sesion_api, artista: Profile) -> Servicio:
    return await _agregar(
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


async def _publicacion(sesion_api, artista: Profile, texto="Hola") -> Publicacion:
    return await _agregar(
        sesion_api, Publicacion(id=uuid.uuid4(), artista_id=artista.id, texto=texto)
    )


async def _reporte(sesion_api, tipo, objetivo_id, estado, reportante=None) -> Reporte:
    return await _agregar(
        sesion_api,
        Reporte(
            reportante_id=None if reportante is None else reportante.id,
            objetivo_tipo=tipo,
            objetivo_id=objetivo_id,
            motivo="spam",
            estado=estado,
        ),
    )


def _vector(*valores: float) -> list[float]:
    return [*valores, *([0.0] * (DIMENSIONES_VECTOR - len(valores)))]


# Buscar


async def test_01_busca_por_handle_y_por_nombre_sin_distinguir_mayusculas(
    cliente, sesion_api, autenticar_como, marca
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    por_handle = await _perfil(sesion_api, handle=f"{marca}handle", nombre="Zoe")
    por_nombre = await _perfil(sesion_api, nombre=f"Nombre {marca.upper()}")
    ajena = await _perfil(sesion_api, nombre="Otra persona")
    autenticar_como(admin.id)

    r = await cliente.get(CUENTAS, params={"q": marca})

    assert r.status_code == 200, r.text
    ids = {c["id"] for c in r.json()["items"]}
    assert ids == {str(por_handle.id), str(por_nombre.id)}
    assert str(ajena.id) not in ids
    cuenta = next(c for c in r.json()["items"] if c["id"] == str(por_handle.id))
    assert cuenta["rol"] == "publico"
    assert cuenta["suspendido_en"] is None
    assert cuenta["plan"] is None


async def test_02_la_busqueda_va_de_la_mas_nueva_a_la_mas_vieja_por_cursor(
    cliente, sesion_api, autenticar_como, marca
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    cuentas = [await _perfil(sesion_api, handle=f"{marca}{i}") for i in range(3)]
    autenticar_como(admin.id)

    primera = (await cliente.get(CUENTAS, params={"q": marca, "tamano": 2})).json()
    segunda = (
        await cliente.get(
            CUENTAS,
            params={"q": marca, "tamano": 2, "cursor": primera["siguiente_cursor"]},
        )
    ).json()

    vistos = [c["id"] for c in primera["items"] + segunda["items"]]
    assert segunda["siguiente_cursor"] is None
    assert vistos == [str(c.id) for c in reversed(cuentas)]


async def test_03_los_comodines_se_toman_como_texto(
    cliente, sesion_api, autenticar_como, marca
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    con_porcentaje = await _perfil(sesion_api, nombre=f"{marca} 100%")
    await _perfil(sesion_api, nombre=f"{marca} 1000")
    con_guion = await _perfil(sesion_api, nombre=f"{marca}_x")
    await _perfil(sesion_api, nombre=f"{marca}-x")
    autenticar_como(admin.id)

    r = await cliente.get(CUENTAS, params={"q": f"{marca} 100%"})
    assert [c["id"] for c in r.json()["items"]] == [str(con_porcentaje.id)]

    r = await cliente.get(CUENTAS, params={"q": f"{marca}_x"})
    assert [c["id"] for c in r.json()["items"]] == [str(con_guion.id)]


async def test_04_pide_al_menos_dos_caracteres_y_solo_entra_un_admin(
    cliente, sesion_api, autenticar_como
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    destino = await _perfil(sesion_api)

    autenticar_como(admin.id)
    assert (await cliente.get(CUENTAS, params={"q": "a"})).status_code == 422
    assert (await cliente.get(CUENTAS, params={"q": " a "})).status_code == 422
    assert (await cliente.get(CUENTAS, params={"q": "ab"})).status_code == 200

    for quien in (artista, destino):
        autenticar_como(quien.id)
        assert (await cliente.get(CUENTAS, params={"q": "ab"})).status_code == 403
        assert (await cliente.get(f"{CUENTAS}/{destino.id}")).status_code == 403
        r = await cliente.post(
            f"{CUENTAS}/{destino.id}/suspension", json={"motivo": "Suplanta a alguien"}
        )
        assert r.status_code == 403
        r = await cliente.delete(f"{CUENTAS}/{destino.id}/suspension")
        assert r.status_code == 403


# Detalle


async def test_05_el_detalle_cuenta_reportes_y_pedidos_por_estado(
    cliente, sesion_api, autenticar_como
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    cuenta = await _perfil(sesion_api, RolPerfil.ARTISTA)
    otro = await _perfil(sesion_api, RolPerfil.ARTISTA)
    r1, r2 = await _perfil(sesion_api), await _perfil(sesion_api)

    publicacion = await _publicacion(sesion_api, cuenta)
    comentario = await _agregar(
        sesion_api,
        Comentario(
            id=uuid.uuid4(),
            publicacion_id=publicacion.id,
            profile_id=cuenta.id,
            texto="Comentario",
        ),
    )
    obra = await _obra(sesion_api, cuenta)
    servicio = await _servicio(sesion_api, cuenta)
    medio = await _agregar(
        sesion_api,
        MediaAsset(
            id=uuid.uuid4(),
            propietario_id=cuenta.id,
            tipo="imagen",
            storage_path=f"{cuenta.id}/m.webp",
            bucket=settings.BUCKET_MEDIOS,
            subido_en=INICIO,
        ),
    )
    # La cuenta como cliente de otro artista, y su resena
    como_cliente = await _pedido(sesion_api, cuenta, otro, EstadoPedido.SALDO_PAGADO)
    resena = await _agregar(
        sesion_api,
        Resena(
            pedido_id=como_cliente.id,
            autor_id=cuenta.id,
            destinatario_id=otro.id,
            calificacion=4,
            texto="Muy bien",
        ),
    )
    # Y como artista de un cliente
    await _pedido(sesion_api, r1, cuenta, EstadoPedido.EN_PROCESO)
    await _pedido(sesion_api, r2, cuenta, EstadoPedido.EN_PROCESO)
    await _pedido(sesion_api, r2, cuenta, EstadoPedido.CANCELADO)

    pendiente, revisado, descartado = (
        EstadoReporte.PENDIENTE,
        EstadoReporte.REVISADO,
        EstadoReporte.DESCARTADO,
    )
    await _reporte(sesion_api, "perfil", cuenta.id, pendiente, r1)
    await _reporte(sesion_api, "publicacion", publicacion.id, pendiente, r2)
    await _reporte(sesion_api, "comentario", comentario.id, pendiente)
    await _reporte(sesion_api, "resena", resena.id, pendiente, r1)
    await _reporte(sesion_api, "obra", obra.id, descartado, r1)
    await _reporte(sesion_api, "servicio", servicio.id, revisado, r1)
    await _reporte(sesion_api, "medio", medio.id, revisado)
    # Lo que no es de la cuenta no cuenta
    await _reporte(sesion_api, "perfil", otro.id, pendiente, r1)
    await _reporte(
        sesion_api,
        "publicacion",
        (await _publicacion(sesion_api, otro)).id,
        pendiente,
        r1,
    )
    for i in range(22):
        await _agregar(
            sesion_api,
            AccionModeracion(
                moderador_id=admin.id,
                objetivo_tipo="perfil",
                objetivo_id=cuenta.id,
                accion="descartar",
                nota=f"nota {i}",
            ),
        )
    autenticar_como(admin.id)

    r = await cliente.get(f"{CUENTAS}/{cuenta.id}")

    assert r.status_code == 200, r.text
    cuerpo = r.json()
    assert cuerpo["perfil"]["id"] == str(cuenta.id)
    assert cuerpo["perfil"]["rol"] == "artista"
    assert cuerpo["perfil"]["plan"] == "taller"
    assert cuerpo["perfil"]["suspendido_en"] is None
    assert cuerpo["reportes_recibidos"] == {
        "pendiente": 4,
        "revisado": 2,
        "descartado": 1,
    }
    assert cuerpo["pedidos"] == {
        "como_cliente": {"saldo_pagado": 1},
        "como_artista": {"en_proceso": 2, "cancelado": 1},
    }
    assert len(cuerpo["acciones"]) == 20


async def test_06_el_detalle_de_una_cuenta_que_no_existe_da_404(
    cliente, sesion_api, autenticar_como
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    autenticar_como(admin.id)

    assert (await cliente.get(f"{CUENTAS}/{uuid.uuid4()}")).status_code == 404


# Suspender y reactivar


class Escenario:
    """Un artista con todo lo que se ve de el, y quienes lo miran."""

    def __init__(self, **filas) -> None:
        self.__dict__.update(filas)


async def _escenario(sesion_api, marca) -> Escenario:
    categoria = f"cat-{uuid.uuid4().hex[:12]}"
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    artista = await _perfil(
        sesion_api, RolPerfil.ARTISTA, handle=f"{marca}art", categorias=[categoria]
    )
    fan = await _perfil(sesion_api)
    await _agregar(sesion_api, Follow(seguidor_id=fan.id, seguido_id=artista.id))
    otro = await _perfil(sesion_api, RolPerfil.ARTISTA)
    obra = await _obra(sesion_api, artista)
    obra_cercana = await _obra(sesion_api, otro, titulo="Cercana")
    obra_de_otro = await _obra(sesion_api, otro, titulo="Consultada")
    obra.style_embedding = _vector(1.0, 0.1)
    obra_cercana.style_embedding = _vector(1.0, 0.2)
    obra_de_otro.style_embedding = _vector(1.0, 0.0)
    await sesion_api.flush()
    return Escenario(
        categoria=categoria,
        admin=admin,
        artista=artista,
        fan=fan,
        obra=obra,
        obra_cercana=obra_cercana,
        obra_de_otro=obra_de_otro,
        servicio=await _servicio(sesion_api, artista),
        publicacion=await _publicacion(sesion_api, artista, f"Hola {marca}"),
    )


async def _lo_que_se_ve(cliente, autenticar_como, e: Escenario, marca: str):
    """Donde aparece el artista y que codigo da cada vista suya."""
    autenticar_como(e.fan.id)
    seguidos = (await cliente.get(f"{API}/feed/seguidos")).json()["items"]
    explorar = (
        await cliente.get(f"{API}/feed/explorar", params={"categorias": e.categoria})
    ).json()["items"]
    busqueda = (
        await cliente.get(f"{API}/buscar/publicaciones", params={"q": marca})
    ).json()["items"]
    artistas = (
        await cliente.get(f"{API}/buscar/artistas", params={"q": marca})
    ).json()["items"]
    similares = (await cliente.get(f"{API}/obras/{e.obra_de_otro.id}/similares")).json()
    en_listas = {
        "seguidos": str(e.publicacion.id) in [p["id"] for p in seguidos],
        "explorar": str(e.publicacion.id) in [p["id"] for p in explorar],
        "busqueda_publicaciones": str(e.publicacion.id) in [p["id"] for p in busqueda],
        "busqueda_artistas": e.artista.handle in [a["handle"] for a in artistas],
        "similares": str(e.obra.id) in [o["id"] for o in similares],
    }
    handle = e.artista.handle
    rutas = {
        "perfil": f"{API}/perfiles/{handle}",
        "publicaciones": f"{API}/artistas/{handle}/publicaciones",
        "obras": f"{API}/artistas/{handle}/obras",
        "servicios": f"{API}/artistas/{handle}/servicios",
        "obra": f"{API}/obras/{e.obra.id}",
        "servicio": f"{API}/servicios/{e.servicio.id}",
        "publicacion": f"{API}/publicaciones/{e.publicacion.id}",
        "similares_de_su_obra": f"{API}/obras/{e.obra.id}/similares",
    }
    codigos = {n: (await cliente.get(ruta)).status_code for n, ruta in rutas.items()}
    return en_listas, codigos


async def _abrir_consulta(cliente, autenticar_como, e: Escenario) -> int:
    autenticar_como(e.fan.id)
    r = await cliente.post(
        f"{API}/consultas",
        json={"artista_id": str(e.artista.id), "texto": "Hola, me gusta tu obra"},
    )
    return r.status_code


async def test_07_suspender_oculta_a_la_cuenta_y_reactivar_la_devuelve(
    cliente, sesion_api, autenticar_como, marca
):
    e = await _escenario(sesion_api, marca)

    en_listas, codigos = await _lo_que_se_ve(cliente, autenticar_como, e, marca)
    assert all(en_listas.values()), en_listas
    assert set(codigos.values()) == {200}, codigos

    autenticar_como(e.admin.id)
    r = await cliente.post(
        f"{CUENTAS}/{e.artista.id}/suspension", json={"motivo": "Vende arte con IA"}
    )
    assert r.status_code == 200, r.text
    assert r.json()["suspendido_en"] is not None

    en_listas, codigos = await _lo_que_se_ve(cliente, autenticar_como, e, marca)
    assert not any(en_listas.values()), en_listas
    assert set(codigos.values()) == {404}, codigos
    assert await _abrir_consulta(cliente, autenticar_como, e) == 404

    # Sigue viendose en moderacion, y su contenido no se toco
    autenticar_como(e.admin.id)
    r = await cliente.get(CUENTAS, params={"q": marca})
    assert [c["id"] for c in r.json()["items"]] == [str(e.artista.id)]
    await sesion_api.refresh(e.publicacion)
    assert e.publicacion.deleted_at is None

    r = await cliente.delete(f"{CUENTAS}/{e.artista.id}/suspension")
    assert r.status_code == 200, r.text
    assert r.json()["suspendido_en"] is None

    en_listas, codigos = await _lo_que_se_ve(cliente, autenticar_como, e, marca)
    assert all(en_listas.values()), en_listas
    assert set(codigos.values()) == {200}, codigos
    assert await _abrir_consulta(cliente, autenticar_como, e) == 201


async def test_08_una_cuenta_suspendida_no_actua_pero_ve_su_aviso(
    cliente, sesion_api, autenticar_como
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    autenticar_como(artista.id)
    r = await cliente.get(f"{API}/perfiles/yo")
    assert r.status_code == 200
    assert r.json()["suspendida"] is False

    autenticar_como(admin.id)
    r = await cliente.post(
        f"{CUENTAS}/{artista.id}/suspension", json={"motivo": "Contenido robado"}
    )
    assert r.status_code == 200, r.text

    autenticar_como(artista.id)
    r = await cliente.get(f"{API}/perfiles/yo")
    assert r.status_code == 200
    assert r.json()["suspendida"] is True
    r = await cliente.post(f"{API}/publicaciones", json={"texto": "Hola"})
    assert r.status_code == 403
    assert r.json()["detail"] == "Cuenta suspendida"
    # Solo GET /perfiles/yo queda abierto
    assert (
        await cliente.patch(f"{API}/perfiles/yo", json={"bio": "x"})
    ).status_code == 403
    assert (await cliente.get(f"{API}/consultas")).status_code == 403

    autenticar_como(admin.id)
    await cliente.delete(f"{CUENTAS}/{artista.id}/suspension")
    autenticar_como(artista.id)
    assert (await cliente.get(f"{API}/perfiles/yo")).json()["suspendida"] is False
    r = await cliente.post(f"{API}/publicaciones", json={"texto": "Hola"})
    assert r.status_code == 201, r.text


async def test_09_las_dos_acciones_quedan_registradas(
    cliente, sesion_api, autenticar_como
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    cuenta = await _perfil(sesion_api)
    autenticar_como(admin.id)

    await cliente.post(
        f"{CUENTAS}/{cuenta.id}/suspension", json={"motivo": "  Acoso a otra cuenta "}
    )
    r = await cliente.request(
        "DELETE", f"{CUENTAS}/{cuenta.id}/suspension", json={"motivo": "Apelacion"}
    )
    assert r.status_code == 200, r.text
    await cliente.post(f"{CUENTAS}/{cuenta.id}/suspension", json={"motivo": "Otra vez"})
    await cliente.delete(f"{CUENTAS}/{cuenta.id}/suspension")

    acciones = (
        (
            await sesion_api.execute(
                select(AccionModeracion)
                .where(AccionModeracion.objetivo_id == cuenta.id)
                .order_by(AccionModeracion.created_at, AccionModeracion.accion.desc())
            )
        )
        .scalars()
        .all()
    )
    assert {(a.accion, a.nota) for a in acciones} == {
        ("suspender", "Acoso a otra cuenta"),
        ("reactivar", "Apelacion"),
        ("suspender", "Otra vez"),
        ("reactivar", None),
    }
    assert all(a.moderador_id == admin.id for a in acciones)
    assert all(a.objetivo_tipo == "perfil" for a in acciones)

    detalle = (await cliente.get(f"{CUENTAS}/{cuenta.id}")).json()
    assert len(detalle["acciones"]) == 4
    assert detalle["acciones"][0]["moderador_id"] == str(admin.id)


async def test_10_no_se_suspende_a_un_admin_ni_a_la_propia_cuenta(
    cliente, sesion_api, autenticar_como
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    otro_admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    autenticar_como(admin.id)

    for objetivo in (otro_admin, admin):
        r = await cliente.post(
            f"{CUENTAS}/{objetivo.id}/suspension", json={"motivo": "Sin motivo real"}
        )
        assert r.status_code == 422, r.text
        await sesion_api.refresh(objetivo)
        assert objetivo.suspendido_en is None

    acciones = (
        (
            await sesion_api.execute(
                select(AccionModeracion).where(
                    AccionModeracion.objetivo_id.in_([admin.id, otro_admin.id])
                )
            )
        )
        .scalars()
        .all()
    )
    assert acciones == []


async def test_11_repetir_da_409_y_los_datos_invalidos_422(
    cliente, sesion_api, autenticar_como
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    cuenta = await _perfil(sesion_api)
    autenticar_como(admin.id)
    url = f"{CUENTAS}/{cuenta.id}/suspension"

    assert (await cliente.delete(url)).status_code == 409
    assert (await cliente.post(url, json={"motivo": "ab"})).status_code == 422
    assert (await cliente.post(url, json={"motivo": "x" * 501})).status_code == 422
    assert (await cliente.post(url, json={})).status_code == 422
    assert (
        await cliente.post(url, json={"motivo": "Motivo valido"})
    ).status_code == 200
    assert (
        await cliente.post(url, json={"motivo": "Motivo valido"})
    ).status_code == 409
    assert (await cliente.delete(url)).status_code == 200
    assert (await cliente.delete(url)).status_code == 409

    otro = f"{CUENTAS}/{uuid.uuid4()}/suspension"
    assert (
        await cliente.post(otro, json={"motivo": "Motivo valido"})
    ).status_code == 404
    assert (await cliente.delete(otro)).status_code == 404

    acciones = (
        (
            await sesion_api.execute(
                select(AccionModeracion).where(
                    AccionModeracion.objetivo_id == cuenta.id
                )
            )
        )
        .scalars()
        .all()
    )
    # Los intentos que fallaron no dejan accion
    assert sorted(a.accion for a in acciones) == ["reactivar", "suspender"]


async def test_12_un_pedido_en_curso_de_una_cuenta_suspendida_queda_como_esta(
    cliente, sesion_api, autenticar_como
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    pedido = await _pedido(
        sesion_api, await _perfil(sesion_api), artista, EstadoPedido.EN_PROCESO
    )
    autenticar_como(admin.id)

    r = await cliente.post(
        f"{CUENTAS}/{artista.id}/suspension", json={"motivo": "Contenido robado"}
    )

    assert r.status_code == 200, r.text
    await sesion_api.refresh(pedido)
    assert pedido.estado == EstadoPedido.EN_PROCESO
    detalle = (await cliente.get(f"{CUENTAS}/{artista.id}")).json()
    assert detalle["pedidos"]["como_artista"] == {"en_proceso": 1}


# CORS


ORIGEN = "https://panel.artistica.cr"
PREFLIGHT = {
    "Access-Control-Request-Method": "POST",
    "Access-Control-Request-Headers": "authorization,content-type",
}


def _app_con_cors(origenes: list[str]) -> FastAPI:
    aplicacion = FastAPI()

    @aplicacion.get("/ping")
    async def ping():
        return {"ok": True}

    agregar_cors(aplicacion, origenes)
    return aplicacion


async def _preflight(aplicacion: FastAPI, origen: str):
    transporte = ASGITransport(app=aplicacion)
    async with AsyncClient(transport=transporte, base_url="http://testserver") as c:
        return await c.options("/ping", headers={"Origin": origen, **PREFLIGHT})


async def test_13_el_preflight_del_origen_configurado_recibe_los_encabezados():
    r = await _preflight(_app_con_cors([ORIGEN]), ORIGEN)

    assert r.status_code == 200
    assert r.headers["access-control-allow-origin"] == ORIGEN
    permitidos = r.headers["access-control-allow-headers"].lower()
    assert "authorization" in permitidos
    assert "content-type" in permitidos
    assert "DELETE" in r.headers["access-control-allow-methods"]
    assert "access-control-allow-credentials" not in r.headers


async def test_14_el_preflight_de_otro_origen_no_recibe_nada():
    r = await _preflight(_app_con_cors([ORIGEN]), "https://otro.example")

    assert r.status_code == 400
    assert "access-control-allow-origin" not in r.headers


async def test_15_sin_origenes_no_se_agrega_cors():
    r = await _preflight(_app_con_cors([]), ORIGEN)

    assert "access-control-allow-origin" not in r.headers


OBLIGATORIAS = {
    "DATABASE_URL": "postgresql+psycopg://u:p@localhost:5432/artistica",
    "ALEMBIC_DATABASE_URL": "postgresql+psycopg://u:p@localhost:5432/artistica",
    "SUPABASE_URL": "http://supabase.local",
}


def _settings(**valores) -> Settings:
    # _env_file=None: no lee el .env local
    return Settings(_env_file=None, **OBLIGATORIAS, **valores)


def test_16_la_configuracion_lee_la_lista_separada_por_comas(monkeypatch):
    monkeypatch.delenv("ORIGENES_CORS", raising=False)
    assert _settings().ORIGENES_CORS == []

    monkeypatch.setenv("ORIGENES_CORS", f"{ORIGEN}, http://localhost:5173/ ,")
    assert _settings().ORIGENES_CORS == [ORIGEN, "http://localhost:5173"]

    monkeypatch.setenv("ORIGENES_CORS", "")
    assert _settings().ORIGENES_CORS == []


@pytest.mark.parametrize("valor", ["*", f"{ORIGEN},*", "https://*.artistica.cr"])
def test_17_un_comodin_en_los_origenes_hace_fallar_la_configuracion(valor):
    with pytest.raises(ValidationError) as exc:
        _settings(ORIGENES_CORS=valor)

    assert "ORIGENES_CORS no admite comodines" in str(exc.value)


async def test_18_una_cuenta_eliminada_no_se_suspende_ni_se_reactiva(
    cliente, sesion_api, autenticar_como
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    eliminada = await _perfil(sesion_api)
    eliminada.eliminado_en = INICIO
    # Tambien una que quedo suspendida antes de eliminarse
    suspendida = await _perfil(sesion_api)
    suspendida.suspendido_en = INICIO
    suspendida.eliminado_en = INICIO
    await sesion_api.flush()
    autenticar_como(admin.id)

    for cuenta in (eliminada, suspendida):
        r = await cliente.post(
            f"{CUENTAS}/{cuenta.id}/suspension", json={"motivo": "Suplanta a alguien"}
        )
        assert r.status_code == 409, r.text
        assert r.json()["detail"] == "La cuenta está eliminada"
        r = await cliente.delete(f"{CUENTAS}/{cuenta.id}/suspension")
        assert r.status_code == 409, r.text
        assert r.json()["detail"] == "La cuenta está eliminada"

    # No quedo ninguna accion de moderacion ni cambio la suspension
    acciones = await sesion_api.execute(
        select(AccionModeracion).where(
            AccionModeracion.objetivo_id.in_([eliminada.id, suspendida.id])
        )
    )
    assert acciones.scalars().all() == []
    await sesion_api.refresh(suspendida)
    assert suspendida.suspendido_en == INICIO
