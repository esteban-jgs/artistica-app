"""El script que borra las cuentas `prueba_*` con todo lo suyo, contra una base
migrada. Cada prueba termina en rollback."""

import uuid
from datetime import UTC, datetime
from decimal import Decimal

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import func, select

from scripts import limpiar_cuentas_prueba as limpiar
from src.core.config import settings
from src.models import (
    Cobro,
    Comentario,
    Consulta,
    Follow,
    Job,
    LedgerEntry,
    MediaAsset,
    Mensaje,
    Pedido,
    PostView,
    Profile,
    Publicacion,
    Reaccion,
    Reporte,
    Resena,
    RolPerfil,
)
from src.storage import AlmacenamientoFalso, ErrorAlmacenamiento

AHORA = datetime(2026, 11, 1, tzinfo=UTC)


async def _perfil(sesion, handle, rol) -> Profile:
    perfil = Profile(id=uuid.uuid4(), handle=handle, nombre="Ana", rol=rol)
    sesion.add(perfil)
    await sesion.flush()
    return perfil


def _sufijo() -> str:
    return uuid.uuid4().hex[:8]


async def _par(sesion, prefijo: str) -> tuple[Profile, Profile]:
    """Un artista y un cliente cuyo handle empieza con `prefijo`."""
    artista = await _perfil(sesion, f"{prefijo}_art_{_sufijo()}", RolPerfil.ARTISTA)
    cliente = await _perfil(sesion, f"{prefijo}_cli_{_sufijo()}", RolPerfil.PUBLICO)
    return artista, cliente


async def _contenido(sesion, artista, cliente) -> dict[str, list[uuid.UUID]]:
    """Consulta con mensaje, pedido completado con cobro, asiento y resena,
    publicacion con medio, trabajo, comentario, reaccion, vista, reporte y
    seguidor. Devuelve los ids creados por tabla."""
    consulta = Consulta(id=uuid.uuid4(), cliente_id=cliente.id, artista_id=artista.id)
    sesion.add(consulta)
    await sesion.flush()
    mensaje = Mensaje(
        id=uuid.uuid4(), consulta_id=consulta.id, remitente_id=cliente.id, texto="Hola"
    )
    pedido = Pedido(
        id=uuid.uuid4(),
        consulta_id=consulta.id,
        cliente_id=cliente.id,
        artista_id=artista.id,
        tipo="encargo",
        estado="completado",
        descripcion="Retrato",
        monto_total=Decimal(10000),
        tarifa_porcentaje=Decimal(10),
        anticipo_porcentaje=Decimal(50),
    )
    sesion.add_all([mensaje, pedido])
    await sesion.flush()
    cobro = Cobro(
        id=uuid.uuid4(),
        pedido_id=pedido.id,
        tipo="anticipo",
        estado="capturado",
        monto=Decimal(5000),
        pasarela="falsa",
    )
    sesion.add(cobro)
    await sesion.flush()
    asiento = LedgerEntry(
        id=uuid.uuid4(),
        pedido_id=pedido.id,
        cobro_id=cobro.id,
        profile_id=artista.id,
        clave=f"captura-{cobro.id}",
        tipo_evento="captura",
        monto_bruto=Decimal(5000),
        ocurrido_en=AHORA,
    )
    resena = Resena(
        id=uuid.uuid4(),
        pedido_id=pedido.id,
        autor_id=cliente.id,
        destinatario_id=artista.id,
        calificacion=5,
    )
    publicacion = Publicacion(id=uuid.uuid4(), artista_id=artista.id, texto="Proceso")
    sesion.add_all([asiento, resena, publicacion])
    await sesion.flush()
    medio = MediaAsset(
        id=uuid.uuid4(),
        propietario_id=artista.id,
        publicacion_id=publicacion.id,
        tipo="imagen",
        storage_path=f"{artista.id}/{uuid.uuid4()}.jpg",
        thumbnail_path=f"{artista.id}/miniaturas/{uuid.uuid4()}.jpg",
        bucket=settings.BUCKET_MEDIOS,
    )
    sesion.add(medio)
    await sesion.flush()
    trabajo = Job(
        id=uuid.uuid4(),
        type="generate_thumbnail",
        payload={"medio_id": str(medio.id)},
        run_after=AHORA,
    )
    comentario = Comentario(
        id=uuid.uuid4(),
        publicacion_id=publicacion.id,
        profile_id=cliente.id,
        texto="Que lindo",
    )
    reaccion = Reaccion(
        id=uuid.uuid4(),
        publicacion_id=publicacion.id,
        profile_id=cliente.id,
        tipo="me_gusta",
    )
    vista = PostView(
        id=uuid.uuid4(),
        publicacion_id=publicacion.id,
        profile_id=cliente.id,
        dia=AHORA.date(),
    )
    reporte = Reporte(
        id=uuid.uuid4(),
        reportante_id=cliente.id,
        objetivo_tipo="publicacion",
        objetivo_id=publicacion.id,
        motivo="spam",
    )
    seguidor = Follow(id=uuid.uuid4(), seguidor_id=cliente.id, seguido_id=artista.id)
    sesion.add_all([trabajo, comentario, reaccion, vista, reporte, seguidor])
    await sesion.flush()
    return {
        "consultas": [consulta.id],
        "mensajes": [mensaje.id],
        "pedidos": [pedido.id],
        "cobros": [cobro.id],
        "ledger_entries": [asiento.id],
        "resenas": [resena.id],
        "publicaciones": [publicacion.id],
        "media_assets": [medio.id],
        "jobs": [trabajo.id],
        "comentarios": [comentario.id],
        "reacciones": [reaccion.id],
        "post_views": [vista.id],
        "reportes": [reporte.id],
        "follows": [seguidor.id],
        "profiles": [artista.id, cliente.id],
    }


async def _existentes(sesion, ids: dict[str, list[uuid.UUID]]) -> dict[str, int]:
    """Cuantos de esos ids siguen en la base, por tabla."""
    cuentas = {}
    for tabla, valores in ids.items():
        modelo = limpiar.TABLAS[tabla]
        cuentas[tabla] = await sesion.scalar(
            select(func.count()).select_from(modelo).where(modelo.id.in_(valores))
        )
    return cuentas


def _todos(ids: dict[str, list[uuid.UUID]]) -> dict[str, int]:
    return {tabla: len(valores) for tabla, valores in ids.items()}


@pytest_asyncio.fixture
async def escena(sesion_api):
    """Dos cuentas de prueba con contenido y dos normales con el suyo."""
    a, b = await _par(sesion_api, "prueba")
    c, d = await _par(sesion_api, "normal")
    return (
        await _contenido(sesion_api, a, b),
        await _contenido(sesion_api, c, d),
        (a, b, c, d),
    )


async def test_01_sin_confirmar_no_borra_nada(sesion_api, escena):
    de_prueba, normal, _ = escena
    plan, resumen = await limpiar.correr(sesion_api, confirmar=False)

    assert resumen.borradas == {}
    assert await _existentes(sesion_api, de_prueba) == _todos(de_prueba)
    assert await _existentes(sesion_api, normal) == _todos(normal)
    # El plan lista lo de las cuentas de prueba, y nada de lo normal
    for tabla, ids in de_prueba.items():
        assert set(ids) <= set(plan.ids[tabla]), tabla
    for tabla, ids in normal.items():
        assert not set(ids) & set(plan.ids[tabla]), tabla
    assert all(h.startswith("prueba_") for h in plan.handles.values())
    assert len(plan.archivos) >= 2


async def test_02_confirmar_deja_en_cero_lo_de_prueba_y_intacto_lo_normal(
    sesion_api, escena
):
    de_prueba, normal, _ = escena
    plan, resumen = await limpiar.correr(sesion_api, confirmar=True)

    assert resumen.borradas == plan.conteos()
    en_base = await _existentes(sesion_api, de_prueba)
    assert all(total == 0 for total in en_base.values()), en_base
    assert await _existentes(sesion_api, normal) == _todos(normal)
    quedan = await sesion_api.scalar(
        select(func.count())
        .select_from(Profile)
        .where(Profile.handle.startswith("prueba_", autoescape=True))
    )
    assert quedan == 0


async def test_03_un_cruce_con_una_cuenta_normal_detiene_sin_borrar(sesion_api, escena):
    de_prueba, normal, (a, _b, _c, d) = escena
    # Una consulta de la cuenta de prueba con un cliente que no lo es
    cruzada = Consulta(id=uuid.uuid4(), cliente_id=d.id, artista_id=a.id)
    sesion_api.add(cruzada)
    await sesion_api.flush()

    with pytest.raises(limpiar.CruceConCuentaNormal) as exc:
        await limpiar.correr(sesion_api, confirmar=True)
    assert any(str(cruzada.id) in cruce for cruce in exc.value.cruces)
    assert await _existentes(sesion_api, de_prueba) == _todos(de_prueba)
    assert await _existentes(sesion_api, normal) == _todos(normal)


async def test_04_una_resena_cruzada_tambien_detiene(sesion_api, escena):
    de_prueba, _, (_a, b, c, _d) = escena
    sesion_api.add(
        Resena(
            pedido_id=de_prueba["pedidos"][0],
            autor_id=c.id,
            destinatario_id=b.id,
            calificacion=4,
        )
    )
    await sesion_api.flush()
    with pytest.raises(limpiar.CruceConCuentaNormal):
        await limpiar.correr(sesion_api, confirmar=True)
    assert await _existentes(sesion_api, de_prueba) == _todos(de_prueba)


async def test_05_un_pedido_cruzado_tambien_detiene(sesion_api, escena):
    de_prueba, _, (a, _b, _c, d) = escena
    consulta = Consulta(id=uuid.uuid4(), cliente_id=d.id, artista_id=a.id)
    sesion_api.add(consulta)
    await sesion_api.flush()
    sesion_api.add(
        Pedido(
            consulta_id=consulta.id,
            cliente_id=d.id,
            artista_id=a.id,
            tipo="encargo",
            estado="cotizado",
            descripcion="Cruzado",
            monto_total=Decimal(1000),
            tarifa_porcentaje=Decimal(10),
            anticipo_porcentaje=Decimal(50),
        )
    )
    await sesion_api.flush()
    with pytest.raises(limpiar.CruceConCuentaNormal) as exc:
        await limpiar.correr(sesion_api, confirmar=True)
    assert any(c.startswith("pedido ") for c in exc.value.cruces)
    assert await _existentes(sesion_api, de_prueba) == _todos(de_prueba)


async def test_06_el_guion_bajo_del_prefijo_no_es_un_comodin(sesion_api):
    # `pruebax...` no es de prueba aunque `_` se parezca a cualquier letra
    impostor = await _perfil(sesion_api, f"pruebax{_sufijo()}", RolPerfil.PUBLICO)
    plan = await limpiar.planear(sesion_api)
    assert impostor.id not in plan.handles


async def test_07_los_archivos_se_borran_y_una_falla_no_detiene():
    almacenamiento = AlmacenamientoFalso()
    archivos = [("medios", f"a/{i}.jpg") for i in range(3)] + [("otro", "b/x.jpg")]
    for bucket, ruta in archivos:
        await almacenamiento.firmar_subida(bucket, ruta)
        almacenamiento.simular_subida(bucket, ruta, b"x", "image/jpeg")
    almacenamiento.programar_falla("borrar", ErrorAlmacenamiento("caido"))

    borrados = await limpiar.borrar_archivos(almacenamiento, archivos)
    # El primer bucket fallo; el otro se borro
    assert borrados == 1
    assert almacenamiento.existe("medios", "a/0.jpg")
    assert not almacenamiento.existe("otro", "b/x.jpg")


async def test_08_auth_toma_el_404_como_exito(monkeypatch):
    monkeypatch.setattr(settings, "SUPABASE_SERVICE_KEY", "clave-de-servicio")
    existe, ya_borrado, roto = (uuid.uuid4() for _ in range(3))
    visto: list[httpx.Request] = []

    def responder(request: httpx.Request) -> httpx.Response:
        visto.append(request)
        if request.url.path.endswith(str(ya_borrado)):
            return httpx.Response(404)
        if request.url.path.endswith(str(roto)):
            return httpx.Response(500)
        return httpx.Response(200)

    borrados, fallidos = await limpiar.borrar_usuarios_auth(
        [existe, ya_borrado, roto], transporte=httpx.MockTransport(responder)
    )
    assert borrados == 2
    assert fallidos == [roto]
    assert all(r.method == "DELETE" for r in visto)
    assert all("/auth/v1/admin/users/" in r.url.path for r in visto)
    assert all(r.headers["authorization"] == "Bearer clave-de-servicio" for r in visto)


async def test_09_auth_sin_clave_de_servicio_falla(monkeypatch):
    monkeypatch.setattr(settings, "SUPABASE_SERVICE_KEY", None)
    with pytest.raises(ValueError, match="SUPABASE_SERVICE_KEY"):
        await limpiar.borrar_usuarios_auth([uuid.uuid4()])


@pytest.mark.parametrize("entorno", ["production", "Prod"])
def test_10_se_niega_en_produccion(monkeypatch, entorno):
    monkeypatch.setattr(settings, "ENVIRONMENT", entorno)
    with pytest.raises(ValueError, match="no corre"):
        limpiar.verificar_entorno()


def test_11_en_otros_entornos_corre(monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "demo")
    limpiar.verificar_entorno()


def test_12_las_opciones():
    args = limpiar.leer_argumentos([])
    assert (args.confirmar, args.sin_auth) == (False, False)
    args = limpiar.leer_argumentos(["--confirmar", "--sin-auth"])
    assert (args.confirmar, args.sin_auth) == (True, True)
