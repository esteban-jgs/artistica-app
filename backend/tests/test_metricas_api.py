"""Vistas y panel de metricas contra una base migrada. Cada prueba termina en rollback."""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import func, select

from src.api.deps import get_current_user_payload
from src.core.config import settings
from src.domain.metricas import dia_local
from src.main import app
from src.models import (
    Consulta,
    EstadoConsulta,
    EstadoObra,
    Obra,
    PlanArtista,
    PostView,
    Profile,
    Publicacion,
    RolPerfil,
)
from src.services import metricas as servicio

API = settings.API_V1_STR
VISTAS = f"{API}/metricas/vistas"
PANEL = f"{API}/metricas/panel"


@pytest.fixture
def cliente(async_client, sesion_api):  # noqa: ARG001  por su efecto
    return async_client


# Fabricas


async def _perfil(
    sesion_api, rol=RolPerfil.ARTISTA, *, plan=PlanArtista.TALLER, provincia=None
) -> Profile:
    perfil = Profile(
        id=uuid.uuid4(),
        handle=f"u{uuid.uuid4().hex[:12]}",
        nombre="Ana",
        rol=rol,
        plan=plan,
        provincia=provincia,
        categorias=[],
    )
    sesion_api.add(perfil)
    await sesion_api.flush()
    return perfil


async def _publicacion(sesion_api, artista, *, borrada=False) -> Publicacion:
    publicacion = Publicacion(
        id=uuid.uuid4(),
        artista_id=artista.id,
        texto="Mi ultima pieza",
        deleted_at=datetime.now(UTC) if borrada else None,
    )
    sesion_api.add(publicacion)
    await sesion_api.flush()
    return publicacion


async def _obra(sesion_api, artista, titulo="Paisaje") -> Obra:
    obra = Obra(
        id=uuid.uuid4(),
        artista_id=artista.id,
        titulo=titulo,
        estado=EstadoObra.DISPONIBLE,
        precio=Decimal("40000.00"),
    )
    sesion_api.add(obra)
    await sesion_api.flush()
    return obra


async def _consulta(
    sesion_api,
    cliente_,
    artista,
    creada,
    *,
    estado=EstadoConsulta.ABIERTA,
    obra=None,
) -> Consulta:
    consulta = Consulta(
        id=uuid.uuid4(),
        cliente_id=cliente_.id,
        artista_id=artista.id,
        obra_id=obra.id if obra else None,
        estado=estado,
        created_at=creada,
        ultimo_mensaje_at=creada,
    )
    sesion_api.add(consulta)
    await sesion_api.flush()
    return consulta


async def _vista(sesion_api, publicacion, persona, dia) -> None:
    sesion_api.add(
        PostView(publicacion_id=publicacion.id, profile_id=persona.id, dia=dia)
    )
    await sesion_api.flush()


async def _contar_vistas(sesion_api, publicacion) -> int:
    return await sesion_api.scalar(
        select(func.count())
        .select_from(PostView)
        .where(PostView.publicacion_id == publicacion.id)
    )


def _sin_token() -> None:
    app.dependency_overrides.pop(get_current_user_payload, None)


def _utc(anio, mes, dia, hora=12, minuto=0) -> datetime:
    return datetime(anio, mes, dia, hora, minuto, tzinfo=UTC)


def _hoy():
    return dia_local(datetime.now(UTC))


# Vistas


async def test_10_20_registrar_una_vista(cliente, sesion_api, autenticar_como):
    artista = await _perfil(sesion_api)
    persona = await _perfil(sesion_api, RolPerfil.PUBLICO)
    publicacion = await _publicacion(sesion_api, artista)
    autenticar_como(persona.id)

    r = await cliente.post(VISTAS, json={"publicaciones": [str(publicacion.id)]})

    assert r.status_code == 204
    assert await _contar_vistas(sesion_api, publicacion) == 1
    vista = await sesion_api.scalar(select(PostView))
    assert vista.profile_id == persona.id
    assert vista.dia == _hoy()
    assert vista.created_at is not None


async def test_10_21_las_vistas_propias_no_cuentan(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api)
    publicacion = await _publicacion(sesion_api, artista)
    autenticar_como(artista.id)

    r = await cliente.post(VISTAS, json={"publicaciones": [str(publicacion.id)]})

    assert r.status_code == 204
    assert await _contar_vistas(sesion_api, publicacion) == 0


async def test_10_22_misma_persona_el_mismo_dia_cuenta_una_vez(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api)
    persona = await _perfil(sesion_api, RolPerfil.PUBLICO)
    publicacion = await _publicacion(sesion_api, artista)
    autenticar_como(persona.id)
    id_ = str(publicacion.id)

    # Dos lotes y un id repetido dentro del mismo lote
    await cliente.post(VISTAS, json={"publicaciones": [id_, id_]})
    r = await cliente.post(VISTAS, json={"publicaciones": [id_]})

    assert r.status_code == 204
    assert await _contar_vistas(sesion_api, publicacion) == 1


async def test_10_23_al_dia_siguiente_cuenta_otra(sesion_api):
    artista = await _perfil(sesion_api)
    persona = await _perfil(sesion_api, RolPerfil.PUBLICO)
    publicacion = await _publicacion(sesion_api, artista)
    ahora = _utc(2026, 11, 10, 15)

    await servicio.registrar_vistas(sesion_api, persona.id, [publicacion.id], ahora)
    await servicio.registrar_vistas(sesion_api, persona.id, [publicacion.id], ahora)
    # 05:59 UTC del 11 todavia es el 10 en Costa Rica; 06:00 ya es el 11
    await servicio.registrar_vistas(
        sesion_api, persona.id, [publicacion.id], _utc(2026, 11, 11, 5, 59)
    )
    assert await _contar_vistas(sesion_api, publicacion) == 1
    await servicio.registrar_vistas(
        sesion_api, persona.id, [publicacion.id], _utc(2026, 11, 11, 6, 0)
    )

    assert await _contar_vistas(sesion_api, publicacion) == 2


async def test_10_24_lote_con_ids_validos_ajenos_e_inexistentes(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api)
    persona = await _perfil(sesion_api, RolPerfil.PUBLICO)
    una = await _publicacion(sesion_api, artista)
    otra = await _publicacion(sesion_api, artista)
    borrada = await _publicacion(sesion_api, artista, borrada=True)
    autenticar_como(persona.id)

    r = await cliente.post(
        VISTAS,
        json={
            "publicaciones": [
                str(una.id),
                str(uuid.uuid4()),
                str(otra.id),
                str(borrada.id),
            ]
        },
    )

    assert r.status_code == 204
    assert await _contar_vistas(sesion_api, una) == 1
    assert await _contar_vistas(sesion_api, otra) == 1
    assert await _contar_vistas(sesion_api, borrada) == 0


async def test_10_25_un_id_inexistente_se_ignora(cliente, sesion_api, autenticar_como):
    persona = await _perfil(sesion_api, RolPerfil.PUBLICO)
    autenticar_como(persona.id)

    r = await cliente.post(VISTAS, json={"publicaciones": [str(uuid.uuid4())]})

    assert r.status_code == 204


async def test_10_26_mas_de_50_ids_dan_422(cliente, sesion_api, autenticar_como):
    persona = await _perfil(sesion_api, RolPerfil.PUBLICO)
    autenticar_como(persona.id)

    r = await cliente.post(
        VISTAS, json={"publicaciones": [str(uuid.uuid4()) for _ in range(51)]}
    )
    assert r.status_code == 422

    r = await cliente.post(VISTAS, json={"publicaciones": []})
    assert r.status_code == 422

    # 50 justos se aceptan
    r = await cliente.post(
        VISTAS, json={"publicaciones": [str(uuid.uuid4()) for _ in range(50)]}
    )
    assert r.status_code == 204


async def test_10_27_sin_token_da_401(cliente, sesion_api):  # noqa: ARG001
    _sin_token()

    r = await cliente.post(VISTAS, json={"publicaciones": [str(uuid.uuid4())]})
    assert r.status_code == 401

    assert (await cliente.get(PANEL)).status_code == 401


# Panel


async def test_10_30_el_panel_de_un_publico_da_403(
    cliente, sesion_api, autenticar_como
):
    publico = await _perfil(sesion_api, RolPerfil.PUBLICO)
    autenticar_como(publico.id)

    assert (await cliente.get(PANEL)).status_code == 403


async def test_10_31_taller_se_recorta_y_no_ve_lo_de_estudio(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api, plan=PlanArtista.TALLER)
    autenticar_como(artista.id)
    hoy = _hoy()

    r = await cliente.get(PANEL, params={"desde": str(hoy - timedelta(days=100))})

    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["plan"] == "taller"
    assert cuerpo["limitado_por_plan"] is True
    assert cuerpo["desde"] == str(hoy - timedelta(days=29))
    assert cuerpo["hasta"] == str(hoy)
    assert len(cuerpo["por_dia"]) == 30
    for campo in (
        "obras_con_consultas",
        "publicaciones_mas_vistas",
        "consultas_por_dia_semana",
        "consultas_por_hora",
        "provincias",
    ):
        assert cuerpo[campo] is None


async def test_10_32_taller_sin_fechas_no_esta_limitado(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api)
    autenticar_como(artista.id)

    cuerpo = (await cliente.get(PANEL)).json()

    assert cuerpo["limitado_por_plan"] is False
    assert len(cuerpo["por_dia"]) == 30
    assert cuerpo["conversion"] is None


async def test_10_33_rangos_invalidos_dan_422(cliente, sesion_api, autenticar_como):
    artista = await _perfil(sesion_api, plan=PlanArtista.ESTUDIO)
    autenticar_como(artista.id)

    r = await cliente.get(PANEL, params={"desde": "2026-11-05", "hasta": "2026-11-04"})
    assert r.status_code == 422

    r = await cliente.get(PANEL, params={"desde": "2024-01-01", "hasta": "2026-01-01"})
    assert r.status_code == 422

    r = await cliente.get(PANEL, params={"desde": "no-es-fecha"})
    assert r.status_code == 422


async def test_10_34_estudio_ve_el_historial_completo(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api, plan=PlanArtista.ESTUDIO)
    autenticar_como(artista.id)
    hoy = _hoy()

    cuerpo = (
        await cliente.get(PANEL, params={"desde": str(hoy - timedelta(days=100))})
    ).json()

    assert cuerpo["limitado_por_plan"] is False
    assert len(cuerpo["por_dia"]) == 101
    assert cuerpo["consultas_por_dia_semana"] == [0] * 7
    assert cuerpo["consultas_por_hora"] == [0] * 24
    assert cuerpo["obras_con_consultas"] == []
    assert cuerpo["provincias"] == []


async def test_10_35_vistas_personas_y_por_dia_con_ceros(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api)
    ajeno = await _perfil(sesion_api)
    ana = await _perfil(sesion_api, RolPerfil.PUBLICO)
    beto = await _perfil(sesion_api, RolPerfil.PUBLICO)
    una = await _publicacion(sesion_api, artista)
    otra = await _publicacion(sesion_api, artista)
    de_otro = await _publicacion(sesion_api, ajeno)
    hoy = _hoy()
    anteayer = hoy - timedelta(days=2)
    await _vista(sesion_api, una, ana, hoy)
    await _vista(sesion_api, otra, ana, hoy)
    await _vista(sesion_api, una, beto, hoy)
    await _vista(sesion_api, una, ana, anteayer)
    # Fuera del rango y de otro artista: no cuentan
    await _vista(sesion_api, una, beto, hoy - timedelta(days=60))
    await _vista(sesion_api, de_otro, ana, hoy)
    autenticar_como(artista.id)

    cuerpo = (await cliente.get(PANEL, params={"desde": str(anteayer)})).json()

    assert cuerpo["vistas"] == 4
    assert cuerpo["personas"] == 2
    assert [d["dia"] for d in cuerpo["por_dia"]] == [
        str(anteayer),
        str(hoy - timedelta(days=1)),
        str(hoy),
    ]
    assert [d["vistas"] for d in cuerpo["por_dia"]] == [1, 0, 3]


async def test_10_36_la_conversion_cuenta_solo_las_convertidas(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api)
    cliente_ = await _perfil(sesion_api, RolPerfil.PUBLICO)
    reciente = datetime.now(UTC) - timedelta(days=1)
    for estado in (
        EstadoConsulta.CONVERTIDA,
        EstadoConsulta.ABIERTA,
        EstadoConsulta.COTIZADA,
        EstadoConsulta.DESCARTADA,
    ):
        await _consulta(sesion_api, cliente_, artista, reciente, estado=estado)
    # Una convertida fuera del rango y una de otro artista no cuentan
    await _consulta(
        sesion_api,
        cliente_,
        artista,
        datetime.now(UTC) - timedelta(days=90),
        estado=EstadoConsulta.CONVERTIDA,
    )
    otro = await _perfil(sesion_api)
    await _consulta(
        sesion_api, cliente_, otro, reciente, estado=EstadoConsulta.CONVERTIDA
    )
    autenticar_como(artista.id)

    cuerpo = (await cliente.get(PANEL)).json()

    assert cuerpo["consultas"] == 4
    assert cuerpo["consultas_convertidas"] == 1
    assert Decimal(cuerpo["conversion"]) == Decimal("25.00")
    assert sum(d["consultas"] for d in cuerpo["por_dia"]) == 4


async def test_10_37_estudio_obras_hora_dia_y_provincias(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api, plan=PlanArtista.ESTUDIO)
    guanacaste = await _perfil(sesion_api, RolPerfil.PUBLICO, provincia="Guanacaste")
    heredia = await _perfil(sesion_api, RolPerfil.PUBLICO, provincia="Heredia")
    sin_provincia = await _perfil(sesion_api, RolPerfil.PUBLICO)
    paisaje = await _obra(sesion_api, artista, "Paisaje")
    retrato = await _obra(sesion_api, artista, "Retrato")

    # 03:00 UTC son las 21:00 del dia anterior en Costa Rica. Se fija un lunes
    # a las 03:00 UTC: en Costa Rica es el domingo a las 21
    hoy = _hoy()
    lunes = hoy - timedelta(days=(hoy.weekday() - 0) % 7 + 7)
    madrugada = datetime(lunes.year, lunes.month, lunes.day, 3, 0, tzinfo=UTC)
    # Un miercoles a las 15:00 UTC: miercoles a las 9
    miercoles = lunes + timedelta(days=2)
    tarde = datetime(miercoles.year, miercoles.month, miercoles.day, 15, 0, tzinfo=UTC)

    await _consulta(sesion_api, guanacaste, artista, madrugada, obra=paisaje)
    await _consulta(sesion_api, heredia, artista, tarde, obra=paisaje)
    await _consulta(sesion_api, sin_provincia, artista, tarde, obra=retrato)
    await _consulta(sesion_api, guanacaste, artista, tarde)
    autenticar_como(artista.id)

    cuerpo = (
        await cliente.get(
            PANEL, params={"desde": str(lunes - timedelta(days=1)), "hasta": str(hoy)}
        )
    ).json()

    assert cuerpo["limitado_por_plan"] is False
    assert cuerpo["consultas"] == 4
    assert cuerpo["obras_con_consultas"] == [
        {"obra_id": str(paisaje.id), "titulo": "Paisaje", "consultas": 2},
        {"obra_id": str(retrato.id), "titulo": "Retrato", "consultas": 1},
    ]
    # La consulta de las 03:00 UTC del lunes cae en el domingo a las 21
    semana = cuerpo["consultas_por_dia_semana"]
    assert len(semana) == 7
    assert semana[6] == 1  # domingo
    assert semana[0] == 0  # lunes
    assert semana[2] == 3  # miercoles
    horas = cuerpo["consultas_por_hora"]
    assert len(horas) == 24
    assert horas[21] == 1
    assert horas[9] == 3
    assert sum(horas) == 4
    # El orden es de mayor a menor; con empate, por nombre y el nulo al final
    assert cuerpo["provincias"] == [
        {"provincia": "Guanacaste", "consultas": 2},
        {"provincia": "Heredia", "consultas": 1},
        {"provincia": None, "consultas": 1},
    ]
    # La consulta del domingo se cuenta ese dia en por_dia
    dias = {d["dia"]: d["consultas"] for d in cuerpo["por_dia"]}
    assert dias[str(lunes - timedelta(days=1))] == 1
    assert dias[str(lunes)] == 0
    assert dias[str(miercoles)] == 3


async def test_10_38_estudio_publicaciones_mas_vistas(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api, plan=PlanArtista.ESTUDIO)
    ana = await _perfil(sesion_api, RolPerfil.PUBLICO)
    beto = await _perfil(sesion_api, RolPerfil.PUBLICO)
    popular = await _publicacion(sesion_api, artista)
    callada = await _publicacion(sesion_api, artista)
    hoy = _hoy()
    await _vista(sesion_api, popular, ana, hoy)
    await _vista(sesion_api, popular, beto, hoy)
    await _vista(sesion_api, callada, ana, hoy)
    autenticar_como(artista.id)

    cuerpo = (await cliente.get(PANEL)).json()

    assert cuerpo["publicaciones_mas_vistas"] == [
        {"publicacion_id": str(popular.id), "vistas": 2},
        {"publicacion_id": str(callada.id), "vistas": 1},
    ]


async def test_10_39_los_rankings_se_limitan_a_diez(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api, plan=PlanArtista.ESTUDIO)
    persona = await _perfil(sesion_api, RolPerfil.PUBLICO)
    reciente = datetime.now(UTC) - timedelta(days=1)
    for i in range(12):
        obra = await _obra(sesion_api, artista, f"Obra {i}")
        await _consulta(sesion_api, persona, artista, reciente, obra=obra)
        await _vista(
            sesion_api, await _publicacion(sesion_api, artista), persona, _hoy()
        )
    autenticar_como(artista.id)

    cuerpo = (await cliente.get(PANEL)).json()

    assert len(cuerpo["obras_con_consultas"]) == 10
    assert len(cuerpo["publicaciones_mas_vistas"]) == 10
