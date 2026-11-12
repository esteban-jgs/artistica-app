"""Paginas de la demo de la pasarela falsa y sus parametros. Contra una base
migrada; cada prueba termina en rollback."""

import importlib
import uuid
from decimal import Decimal
from types import SimpleNamespace
from urllib.parse import urlsplit

import pytest
from pydantic import AnyHttpUrl

from src.api.deps import get_pasarela
from src.api.v1 import demo, router
from src.core.config import settings
from src.main import app
from src.payments.contrato import EstadoOperacion, MetodoPago, SolicitudCobro
from src.payments.errores import SolicitudInvalida
from src.payments.fabrica import construir_pasarela
from src.payments.falsa import MEDIO_PAGO_3DS, PasarelaFalsa
from tests.test_cobros_api import cobro_db
from tests.test_pedidos_api import encargo, pagar, ruta_verificar
from tests.test_perfiles_api import API, _artista

URL_BASE = "https://api.demo.test"
PREFIJO = f"{URL_BASE}{API}/demo/pasarela"


@pytest.fixture
def pasarela_demo():
    """Falsa con las URLs de la demo, puesta como la pasarela de la API."""
    pasarela = PasarelaFalsa(url_base=URL_BASE)
    app.dependency_overrides[get_pasarela] = lambda: pasarela
    yield pasarela
    app.dependency_overrides.pop(get_pasarela, None)


@pytest.fixture
def cliente(async_client, sesion_api, pasarela_demo, almacenamiento_falso):  # noqa: ARG001  por su efecto
    return async_client


def _ruta(url: str) -> str:
    """El camino de una URL de la demo, para pedirla al cliente de prueba."""
    return urlsplit(url).path


async def _cobro_con_3ds(cliente, autenticar_como, sesion_api, pasarela):
    escena = await encargo(cliente, autenticar_como, sesion_api, pasarela)
    autenticar_como(escena.comprador.id)
    r = await pagar(cliente, escena.pedido_id, "anticipo", MEDIO_PAGO_3DS)
    assert r.status_code == 200, r.text
    url = r.json()["url_autenticacion"]
    assert url.startswith(f"{PREFIJO}/3ds/")
    return escena, r.json()["cobro"]["id"], url


# Onboarding


async def test_01_onboarding_por_la_pagina_habilita_el_cobro(cliente, autenticar_como):
    await _artista(cliente, autenticar_como)
    r = await cliente.post(f"{API}/perfiles/yo/onboarding")
    url = r.json()["url_onboarding"]
    assert url.startswith(f"{PREFIJO}/onboarding/")
    assert r.json()["puede_cobrar"] is False

    pagina = await cliente.get(_ruta(url))
    assert pagina.status_code == 200
    assert pagina.headers["content-type"].startswith("text/html")

    r = await cliente.get(f"{API}/perfiles/yo/onboarding")
    assert r.json()["estado"] == "completado"
    assert r.json()["puede_cobrar"] is True


async def test_02_onboarding_de_cuenta_desconocida_da_404(cliente):
    r = await cliente.get(f"{API}/demo/pasarela/onboarding/cuenta_que_no_existe")
    assert r.status_code == 404


async def test_02b_id_sin_perfil_da_404_y_no_toca_la_pasarela(cliente, pasarela_demo):
    # Con recuperar_cuentas la falsa recrearia cualquier id: la pagina no debe llegar
    pasarela_demo._recuperar_cuentas = True
    antes = pasarela_demo.total_cuentas
    r = await cliente.get(f"{API}/demo/pasarela/onboarding/cuenta_al_azar")
    assert r.status_code == 404
    assert pasarela_demo.total_cuentas == antes


# 3DS


async def test_03_3ds_aprobado_deja_el_anticipo_pagado(
    cliente, autenticar_como, sesion_api, pasarela_demo
):
    escena, cobro_id, url = await _cobro_con_3ds(
        cliente, autenticar_como, sesion_api, pasarela_demo
    )
    pagina = await cliente.get(_ruta(url))
    assert pagina.status_code == 200
    assert "Aprobar" in pagina.text
    assert "Rechazar" in pagina.text

    r = await cliente.post(_ruta(url), data={"decision": "aprobar"})
    assert r.status_code == 303
    assert r.headers["location"] == settings.URL_RETORNO_PAGO

    r = await cliente.post(ruta_verificar(cobro_id))
    assert r.json()["resultado"] == "completado", r.text
    assert r.json()["pedido"]["estado"] == "anticipo_pagado"
    referencia = (await cobro_db(sesion_api, cobro_id)).referencia_pasarela
    estado = pasarela_demo.inspeccionar_cobro(referencia).estado
    assert estado is EstadoOperacion.CAPTURADO
    assert escena.pedido_id


async def test_04_3ds_rechazado_deja_el_cobro_rechazado(
    cliente, autenticar_como, sesion_api, pasarela_demo
):
    _, cobro_id, url = await _cobro_con_3ds(
        cliente, autenticar_como, sesion_api, pasarela_demo
    )
    r = await cliente.post(_ruta(url), data={"decision": "rechazar"})
    assert r.status_code == 303
    assert r.headers["location"] == settings.URL_RETORNO_PAGO

    r = await cliente.post(ruta_verificar(cobro_id))
    assert r.json()["resultado"] == "rechazado", r.text
    assert r.json()["pedido"]["estado"] == "cotizado"


async def test_05_3ds_con_referencia_desconocida_da_404(cliente):
    ruta = f"{API}/demo/pasarela/3ds/cobro_que_no_existe"
    assert (await cliente.get(ruta)).status_code == 404
    r = await cliente.post(ruta, data={"decision": "aprobar"})
    assert r.status_code == 404


async def test_06_3ds_que_ya_no_espera_da_404(
    cliente, autenticar_como, sesion_api, pasarela_demo
):
    _, _, url = await _cobro_con_3ds(
        cliente, autenticar_como, sesion_api, pasarela_demo
    )
    assert (
        await cliente.post(_ruta(url), data={"decision": "aprobar"})
    ).status_code == 303
    r = await cliente.post(_ruta(url), data={"decision": "aprobar"})
    assert r.status_code == 404


async def test_07_3ds_con_decision_invalida_da_422(
    cliente, autenticar_como, sesion_api, pasarela_demo
):
    _, _, url = await _cobro_con_3ds(
        cliente, autenticar_como, sesion_api, pasarela_demo
    )
    for datos in ({"decision": "quizas"}, {}):
        r = await cliente.post(_ruta(url), data=datos)
        assert r.status_code == 422
    # Sigue esperando el 3DS
    assert (await cliente.get(_ruta(url))).status_code == 200


# Existencia de las rutas


def _caminos(rutas) -> list[str]:
    """Los caminos de un router, entrando en los routers incluidos."""
    caminos: list[str] = []
    for ruta in rutas:
        interno = getattr(ruta, "original_router", None)
        if interno is not None:
            caminos.extend(_caminos(interno.routes))
        else:
            caminos.append(ruta.path)
    return caminos


def _rutas_demo(enrutador) -> list[str]:
    return sorted(c for c in _caminos(enrutador.api_router.routes) if "demo" in c)


def test_08_las_rutas_existen_con_la_falsa_fuera_de_produccion():
    assert _rutas_demo(router) == [
        "/demo/pasarela/3ds/{referencia}",
        "/demo/pasarela/3ds/{referencia}",
        "/demo/pasarela/onboarding/{cuenta_id}",
    ]


@pytest.mark.parametrize(
    ("cambios", "habilitada"),
    [
        ({"ENVIRONMENT": "demo"}, True),
        ({"ENVIRONMENT": "dev"}, True),
        ({"ENVIRONMENT": "production"}, False),
        ({"ENVIRONMENT": "Prod"}, False),
        ({"ENVIRONMENT": "demo", "PASARELA": "onvo"}, False),
    ],
)
def test_09_demo_habilitada(cambios, habilitada):
    # Una produccion con la falsa ni siquiera carga en Settings: se simula
    config = SimpleNamespace(**{"ENVIRONMENT": "dev", "PASARELA": "falsa", **cambios})
    assert demo.demo_habilitada(config) is habilitada


def test_10_el_router_no_incluye_las_rutas_fuera_de_la_falsa(monkeypatch):
    try:
        with monkeypatch.context() as parche:
            parche.setattr(settings, "PASARELA", "onvo")
            recargado = importlib.reload(router)
            assert _rutas_demo(recargado) == []
    finally:
        # Con la configuracion de prueba otra vez, el router vuelve a tenerlas
        assert _rutas_demo(importlib.reload(router))


# Parametros de la falsa


async def test_11_sin_url_base_las_urls_son_las_de_siempre():
    pasarela = PasarelaFalsa()
    cuenta = await pasarela.crear_cuenta_conectada(
        nombre="Ana", tarifa_porcentaje=Decimal(8), clave_idempotencia="c-1"
    )
    assert cuenta.url_onboarding.startswith("https://pasarela-falsa.invalid/")


async def test_12_url_base_con_barra_final_no_duplica_la_barra():
    pasarela = PasarelaFalsa(url_base=f"{URL_BASE}/")
    cuenta = await pasarela.crear_cuenta_conectada(
        nombre="Ana", tarifa_porcentaje=Decimal(8), clave_idempotencia="c-1"
    )
    assert cuenta.url_onboarding == f"{PREFIJO}/onboarding/{cuenta.id}"


def _solicitud(cuenta_id: str) -> SolicitudCobro:
    return SolicitudCobro(
        monto=Decimal(5000),
        metodo=MetodoPago.TARJETA,
        cuenta_conectada_id=cuenta_id,
        clave_idempotencia=f"clave-{uuid.uuid4()}",
        descripcion="Anticipo",
        metadatos={"pedido_id": "p-1", "cobro_id": "c-1"},
    )


async def test_13_recuperar_cuentas_acepta_una_cuenta_desconocida():
    pasarela = PasarelaFalsa(recuperar_cuentas=True)
    resultado = await pasarela.cobrar(_solicitud("cuenta_de_antes_del_reinicio"))
    assert resultado.estado is EstadoOperacion.CAPTURADO
    assert pasarela.tarifa_de("cuenta_de_antes_del_reinicio") == 0
    consulta = await pasarela.consultar_cuenta("otra_cuenta_de_antes")
    assert consulta.estado.value == "completada"


async def test_14_sin_recuperar_cuentas_una_desconocida_sigue_fallando():
    pasarela = PasarelaFalsa()
    with pytest.raises(SolicitudInvalida):
        await pasarela.cobrar(_solicitud("cuenta_desconocida"))
    with pytest.raises(SolicitudInvalida):
        await pasarela.consultar_cuenta("cuenta_desconocida")


async def test_15_la_fabrica_usa_la_demo_solo_con_environment_demo(monkeypatch):
    monkeypatch.setattr(settings, "URL_PUBLICA_API", AnyHttpUrl(URL_BASE))

    monkeypatch.setattr(settings, "ENVIRONMENT", "demo")
    demostracion = construir_pasarela("falsa")
    cuenta = await demostracion.crear_cuenta_conectada(
        nombre="Ana", tarifa_porcentaje=Decimal(8), clave_idempotencia="c-1"
    )
    assert cuenta.url_onboarding == f"{PREFIJO}/onboarding/{cuenta.id}"
    resultado = await demostracion.cobrar(_solicitud("cuenta_desconocida"))
    assert resultado.estado is EstadoOperacion.CAPTURADO

    monkeypatch.setattr(settings, "ENVIRONMENT", "dev")
    comun = construir_pasarela("falsa")
    cuenta = await comun.crear_cuenta_conectada(
        nombre="Ana", tarifa_porcentaje=Decimal(8), clave_idempotencia="c-1"
    )
    assert cuenta.url_onboarding.startswith("https://pasarela-falsa.invalid/")
    with pytest.raises(SolicitudInvalida):
        await comun.cobrar(_solicitud("cuenta_desconocida"))
