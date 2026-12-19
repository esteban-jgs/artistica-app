"""Reportes de personas y cola de moderacion contra una base migrada. Cada
prueba termina en rollback."""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import event, func, insert, select
from sqlalchemy.exc import IntegrityError

from src.core.config import settings
from src.domain import moderacion as dominio
from src.models import (
    AccionModeracion,
    Comentario,
    Consulta,
    EstadoConsulta,
    EstadoPedido,
    EstadoReporte,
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
from src.services import reportes as servicio
from src.services.reportes import INDICE_PENDIENTE

API = settings.API_V1_STR
REPORTES = f"{API}/reportes"
COLA = f"{API}/moderacion/reportes"
INICIO = datetime(2026, 1, 1, tzinfo=UTC)


@pytest.fixture
def cliente(async_client, sesion_api):  # noqa: ARG001  por su efecto
    return async_client


# Ayudas


async def _perfil(sesion_api, rol=RolPerfil.PUBLICO) -> Profile:
    perfil = Profile(
        id=uuid.uuid4(), handle=f"u{uuid.uuid4().hex[:12]}", nombre="Ana", rol=rol
    )
    sesion_api.add(perfil)
    await sesion_api.flush()
    return perfil


async def _agregar(sesion_api, fila):
    sesion_api.add(fila)
    await sesion_api.flush()
    return fila


async def _contenido(sesion_api, autor: Profile) -> dict[str, uuid.UUID]:
    """Un objetivo de cada tipo, por nombre de tipo."""
    publicacion = await _agregar(
        sesion_api, Publicacion(id=uuid.uuid4(), artista_id=autor.id, texto="Hola")
    )
    comentario = await _agregar(
        sesion_api,
        Comentario(
            id=uuid.uuid4(),
            publicacion_id=publicacion.id,
            profile_id=autor.id,
            texto="Comentario",
        ),
    )
    obra = await _agregar(
        sesion_api, Obra(id=uuid.uuid4(), artista_id=autor.id, titulo="Colibri")
    )
    servicio = await _agregar(
        sesion_api,
        Servicio(
            id=uuid.uuid4(),
            artista_id=autor.id,
            titulo="Retrato",
            precio_base=Decimal("10000"),
            tipo=TipoServicio.ENCARGO,
        ),
    )
    medio = await _agregar(
        sesion_api,
        MediaAsset(
            id=uuid.uuid4(),
            propietario_id=autor.id,
            tipo="imagen",
            storage_path=f"{autor.id}/m.webp",
            bucket=settings.BUCKET_MEDIOS,
            subido_en=INICIO,
        ),
    )
    resena = await _resena(sesion_api, autor)
    return {
        "publicacion": publicacion.id,
        "comentario": comentario.id,
        "obra": obra.id,
        "servicio": servicio.id,
        "perfil": autor.id,
        "medio": medio.id,
        "resena": resena.id,
    }


async def _resena(sesion_api, autor: Profile, calificacion=4, texto="Muy bien"):
    """Una resena escrita por `autor` sobre un pedido terminado."""
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    consulta = await _agregar(
        sesion_api,
        Consulta(
            cliente_id=autor.id, artista_id=artista.id, estado=EstadoConsulta.ABIERTA
        ),
    )
    pedido = await _agregar(
        sesion_api,
        Pedido(
            consulta_id=consulta.id,
            cliente_id=autor.id,
            artista_id=artista.id,
            tipo=TipoPedido.ENCARGO,
            estado=EstadoPedido.SALDO_PAGADO,
            descripcion="Retrato",
            monto_total=Decimal("10000.00"),
            tarifa_porcentaje=Decimal("10"),
            anticipo_porcentaje=Decimal("50"),
        ),
    )
    return await _agregar(
        sesion_api,
        Resena(
            pedido_id=pedido.id,
            autor_id=autor.id,
            destinatario_id=artista.id,
            calificacion=calificacion,
            texto=texto,
        ),
    )


def _reportar(cliente, tipo, objetivo_id, motivo="spam", **extra):
    return cliente.post(
        REPORTES,
        json={
            "objetivo_tipo": tipo,
            "objetivo_id": str(objetivo_id),
            "motivo": motivo,
            **extra,
        },
    )


async def _pendiente(
    sesion_api, tipo, objetivo_id, *, reportante=None, minutos=0
) -> Reporte:
    return await _agregar(
        sesion_api,
        Reporte(
            reportante_id=None if reportante is None else reportante.id,
            objetivo_tipo=tipo,
            objetivo_id=objetivo_id,
            motivo="spam",
            created_at=INICIO + timedelta(minutes=minutos),
        ),
    )


async def _admin(sesion_api, autenticar_como) -> Profile:
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    autenticar_como(admin.id)
    return admin


async def _recargar(sesion_api, modelo, id_):
    return await sesion_api.get(modelo, id_, populate_existing=True)


def _resolver(cliente, reporte_id, decision, **extra):
    return cliente.post(
        f"{COLA}/{reporte_id}/resolver", json={"decision": decision, **extra}
    )


async def _acciones(sesion_api, objetivo_id) -> list[AccionModeracion]:
    stmt = select(AccionModeracion).where(AccionModeracion.objetivo_id == objetivo_id)
    return list((await sesion_api.execute(stmt)).scalars())


# Dominio


def test_01_motivo_completo():
    assert dominio.motivo_completo("spam", None) == "spam"
    assert dominio.motivo_completo("spam", "vende cosas") == "spam: vende cosas"
    assert "perfil" not in dominio.TIPOS_RETIRABLES
    assert set(dominio.TIPOS_RETIRABLES) < set(dominio.TIPOS_OBJETIVO)
    assert "resena" in dominio.TIPOS_RETIRABLES


# Reportar


async def test_02_reportar_cada_tipo(cliente, sesion_api, autenticar_como):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    persona = await _perfil(sesion_api)
    autenticar_como(persona.id)

    assert set(objetivos) == set(dominio.TIPOS_OBJETIVO)
    for tipo, objetivo_id in objetivos.items():
        r = await _reportar(cliente, tipo, objetivo_id)
        assert r.status_code == 201, (tipo, r.text)
        datos = r.json()
        assert datos["origen"] == "usuario"
        assert datos["estado"] == "pendiente"
        assert datos["objetivo_tipo"] == tipo
        assert datos["objetivo_id"] == str(objetivo_id)
        assert datos["motivo"] == "spam"
        assert datos["created_at"]


async def test_03_el_detalle_se_recorta_y_se_une_al_motivo(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    autenticar_como((await _perfil(sesion_api)).id)

    r = await _reportar(
        cliente, "obra", objetivos["obra"], "plagio", detalle="  copia de otra  "
    )
    assert r.status_code == 201
    assert r.json()["motivo"] == "plagio: copia de otra"


async def test_04_repetir_devuelve_el_mismo(cliente, sesion_api, autenticar_como):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    persona = await _perfil(sesion_api)
    autenticar_como(persona.id)

    primero = await _reportar(cliente, "obra", objetivos["obra"])
    segundo = await _reportar(cliente, "obra", objetivos["obra"], "acoso")
    assert primero.status_code == 201
    assert segundo.status_code == 200
    assert segundo.json()["id"] == primero.json()["id"]
    stmt = select(func.count(Reporte.id)).where(
        Reporte.objetivo_id == objetivos["obra"]
    )
    assert (await sesion_api.execute(stmt)).scalar_one() == 1

    # Otra persona si crea el suyo
    autenticar_como((await _perfil(sesion_api)).id)
    otro = await _reportar(cliente, "obra", objetivos["obra"])
    assert otro.status_code == 201
    assert otro.json()["id"] != primero.json()["id"]


async def test_05_un_reporte_resuelto_no_bloquea_otro(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    persona = await _perfil(sesion_api)
    autenticar_como(persona.id)
    primero = await _reportar(cliente, "servicio", objetivos["servicio"])

    reporte = await _recargar(sesion_api, Reporte, uuid.UUID(primero.json()["id"]))
    reporte.estado = EstadoReporte.DESCARTADO
    await sesion_api.flush()

    segundo = await _reportar(cliente, "servicio", objetivos["servicio"])
    assert segundo.status_code == 201
    assert segundo.json()["id"] != primero.json()["id"]


async def test_06_objetivo_inexistente_o_borrado_da_404(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    autenticar_como((await _perfil(sesion_api)).id)

    for tipo in dominio.TIPOS_OBJETIVO:
        r = await _reportar(cliente, tipo, uuid.uuid4())
        assert r.status_code == 404, tipo

    publicacion = await _recargar(sesion_api, Publicacion, objetivos["publicacion"])
    publicacion.deleted_at = INICIO
    await sesion_api.flush()
    assert (
        await _reportar(cliente, "publicacion", objetivos["publicacion"])
    ).status_code == 404


async def test_07_un_medio_del_bucket_privado_no_se_reporta(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    medio = await _recargar(sesion_api, MediaAsset, objetivos["medio"])
    medio.bucket = settings.BUCKET_ENTREGABLES
    await sesion_api.flush()
    autenticar_como((await _perfil(sesion_api)).id)

    assert (await _reportar(cliente, "medio", medio.id)).status_code == 404


async def test_08_cuerpo_invalido_da_422(cliente, sesion_api, autenticar_como):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    autenticar_como((await _perfil(sesion_api)).id)
    obra = objetivos["obra"]

    assert (await _reportar(cliente, "obra", obra, "no_existe")).status_code == 422
    assert (await _reportar(cliente, "pedido", obra)).status_code == 422
    assert (await _reportar(cliente, "obra", obra, detalle="")).status_code == 422
    assert (
        await _reportar(cliente, "obra", obra, detalle="x" * 501)
    ).status_code == 422
    assert (await _reportar(cliente, "obra", obra, extra="no")).status_code == 422


async def test_09_sin_token_da_401(cliente, sesion_api):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    assert (await _reportar(cliente, "obra", objetivos["obra"])).status_code == 401


# Cola


async def test_10_la_cola_solo_la_ve_un_admin(cliente, sesion_api, autenticar_como):
    autenticar_como((await _perfil(sesion_api)).id)
    assert (await cliente.get(COLA)).status_code == 403
    r = await _resolver(cliente, uuid.uuid4(), "descartar")
    assert r.status_code == 403


async def test_11_la_cola_va_del_mas_viejo_al_mas_nuevo(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    persona = await _perfil(sesion_api)
    # Insertados desordenados: el orden sale de la fecha
    nuevo = await _pendiente(
        sesion_api, "obra", objetivos["obra"], reportante=persona, minutos=30
    )
    viejo_ia = await _pendiente(sesion_api, "medio", objetivos["medio"], minutos=1)
    medio = await _pendiente(
        sesion_api, "servicio", objetivos["servicio"], reportante=persona, minutos=10
    )
    resuelto = await _pendiente(sesion_api, "perfil", autor.id, minutos=0)
    resuelto.estado = EstadoReporte.REVISADO
    await sesion_api.flush()
    await _admin(sesion_api, autenticar_como)

    r = await cliente.get(COLA)
    assert r.status_code == 200
    items = r.json()["items"]
    mios = [
        i for i in items if i["id"] in {str(x.id) for x in (nuevo, viejo_ia, medio)}
    ]
    assert [i["id"] for i in mios] == [str(viejo_ia.id), str(medio.id), str(nuevo.id)]
    assert [i["origen"] for i in mios] == ["ia", "usuario", "usuario"]
    assert str(resuelto.id) not in {i["id"] for i in items}

    revisados = await cliente.get(COLA, params={"estado": "revisado"})
    assert str(resuelto.id) in {i["id"] for i in revisados.json()["items"]}


async def test_12_la_cola_pagina_por_cursor(cliente, sesion_api, autenticar_como):
    autor = await _perfil(sesion_api)
    pendientes = [
        await _pendiente(sesion_api, "perfil", autor.id, minutos=m) for m in range(3)
    ]
    ids = [p.id for p in pendientes]
    await _admin(sesion_api, autenticar_como)
    # La base de prueba puede traer otros pendientes: se recorre hasta el final
    vistos: list[str] = []
    cursor = None
    while True:
        params = {"tamano": 2, **({"cursor": cursor} if cursor else {})}
        datos = (await cliente.get(COLA, params=params)).json()
        assert len(datos["items"]) <= 2
        vistos += [i["id"] for i in datos["items"]]
        cursor = datos["siguiente_cursor"]
        if cursor is None:
            break
    assert len(vistos) == len(set(vistos))
    assert [str(i) for i in ids] == [v for v in vistos if v in {str(i) for i in ids}]


# Resolver


async def test_13_descartar_deja_el_contenido_intacto(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    persona = await _perfil(sesion_api)
    reporte = await _pendiente(
        sesion_api, "publicacion", objetivos["publicacion"], reportante=persona
    )
    otro = await _pendiente(
        sesion_api, "publicacion", objetivos["publicacion"], minutos=5
    )
    admin = await _admin(sesion_api, autenticar_como)

    r = await _resolver(cliente, reporte.id, "descartar", nota="No es spam")
    assert r.status_code == 200
    assert r.json()["estado"] == "descartado"

    publicacion = await _recargar(sesion_api, Publicacion, objetivos["publicacion"])
    assert publicacion.deleted_at is None
    # Descartar solo cierra este reporte
    assert (await _recargar(sesion_api, Reporte, otro.id)).estado == (
        EstadoReporte.PENDIENTE
    )
    acciones = await _acciones(sesion_api, objetivos["publicacion"])
    assert len(acciones) == 1
    assert acciones[0].moderador_id == admin.id
    assert acciones[0].accion == "descartar"
    assert acciones[0].nota == "No es spam"
    assert acciones[0].objetivo_tipo == "publicacion"


async def test_14_retirar_fija_deleted_at_y_revisa_todos_los_pendientes(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    persona = await _perfil(sesion_api)
    uno = await _pendiente(
        sesion_api, "publicacion", objetivos["publicacion"], reportante=persona
    )
    dos = await _pendiente(
        sesion_api, "publicacion", objetivos["publicacion"], minutos=5
    )
    ya_descartado = await _pendiente(
        sesion_api, "publicacion", objetivos["publicacion"], minutos=6
    )
    ya_descartado.estado = EstadoReporte.DESCARTADO
    ajeno = await _pendiente(sesion_api, "obra", objetivos["obra"], minutos=7)
    await sesion_api.flush()
    admin = await _admin(sesion_api, autenticar_como)

    r = await _resolver(cliente, uno.id, "retirar", nota="Es spam")
    assert r.status_code == 200
    assert r.json()["estado"] == "revisado"

    publicacion = await _recargar(sesion_api, Publicacion, objetivos["publicacion"])
    assert publicacion.deleted_at is not None
    assert (await _recargar(sesion_api, Reporte, dos.id)).estado == (
        EstadoReporte.REVISADO
    )
    assert (await _recargar(sesion_api, Reporte, ya_descartado.id)).estado == (
        EstadoReporte.DESCARTADO
    )
    assert (await _recargar(sesion_api, Reporte, ajeno.id)).estado == (
        EstadoReporte.PENDIENTE
    )
    # La fila sigue ahi: retirar nunca borra
    assert await sesion_api.get(Publicacion, objetivos["publicacion"]) is not None
    acciones = await _acciones(sesion_api, objetivos["publicacion"])
    assert [(a.accion, a.moderador_id) for a in acciones] == [("retirar", admin.id)]


async def test_15_retirar_conserva_el_deleted_at_previo(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    comentario = await _recargar(sesion_api, Comentario, objetivos["comentario"])
    comentario.deleted_at = INICIO
    reporte = await _pendiente(sesion_api, "comentario", comentario.id)
    await _admin(sesion_api, autenticar_como)

    assert (await _resolver(cliente, reporte.id, "retirar")).status_code == 200
    comentario = await _recargar(sesion_api, Comentario, objetivos["comentario"])
    assert comentario.deleted_at == INICIO


@pytest.mark.parametrize(
    ("tipo", "modelo"),
    [
        ("comentario", Comentario),
        ("obra", Obra),
        ("servicio", Servicio),
        ("medio", MediaAsset),
    ],
)
async def test_16_retirar_cada_tipo_retirable(
    cliente, sesion_api, autenticar_como, tipo, modelo
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    reporte = await _pendiente(sesion_api, tipo, objetivos[tipo])
    await _admin(sesion_api, autenticar_como)

    assert (await _resolver(cliente, reporte.id, "retirar")).status_code == 200
    assert (await _recargar(sesion_api, modelo, objetivos[tipo])).deleted_at is not None


async def test_17_retirar_un_perfil_da_422(cliente, sesion_api, autenticar_como):
    autor = await _perfil(sesion_api)
    reporte = await _pendiente(sesion_api, "perfil", autor.id)
    await _admin(sesion_api, autenticar_como)

    assert (await _resolver(cliente, reporte.id, "retirar")).status_code == 422
    # Sigue pendiente y sin accion: se puede descartar
    assert (await _recargar(sesion_api, Reporte, reporte.id)).estado == (
        EstadoReporte.PENDIENTE
    )
    assert await _acciones(sesion_api, autor.id) == []
    assert (await _resolver(cliente, reporte.id, "descartar")).status_code == 200


async def test_18_resolver_dos_veces_da_409(cliente, sesion_api, autenticar_como):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    reporte = await _pendiente(sesion_api, "obra", objetivos["obra"])
    await _admin(sesion_api, autenticar_como)

    assert (await _resolver(cliente, reporte.id, "descartar")).status_code == 200
    assert (await _resolver(cliente, reporte.id, "retirar")).status_code == 409
    assert (await _resolver(cliente, reporte.id, "descartar")).status_code == 409
    assert len(await _acciones(sesion_api, objetivos["obra"])) == 1
    obra = await _recargar(sesion_api, Obra, objetivos["obra"])
    assert obra.deleted_at is None


async def test_19_resolver_inexistente_o_invalido(cliente, sesion_api, autenticar_como):
    await _admin(sesion_api, autenticar_como)
    assert (await _resolver(cliente, uuid.uuid4(), "descartar")).status_code == 404
    assert (await _resolver(cliente, uuid.uuid4(), "borrar")).status_code == 422
    r = await _resolver(cliente, uuid.uuid4(), "descartar", nota="x" * 501)
    assert r.status_code == 422


# Reportes sin duplicados (DT38)


async def test_20_el_indice_rechaza_dos_pendientes_iguales(sesion_api):
    persona = await _perfil(sesion_api)
    objetivo = uuid.uuid4()
    await _pendiente(sesion_api, "obra", objetivo, reportante=persona)

    with pytest.raises(IntegrityError) as error:
        async with sesion_api.begin_nested():
            await _pendiente(sesion_api, "obra", objetivo, reportante=persona)
    assert error.value.orig.diag.constraint_name == INDICE_PENDIENTE

    # Otro objetivo, otra persona, o uno ya resuelto, no chocan
    await _pendiente(sesion_api, "obra", uuid.uuid4(), reportante=persona)
    await _pendiente(sesion_api, "obra", objetivo, reportante=await _perfil(sesion_api))
    resuelto = await _pendiente(sesion_api, "perfil", objetivo, reportante=persona)
    resuelto.estado = EstadoReporte.REVISADO
    await sesion_api.flush()
    await _pendiente(sesion_api, "perfil", objetivo, reportante=persona)


async def test_21_los_reportes_de_la_ia_no_entran_al_indice(sesion_api):
    objetivo = uuid.uuid4()
    await _pendiente(sesion_api, "obra", objetivo)
    await _pendiente(sesion_api, "obra", objetivo)


async def test_22_un_choque_devuelve_el_existente(
    cliente, sesion_api, autenticar_como, monkeypatch
):
    """Salta la busqueda previa: el choque lo atrapa el indice y se devuelve el
    pendiente que ya estaba."""
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    persona = await _perfil(sesion_api)
    autenticar_como(persona.id)
    existente = (
        await sesion_api.execute(
            insert(Reporte)
            .values(
                reportante_id=persona.id,
                objetivo_tipo="obra",
                objetivo_id=objetivos["obra"],
                motivo="spam",
            )
            .returning(Reporte.id)
        )
    ).scalar_one()

    original = servicio._pendiente
    llamadas = []

    async def _sin_ver_el_pendiente(*args, **kwargs):
        llamadas.append(1)
        return None if len(llamadas) == 1 else await original(*args, **kwargs)

    monkeypatch.setattr(servicio, "_pendiente", _sin_ver_el_pendiente)
    r = await _reportar(cliente, "obra", objetivos["obra"])
    assert r.status_code == 200, r.text
    assert r.json()["id"] == str(existente)
    assert len(llamadas) == 2
    stmt = select(func.count(Reporte.id)).where(
        Reporte.objetivo_id == objetivos["obra"]
    )
    assert (await sesion_api.execute(stmt)).scalar_one() == 1


# Lote 17: reportes completos


def test_21_separar_motivo_es_lo_inverso_de_motivo_completo():
    assert dominio.separar_motivo("spam") == ("spam", None)
    assert dominio.separar_motivo("plagio: copia de otra") == (
        "plagio",
        "copia de otra",
    )
    # Corta en el primero: el detalle conserva sus propios dos puntos
    assert dominio.separar_motivo("otro: a: b") == ("otro", "a: b")
    for motivo, detalle in [("spam", None), ("acoso", "me escribe: siempre")]:
        assert dominio.separar_motivo(dominio.motivo_completo(motivo, detalle)) == (
            motivo,
            detalle,
        )


def test_22_obra_de_duplicado():
    obra = uuid.uuid4()
    assert dominio.obra_de_duplicado(f"posible_duplicado: obra {obra}") == obra
    assert dominio.obra_de_duplicado("posible_duplicado: obra no-es-uuid") is None
    assert dominio.obra_de_duplicado(f"spam: obra {obra}") is None
    assert dominio.obra_de_duplicado("ia_contenido_sensible: algo") is None


async def _imagen(sesion_api, autor, **destino) -> MediaAsset:
    return await _agregar(
        sesion_api,
        MediaAsset(
            id=uuid.uuid4(),
            propietario_id=autor.id,
            tipo="imagen",
            storage_path=f"{autor.id}/{uuid.uuid4().hex}.webp",
            thumbnail_path=f"{autor.id}/{uuid.uuid4().hex}-mini.webp",
            bucket=settings.BUCKET_MEDIOS,
            subido_en=INICIO,
            **destino,
        ),
    )


async def _item(cliente, reporte) -> dict:
    r = await cliente.get(COLA, params={"tamano": 50})
    assert r.status_code == 200, r.text
    return next(i for i in r.json()["items"] if i["id"] == str(reporte.id))


async def test_23_la_cola_trae_el_contenido_de_cada_tipo(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    persona = await _perfil(sesion_api)
    # Dos medios en cada uno: el primero es el de menor orden
    await _imagen(sesion_api, autor, publicacion_id=objetivos["publicacion"], orden=2)
    primero_pub = await _imagen(
        sesion_api, autor, publicacion_id=objetivos["publicacion"], orden=1
    )
    await _imagen(sesion_api, autor, obra_id=objetivos["obra"], orden=2)
    primero_obra = await _imagen(sesion_api, autor, obra_id=objetivos["obra"], orden=1)
    obra = await _recargar(sesion_api, Obra, objetivos["obra"])
    obra.descripcion = "Acuarela"
    servicio_ = await _recargar(sesion_api, Servicio, objetivos["servicio"])
    servicio_.descripcion = "Retrato a mano"
    autor.bio = "Pinto colibries"
    await sesion_api.flush()
    reportes = {
        tipo: await _pendiente(sesion_api, tipo, id_, reportante=persona)
        for tipo, id_ in objetivos.items()
    }
    await _admin(sesion_api, autenticar_como)

    items = {tipo: await _item(cliente, r) for tipo, r in reportes.items()}

    def contenido(tipo):
        c = items[tipo]["contenido"]
        assert c["tipo"] == tipo
        assert c["retirado"] is False
        assert c["creado_en"]
        return c

    pub = contenido("publicacion")
    assert (pub["texto"], pub["titulo"], pub["calificacion"]) == ("Hola", None, None)
    assert pub["imagen_url"].endswith(primero_pub.thumbnail_path)
    assert contenido("comentario")["texto"] == "Comentario"
    assert contenido("comentario")["imagen_url"] is None
    obra_c = contenido("obra")
    assert (obra_c["titulo"], obra_c["texto"]) == ("Colibri", "Acuarela")
    assert obra_c["imagen_url"].endswith(primero_obra.thumbnail_path)
    assert (contenido("servicio")["titulo"], contenido("servicio")["texto"]) == (
        "Retrato",
        "Retrato a mano",
    )
    perfil_c = contenido("perfil")
    assert (perfil_c["titulo"], perfil_c["texto"]) == ("Ana", "Pinto colibries")
    assert perfil_c["imagen_url"] is None
    assert contenido("medio")["imagen_url"].endswith(".webp")
    resena = contenido("resena")
    assert (resena["texto"], resena["calificacion"]) == ("Muy bien", 4)
    for tipo in objetivos:
        # Todo lo de la prueba es del mismo perfil, resena incluida
        autor_resp = items[tipo]["contenido"]["autor"]
        assert autor_resp["handle"] == autor.handle, tipo
        assert set(autor_resp) >= {"handle", "nombre", "foto_url"}


async def test_24_la_cola_marca_lo_retirado_y_lo_que_ya_no_existe(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    retirada = await _recargar(sesion_api, Obra, objetivos["obra"])
    retirada.deleted_at = INICIO
    reporte_retirada = await _pendiente(sesion_api, "obra", objetivos["obra"])
    # Un id que no apunta a nada: el contenido va en null
    huerfano = await _pendiente(sesion_api, "publicacion", uuid.uuid4(), minutos=1)
    await _admin(sesion_api, autenticar_como)

    assert (await _item(cliente, reporte_retirada))["contenido"]["retirado"] is True
    item = await _item(cliente, huerfano)
    assert item["contenido"] is None
    assert item["original"] is None


async def test_25_detalle_y_reportante(cliente, sesion_api, autenticar_como):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    persona = await _perfil(sesion_api)
    autenticar_como(persona.id)
    creado = await _reportar(
        cliente, "obra", objetivos["obra"], "acoso", detalle="me insulta: siempre"
    )
    assert creado.status_code == 201
    assert creado.json()["detalle"] == "me insulta: siempre"
    sin_detalle = await _reportar(cliente, "servicio", objetivos["servicio"])
    ia = await _pendiente(sesion_api, "medio", objetivos["medio"], minutos=5)
    ia.motivo = "ia_posible_generada: patron repetido"
    await sesion_api.flush()
    await _admin(sesion_api, autenticar_como)

    r = await cliente.get(COLA, params={"tamano": 50})
    items = {i["id"]: i for i in r.json()["items"]}
    uno = items[creado.json()["id"]]
    assert uno["detalle"] == "me insulta: siempre"
    assert uno["motivo"] == "acoso: me insulta: siempre"
    assert uno["reportante"]["handle"] == persona.handle
    assert items[sin_detalle.json()["id"]]["detalle"] is None
    de_ia = items[str(ia.id)]
    assert de_ia["origen"] == "ia"
    assert de_ia["reportante"] is None
    assert de_ia["detalle"] == "patron repetido"
    # Los campos de antes siguen
    base = {"id", "objetivo_tipo", "objetivo_id", "motivo", "estado", "origen"}
    assert base <= set(uno)


async def test_26_un_plagio_lleva_el_original(cliente, sesion_api, autenticar_como):
    copista = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, copista)
    original = await _perfil(sesion_api, RolPerfil.ARTISTA)
    obra_original = await _agregar(
        sesion_api, Obra(id=uuid.uuid4(), artista_id=original.id, titulo="Aurora")
    )
    portada = await _imagen(sesion_api, original, obra_id=obra_original.id, orden=0)
    autenticar_como((await _perfil(sesion_api)).id)

    r = await _reportar(
        cliente,
        "obra",
        objetivos["obra"],
        "plagio",
        original_perfil_id=str(original.id),
        original_obra_id=str(obra_original.id),
    )
    assert r.status_code == 201, r.text
    reporte = await _recargar(sesion_api, Reporte, uuid.UUID(r.json()["id"]))
    assert reporte.original_perfil_id == original.id
    assert reporte.original_obra_id == obra_original.id
    solo_perfil = await _reportar(
        cliente, "perfil", copista.id, "plagio", original_perfil_id=str(original.id)
    )
    assert solo_perfil.status_code == 201, solo_perfil.text
    sin_original = await _pendiente(sesion_api, "obra", objetivos["obra"], minutos=9)

    await _admin(sesion_api, autenticar_como)
    item = await _item(cliente, reporte)
    assert item["original"]["perfil"]["handle"] == original.handle
    obra = item["original"]["obra"]
    assert obra["id"] == str(obra_original.id)
    assert obra["titulo"] == "Aurora"
    assert obra["imagen_url"].endswith(portada.thumbnail_path)
    assert obra["autor"]["handle"] == original.handle
    assert obra["creado_en"]
    perfil_solo = await _recargar(
        sesion_api, Reporte, uuid.UUID(solo_perfil.json()["id"])
    )
    assert (await _item(cliente, perfil_solo))["original"]["obra"] is None
    # Un reporte sin original lo trae en null
    assert (await _item(cliente, sin_original))["original"] is None


async def test_27_el_original_solo_con_plagio_y_si_existe(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    otra = await _perfil(sesion_api)
    autenticar_como((await _perfil(sesion_api)).id)
    obra = objetivos["obra"]

    for motivo in ("spam", "otro", "generado_por_ia"):
        r = await _reportar(
            cliente, "obra", obra, motivo, original_perfil_id=str(otra.id)
        )
        assert r.status_code == 422, motivo
        r = await _reportar(cliente, "obra", obra, motivo, original_obra_id=str(obra))
        assert r.status_code == 422, motivo
    for campo in ("original_perfil_id", "original_obra_id"):
        r = await _reportar(
            cliente, "obra", obra, "plagio", **{campo: str(uuid.uuid4())}
        )
        assert r.status_code == 404, campo
    # Una obra original ya retirada tampoco existe
    retirada = await _recargar(sesion_api, Obra, obra)
    retirada.deleted_at = INICIO
    await sesion_api.flush()
    r = await _reportar(
        cliente, "perfil", autor.id, "plagio", original_obra_id=str(obra)
    )
    assert r.status_code == 404
    # Nada quedo guardado
    stmt = select(func.count(Reporte.id)).where(Reporte.objetivo_id == obra)
    assert (await sesion_api.execute(stmt)).scalar_one() == 0


async def test_28_un_posible_duplicado_de_la_ia_trae_la_obra_original(
    cliente, sesion_api, autenticar_como
):
    autor = await _perfil(sesion_api)
    objetivos = await _contenido(sesion_api, autor)
    otra = await _perfil(sesion_api, RolPerfil.ARTISTA)
    anterior = await _agregar(
        sesion_api, Obra(id=uuid.uuid4(), artista_id=otra.id, titulo="Anterior")
    )
    ia = await _pendiente(sesion_api, "obra", objetivos["obra"])
    ia.motivo = f"posible_duplicado: obra {anterior.id}"
    roto = await _pendiente(sesion_api, "obra", objetivos["obra"], minutos=1)
    roto.motivo = f"posible_duplicado: obra {uuid.uuid4()}"
    await sesion_api.flush()
    await _admin(sesion_api, autenticar_como)

    item = await _item(cliente, ia)
    assert item["origen"] == "ia"
    assert item["original"]["perfil"] is None
    assert item["original"]["obra"]["id"] == str(anterior.id)
    assert item["original"]["obra"]["autor"]["handle"] == otra.handle
    # Si la obra ya no esta, no hay original
    assert (await _item(cliente, roto))["original"] is None


async def test_29_la_cola_no_hace_n_mas_1(
    cliente, sesion_api, autenticar_como, test_db
):
    autor = await _perfil(sesion_api)
    original = await _perfil(sesion_api, RolPerfil.ARTISTA)
    await _admin(sesion_api, autenticar_como)
    creados: list[Reporte] = []

    async def _ronda() -> None:
        persona = await _perfil(sesion_api)
        objetivos = await _contenido(sesion_api, autor)
        obra_original = await _agregar(
            sesion_api, Obra(id=uuid.uuid4(), artista_id=original.id, titulo="O")
        )
        await _imagen(sesion_api, autor, obra_id=objetivos["obra"], orden=0)
        await _imagen(sesion_api, original, obra_id=obra_original.id, orden=0)
        await _imagen(
            sesion_api, autor, publicacion_id=objetivos["publicacion"], orden=0
        )
        ronda = [
            await _pendiente(sesion_api, tipo, id_, reportante=persona)
            for tipo, id_ in objetivos.items()
        ]
        # Dos con original: una obra y un perfil
        ronda[2].original_obra_id = obra_original.id
        ronda[4].original_perfil_id = original.id
        await sesion_api.flush()
        creados.extend(ronda)

    async def _contar() -> int:
        contador = 0

        def _sumar(*_args) -> None:
            nonlocal contador
            contador += 1

        event.listen(test_db.sync_engine, "before_cursor_execute", _sumar)
        try:
            r = await cliente.get(COLA, params={"tamano": 50})
        finally:
            event.remove(test_db.sync_engine, "before_cursor_execute", _sumar)
        assert r.status_code == 200, r.text
        mios = {str(c.id) for c in creados}
        vistos = [i for i in r.json()["items"] if i["id"] in mios]
        assert len(vistos) == len(creados)
        assert all(i["contenido"] is not None for i in vistos)
        return contador

    await _ronda()
    con_una_ronda = await _contar()
    await _ronda()
    await _ronda()
    # Tres veces las filas, las mismas consultas
    assert await _contar() == con_una_ronda
