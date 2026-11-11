"""Analitica de la plataforma y reportes CSV contra una base migrada.

Cada prueba arma su escenario en enero de 2001, un rango que nadie mas usa, y
termina en rollback. Las horas estan en UTC y los dias, en Costa Rica (UTC-6).
"""

import csv
import io
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from types import SimpleNamespace

import pytest

from src.core.config import settings
from src.models import (
    Consulta,
    EstadoConsulta,
    EstadoPedido,
    LedgerEntry,
    Pedido,
    PlanArtista,
    PostView,
    Profile,
    Publicacion,
    Reporte,
    Resena,
    RolPerfil,
    TipoPedido,
)
from src.services.ledger import CAPTURA, REEMBOLSO

API = settings.API_V1_STR
ANALITICA = f"{API}/admin/analitica"
PEDIDOS_CSV = f"{API}/admin/analitica/pedidos.csv"
INGRESOS_CSV = f"{API}/metricas/ingresos.csv"
RANGO = {"desde": "2001-01-01", "hasta": "2001-01-31"}
BOM = b"\xef\xbb\xbf"


@pytest.fixture
def cliente(async_client, sesion_api):  # noqa: ARG001  por su efecto
    return async_client


def _utc(dia, hora=12, minuto=0, mes=1, anio=2001) -> datetime:
    return datetime(anio, mes, dia, hora, minuto, tzinfo=UTC)


# Fabricas


async def _perfil(
    sesion_api,
    rol=RolPerfil.PUBLICO,
    *,
    plan=PlanArtista.TALLER,
    provincia=None,
    categorias=(),
) -> Profile:
    perfil = Profile(
        id=uuid.uuid4(),
        handle=f"u{uuid.uuid4().hex[:12]}",
        nombre="Ana",
        rol=rol,
        plan=plan,
        provincia=provincia,
        categorias=list(categorias),
        created_at=_utc(5),
    )
    sesion_api.add(perfil)
    await sesion_api.flush()
    return perfil


async def _consulta(sesion_api, cliente_, artista, creada, estado) -> Consulta:
    consulta = Consulta(
        id=uuid.uuid4(),
        cliente_id=cliente_.id,
        artista_id=artista.id,
        estado=estado,
        created_at=creada,
        ultimo_mensaje_at=creada,
    )
    sesion_api.add(consulta)
    await sesion_api.flush()
    return consulta


async def _pedido(sesion_api, consulta, tipo, estado, monto, creado) -> Pedido:
    pedido = Pedido(
        id=uuid.uuid4(),
        consulta_id=consulta.id,
        cliente_id=consulta.cliente_id,
        artista_id=consulta.artista_id,
        tipo=tipo,
        estado=estado,
        descripcion="Retrato",
        monto_total=Decimal(monto),
        tarifa_porcentaje=Decimal("10"),
        anticipo_porcentaje=None
        if tipo == TipoPedido.OBRA_DISPONIBLE
        else Decimal("50"),
        created_at=creado,
    )
    sesion_api.add(pedido)
    await sesion_api.flush()
    return pedido


async def _asiento(sesion_api, pedido, tipo, bruto, tarifa, ocurrido) -> LedgerEntry:
    asiento = LedgerEntry(
        id=uuid.uuid4(),
        pedido_id=pedido.id,
        profile_id=pedido.artista_id,
        clave=f"{tipo}-{uuid.uuid4()}",
        tipo_evento=tipo,
        monto_bruto=Decimal(bruto),
        tarifa_artistica=None if tarifa is None else Decimal(tarifa),
        ocurrido_en=ocurrido,
    )
    sesion_api.add(asiento)
    await sesion_api.flush()
    return asiento


async def _resena(sesion_api, pedido, autor, destinatario, nota, creada) -> None:
    sesion_api.add(
        Resena(
            pedido_id=pedido.id,
            autor_id=autor.id,
            destinatario_id=destinatario.id,
            calificacion=nota,
            created_at=creada,
        )
    )
    await sesion_api.flush()


async def _escenario(sesion_api, *, plan_a=PlanArtista.ESTUDIO) -> SimpleNamespace:
    """Dos artistas con categorias distintas, tres clientes (San Jose, Heredia y
    sin provincia), consultas a distintas horas, pedidos en varios estados y
    capturas y reembolsos en el ledger. Todo en enero de 2001.
    """
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    admin.created_at = _utc(1, mes=3)  # fuera del rango
    a = await _perfil(
        sesion_api, RolPerfil.ARTISTA, plan=plan_a, categorias=["ilustracion", "musica"]
    )
    b = await _perfil(sesion_api, RolPerfil.ARTISTA, categorias=["fotografia"])
    c1 = await _perfil(sesion_api, provincia="San José")
    c2 = await _perfil(sesion_api, provincia="Heredia")
    c3 = await _perfil(sesion_api)

    conv, abierta = EstadoConsulta.CONVERTIDA, EstadoConsulta.ABIERTA
    # 2001-01-10 es miercoles; 15 es lunes y 16 es martes
    k1 = await _consulta(sesion_api, c1, a, _utc(10, 15), conv)  # 09:00
    await _consulta(sesion_api, c2, a, _utc(10, 18), abierta)  # 12:00
    # 03:00 UTC del 11 son las 21:00 del 10 en Costa Rica
    k3 = await _consulta(sesion_api, c1, b, _utc(11, 3), conv)
    k4 = await _consulta(sesion_api, c3, b, _utc(15, 14), conv)  # 08:00
    k5 = await _consulta(sesion_api, c2, a, _utc(16, 16), conv)  # 10:00
    # Fuera del rango por un minuto de cada lado
    await _consulta(sesion_api, c1, a, _utc(1, 5, 59), abierta)  # 31 dic, 23:59
    await _consulta(sesion_api, c1, a, _utc(1, 6, 0, mes=2), abierta)  # 1 feb, 00:00

    p1 = await _pedido(
        sesion_api,
        k1,
        TipoPedido.ENCARGO,
        EstadoPedido.COMPLETADO,
        "10000.00",
        _utc(10, 16),
    )
    p3 = await _pedido(
        sesion_api,
        k3,
        TipoPedido.EVENTO,
        EstadoPedido.ANTICIPO_PAGADO,
        "20000.00",
        _utc(11, 4),
    )
    p4 = await _pedido(
        sesion_api,
        k4,
        TipoPedido.OBRA_DISPONIBLE,
        EstadoPedido.CANCELADO,
        "5000.00",
        _utc(15, 15),
    )
    p5 = await _pedido(
        sesion_api,
        k5,
        TipoPedido.ENCARGO,
        EstadoPedido.SALDO_PAGADO,
        "8000.00",
        _utc(16, 17),
    )

    await _asiento(sesion_api, p1, CAPTURA, "5000.00", "500.00", _utc(10, 17))
    await _asiento(sesion_api, p1, CAPTURA, "5000.00", "500.00", _utc(12, 17))
    await _asiento(sesion_api, p1, REEMBOLSO, "1000.00", None, _utc(20, 17))
    await _asiento(sesion_api, p3, CAPTURA, "10000.00", "1000.00", _utc(11, 4))
    await _asiento(sesion_api, p5, CAPTURA, "4000.00", "400.00", _utc(17, 17))
    # Un cobro de febrero, fuera del rango
    await _asiento(sesion_api, p3, CAPTURA, "7000.00", "700.00", _utc(2, 12, mes=2))

    await _resena(sesion_api, p1, c1, a, 5, _utc(12))
    await _resena(sesion_api, p5, c2, a, 4, _utc(20))
    await _resena(sesion_api, p3, c1, b, 3, _utc(13))
    # De febrero: fuera del rango, pero cuenta en el promedio total del artista
    await _resena(sesion_api, p1, c2, a, 1, _utc(5, mes=2))

    publicacion = Publicacion(id=uuid.uuid4(), artista_id=a.id, texto="Mi pieza")
    sesion_api.add(publicacion)
    await sesion_api.flush()
    for persona, dia in (
        (c1, date(2001, 1, 10)),
        (c2, date(2001, 1, 10)),
        (c1, date(2001, 2, 3)),
    ):
        sesion_api.add(
            PostView(publicacion_id=publicacion.id, profile_id=persona.id, dia=dia)
        )
    await sesion_api.flush()

    return SimpleNamespace(
        admin=admin, a=a, b=b, c1=c1, c2=c2, c3=c3, p1=p1, p3=p3, p4=p4, p5=p5
    )


def _filas(respuesta) -> list[list[str]]:
    assert respuesta.content.startswith(BOM)
    texto = respuesta.content.decode("utf-8-sig")
    return list(csv.reader(io.StringIO(texto)))


def _dinero(valor) -> Decimal:
    return Decimal(valor)


# Analitica


async def test_15_10_resumen_con_conteos_conversion_y_montos(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    r = await cliente.get(ANALITICA, params=RANGO)

    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["desde"] == "2001-01-01"
    assert cuerpo["hasta"] == "2001-01-31"
    resumen = cuerpo["resumen"]
    assert resumen["perfiles_nuevos"] == 5
    assert resumen["artistas_nuevos"] == 2
    assert resumen["consultas"] == 5
    assert resumen["consultas_convertidas"] == 4
    assert _dinero(resumen["conversion"]) == Decimal("80.00")
    assert resumen["pedidos"] == 4
    # completado y saldo_pagado
    assert resumen["pedidos_completados"] == 2
    assert _dinero(resumen["monto_cobrado"]) == Decimal("24000.00")
    assert _dinero(resumen["monto_reembolsado"]) == Decimal("1000.00")
    assert _dinero(resumen["tarifa_servicio"]) == Decimal("2400.00")
    # 24000 entre los tres pedidos con captura
    assert _dinero(resumen["ticket_promedio"]) == Decimal("8000.00")
    assert _dinero(resumen["calificacion_promedio"]) == Decimal("4.0")
    assert resumen["vistas"] == 2


async def test_15_11_los_montos_salen_con_dos_decimales(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    r = await cliente.get(ANALITICA, params=RANGO)

    resumen = r.json()["resumen"]
    for campo in ("monto_cobrado", "monto_reembolsado", "tarifa_servicio"):
        assert resumen[campo].endswith(".00")
    assert resumen["ticket_promedio"] == "8000.00"


async def test_15_12_una_consulta_de_las_03_utc_cuenta_en_la_hora_21_del_dia_anterior(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    cuerpo = (await cliente.get(ANALITICA, params=RANGO)).json()

    horas = cuerpo["consultas_por_hora"]
    assert len(horas) == 24
    assert horas[21] == 1
    assert horas[3] == 0
    assert horas[8] == 1
    assert horas[9] == 1
    assert horas[10] == 1
    assert horas[12] == 1
    assert sum(horas) == 5
    por_dia = {d["dia"]: d for d in cuerpo["por_dia"]}
    assert por_dia["2001-01-10"]["consultas"] == 3
    assert por_dia["2001-01-11"]["consultas"] == 0


async def test_15_13_dias_de_la_semana_de_lunes_a_domingo(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    cuerpo = (await cliente.get(ANALITICA, params=RANGO)).json()

    # lunes 15, martes 16 y tres el miercoles 10 (con la de las 21:00)
    assert cuerpo["consultas_por_dia_semana"] == [1, 1, 3, 0, 0, 0, 0]


async def test_15_14_por_dia_incluye_los_ceros(cliente, sesion_api, autenticar_como):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    cuerpo = (await cliente.get(ANALITICA, params=RANGO)).json()

    por_dia = cuerpo["por_dia"]
    assert len(por_dia) == 31
    assert por_dia[0]["dia"] == "2001-01-01"
    assert por_dia[-1]["dia"] == "2001-01-31"
    dias = {d["dia"]: d for d in por_dia}
    vacio = dias["2001-01-05"]
    assert (vacio["consultas"], vacio["pedidos"]) == (0, 0)
    assert _dinero(vacio["monto_cobrado"]) == Decimal("0.00")
    diez = dias["2001-01-10"]
    assert (diez["consultas"], diez["pedidos"]) == (3, 2)
    # 5000 de la tarde del 10 y los 10000 de las 22:00 del 10 en Costa Rica
    assert _dinero(diez["monto_cobrado"]) == Decimal("15000.00")
    assert _dinero(dias["2001-01-12"]["monto_cobrado"]) == Decimal("5000.00")
    # El reembolso del 20 no suma como cobrado
    assert _dinero(dias["2001-01-20"]["monto_cobrado"]) == Decimal("0.00")


async def test_15_15_el_embudo_trae_todos_los_estados_con_ceros(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    cuerpo = (await cliente.get(ANALITICA, params=RANGO)).json()

    embudo = {p["estado"]: p["pedidos"] for p in cuerpo["embudo"]}
    assert set(embudo) == {e.value for e in EstadoPedido}
    assert embudo["completado"] == 1
    assert embudo["anticipo_pagado"] == 1
    assert embudo["cancelado"] == 1
    assert embudo["saldo_pagado"] == 1
    assert embudo["cotizado"] == 0
    assert embudo["en_disputa"] == 0
    assert sum(embudo.values()) == 4


async def test_15_16_por_tipo_con_pedidos_y_monto(cliente, sesion_api, autenticar_como):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    cuerpo = (await cliente.get(ANALITICA, params=RANGO)).json()

    por_tipo = {t["tipo"]: t for t in cuerpo["por_tipo"]}
    assert set(por_tipo) == {"encargo", "evento", "obra_disponible"}
    assert por_tipo["encargo"]["pedidos"] == 2
    assert _dinero(por_tipo["encargo"]["monto_cobrado"]) == Decimal("14000.00")
    assert por_tipo["evento"]["pedidos"] == 1
    assert _dinero(por_tipo["evento"]["monto_cobrado"]) == Decimal("10000.00")
    assert por_tipo["obra_disponible"]["pedidos"] == 1
    assert _dinero(por_tipo["obra_disponible"]["monto_cobrado"]) == Decimal("0.00")


async def test_15_17_un_artista_con_dos_categorias_cuenta_en_las_dos(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    cuerpo = (await cliente.get(ANALITICA, params=RANGO)).json()

    categorias = {c["categoria"]: c for c in cuerpo["por_categoria"]}
    assert set(categorias) == {"ilustracion", "musica", "fotografia"}
    for nombre in ("ilustracion", "musica"):
        assert categorias[nombre]["consultas"] == 3
        assert categorias[nombre]["pedidos"] == 2
        assert _dinero(categorias[nombre]["conversion"]) == Decimal("66.67")
    assert categorias["fotografia"]["consultas"] == 2
    assert categorias["fotografia"]["pedidos"] == 2
    assert _dinero(categorias["fotografia"]["conversion"]) == Decimal("100.00")
    # De mayor a menor por consultas
    orden = [c["categoria"] for c in cuerpo["por_categoria"]]
    assert orden == ["ilustracion", "musica", "fotografia"]


async def test_15_18_por_provincia_del_cliente(cliente, sesion_api, autenticar_como):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    cuerpo = (await cliente.get(ANALITICA, params=RANGO)).json()

    assert cuerpo["por_provincia"] == [
        {"provincia": "San José", "consultas": 2, "pedidos": 2},
        {"provincia": "Heredia", "consultas": 2, "pedidos": 1},
        {"provincia": None, "consultas": 1, "pedidos": 1},
    ]


async def test_15_19_artistas_destacados(cliente, sesion_api, autenticar_como):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    cuerpo = (await cliente.get(ANALITICA, params=RANGO)).json()

    destacados = cuerpo["artistas_destacados"]
    assert [d["handle"] for d in destacados] == [esc.a.handle, esc.b.handle]
    a, b = destacados
    assert (a["consultas"], a["pedidos"]) == (3, 2)
    assert _dinero(a["conversion"]) == Decimal("66.67")
    assert _dinero(a["monto_cobrado"]) == Decimal("14000.00")
    # Sus tres resenas, tambien la de febrero: (5 + 4 + 1) / 3
    assert _dinero(a["calificacion_promedio"]) == Decimal("3.3")
    assert (b["consultas"], b["pedidos"]) == (2, 2)
    assert _dinero(b["conversion"]) == Decimal("100.00")
    assert _dinero(b["monto_cobrado"]) == Decimal("10000.00")
    assert _dinero(b["calificacion_promedio"]) == Decimal("3.0")


async def test_15_19b_una_resena_retirada_no_entra_en_los_promedios(
    cliente, sesion_api, autenticar_como
):
    admin = await _perfil(sesion_api, RolPerfil.ADMIN)
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    c1 = await _perfil(sesion_api)
    c2 = await _perfil(sesion_api)
    k = await _consulta(
        sesion_api, c1, artista, _utc(10, 15, anio=2002), EstadoConsulta.CONVERTIDA
    )
    pedido = await _pedido(
        sesion_api,
        k,
        TipoPedido.ENCARGO,
        EstadoPedido.COMPLETADO,
        "10000.00",
        _utc(10, 16, anio=2002),
    )
    buena = Resena(
        pedido_id=pedido.id,
        autor_id=c1.id,
        destinatario_id=artista.id,
        calificacion=5,
        created_at=_utc(12, anio=2002),
    )
    mala = Resena(
        pedido_id=pedido.id,
        autor_id=c2.id,
        destinatario_id=artista.id,
        calificacion=1,
        created_at=_utc(13, anio=2002),
    )
    sesion_api.add_all([buena, mala])
    await sesion_api.flush()
    reporte = Reporte(objetivo_tipo="resena", objetivo_id=mala.id, motivo="acoso")
    sesion_api.add(reporte)
    await sesion_api.flush()
    autenticar_como(admin.id)
    rango = {"desde": "2002-01-01", "hasta": "2002-01-31"}

    antes = (await cliente.get(ANALITICA, params=rango)).json()
    assert _dinero(antes["resumen"]["calificacion_promedio"]) == Decimal("3.0")
    assert _dinero(antes["artistas_destacados"][0]["calificacion_promedio"]) == Decimal(
        "3.0"
    )

    r = await cliente.post(
        f"{API}/moderacion/reportes/{reporte.id}/resolver",
        json={"decision": "retirar"},
    )
    assert r.status_code == 200, r.text

    despues = (await cliente.get(ANALITICA, params=rango)).json()
    assert _dinero(despues["resumen"]["calificacion_promedio"]) == Decimal("5.0")
    destacado = despues["artistas_destacados"][0]
    assert destacado["handle"] == artista.handle
    assert _dinero(destacado["calificacion_promedio"]) == Decimal("5.0")


async def test_15_20_rango_sin_actividad_da_ceros_y_nulos(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    r = await cliente.get(
        ANALITICA, params={"desde": "2001-06-01", "hasta": "2001-06-03"}
    )

    cuerpo = r.json()
    resumen = cuerpo["resumen"]
    assert resumen["consultas"] == 0
    assert resumen["conversion"] is None
    assert resumen["ticket_promedio"] is None
    assert resumen["calificacion_promedio"] is None
    assert _dinero(resumen["monto_cobrado"]) == Decimal("0.00")
    assert len(cuerpo["por_dia"]) == 3
    assert cuerpo["por_categoria"] == []
    assert cuerpo["por_provincia"] == []
    assert cuerpo["artistas_destacados"] == []
    assert cuerpo["consultas_por_dia_semana"] == [0] * 7
    assert cuerpo["consultas_por_hora"] == [0] * 24


async def test_15_21_rango_invalido_da_422(cliente, sesion_api, autenticar_como):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    r = await cliente.get(
        ANALITICA, params={"desde": "2001-02-01", "hasta": "2001-01-01"}
    )
    assert r.status_code == 422

    r = await cliente.get(
        ANALITICA, params={"desde": "1999-01-01", "hasta": "2001-01-01"}
    )
    assert r.status_code == 422

    r = await cliente.get(
        PEDIDOS_CSV, params={"desde": "2001-02-01", "hasta": "2001-01-01"}
    )
    assert r.status_code == 422


async def test_15_22_sin_rango_usa_los_ultimos_90_dias(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    cuerpo = (await cliente.get(ANALITICA)).json()

    assert len(cuerpo["por_dia"]) == 90
    assert cuerpo["hasta"] == cuerpo["por_dia"][-1]["dia"]


async def test_15_23_la_analitica_y_el_csv_dan_403_a_quien_no_es_admin(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)

    for perfil in (esc.a, esc.c1):
        autenticar_como(perfil.id)
        assert (await cliente.get(ANALITICA, params=RANGO)).status_code == 403
        assert (await cliente.get(PEDIDOS_CSV, params=RANGO)).status_code == 403


# CSV de pedidos


async def test_15_30_csv_de_pedidos_con_encabezado_y_una_fila_por_pedido(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    r = await cliente.get(PEDIDOS_CSV, params=RANGO)

    assert r.status_code == 200
    assert r.headers["content-type"] == "text/csv; charset=utf-8"
    assert (
        r.headers["content-disposition"]
        == 'attachment; filename="pedidos_2001-01-01_2001-01-31.csv"'
    )
    filas = _filas(r)
    assert filas[0] == [
        "fecha",
        "pedido_id",
        "tipo",
        "estado",
        "artista",
        "categorias_artista",
        "cliente",
        "provincia_cliente",
        "monto_total",
        "tarifa_porcentaje",
        "monto_cobrado",
        "monto_reembolsado",
        "tarifa_servicio",
    ]
    cuerpo = filas[1:]
    # Del mas viejo al mas nuevo
    assert [f[1] for f in cuerpo] == [
        str(p.id) for p in (esc.p1, esc.p3, esc.p4, esc.p5)
    ]
    assert cuerpo[0] == [
        "2001-01-10 10:00",
        str(esc.p1.id),
        "encargo",
        "completado",
        esc.a.handle,
        "ilustracion;musica",
        esc.c1.handle,
        "San José",
        "10000.00",
        "10.00",
        "10000.00",
        "1000.00",
        "1000.00",
    ]
    # Sin asientos: ceros, y sin provincia: vacio
    assert cuerpo[2][7] == ""
    assert cuerpo[2][10:] == ["0.00", "0.00", "0.00"]
    # El dinero de cada pedido es todo el suyo, tambien el cobro de febrero
    assert cuerpo[1][10:] == ["17000.00", "0.00", "1700.00"]


async def test_15_31_csv_de_pedidos_no_trae_correos(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    r = await cliente.get(PEDIDOS_CSV, params=RANGO)

    assert b"@" not in r.content


async def test_15_32_un_handle_con_formula_sale_protegido(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    # El handle valido nunca empieza asi: se fuerza para probar la defensa
    esc.a.handle = "=SUMA(A1)"
    esc.c1.provincia = "@cmd"
    await sesion_api.flush()
    autenticar_como(esc.admin.id)

    filas = _filas(await cliente.get(PEDIDOS_CSV, params=RANGO))

    primera = filas[1]
    assert primera[4] == "'=SUMA(A1)"
    assert primera[7] == "'@cmd"


async def test_15_33_los_acentos_llegan_en_utf8_con_bom(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    r = await cliente.get(PEDIDOS_CSV, params=RANGO)

    assert r.content.startswith(BOM)
    assert "San José".encode() in r.content


async def test_15_34_csv_de_pedidos_de_un_rango_vacio_solo_trae_el_encabezado(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.admin.id)

    r = await cliente.get(
        PEDIDOS_CSV, params={"desde": "2001-06-01", "hasta": "2001-06-03"}
    )

    assert len(_filas(r)) == 1


# CSV de ingresos del artista


async def test_15_40_ingresos_dan_403_en_taller(cliente, sesion_api, autenticar_como):
    esc = await _escenario(sesion_api, plan_a=PlanArtista.TALLER)
    autenticar_como(esc.a.id)

    r = await cliente.get(INGRESOS_CSV, params=RANGO)

    assert r.status_code == 403
    assert r.json()["detail"] == "El reporte de ingresos es del plan Estudio"


async def test_15_41_ingresos_en_estudio_con_filas_y_total(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.a.id)

    r = await cliente.get(INGRESOS_CSV, params=RANGO)

    assert r.status_code == 200
    assert r.headers["content-type"] == "text/csv; charset=utf-8"
    assert (
        r.headers["content-disposition"]
        == 'attachment; filename="ingresos_2001-01-01_2001-01-31.csv"'
    )
    filas = _filas(r)
    assert filas[0] == [
        "fecha",
        "pedido_id",
        "tipo_pedido",
        "cliente",
        "movimiento",
        "monto_bruto",
        "tarifa_servicio",
        "neto",
    ]
    cuerpo = filas[1:]
    # Solo los asientos de A en enero: tres capturas y un reembolso, mas el total
    assert len(cuerpo) == 5
    assert cuerpo[0] == [
        "2001-01-10 11:00",
        str(esc.p1.id),
        "encargo",
        esc.c1.handle,
        "captura",
        "5000.00",
        "500.00",
        "4500.00",
    ]
    assert [f[4] for f in cuerpo[:4]] == ["captura", "captura", "captura", "reembolso"]
    assert cuerpo[2][1] == str(esc.p5.id)
    assert cuerpo[2][3] == esc.c2.handle
    # El reembolso resta: el neto va en negativo y sin tarifa
    assert cuerpo[3][5:] == ["1000.00", "0.00", "-1000.00"]
    # El bruto del total ya descuenta el reembolso: 14000 - 1000
    assert cuerpo[4] == ["TOTAL", "", "", "", "", "13000.00", "1400.00", "11600.00"]


async def test_15_42_ingresos_no_incluyen_asientos_de_otro_artista_ni_de_fuera_del_rango(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.a.id)

    filas = _filas(
        await cliente.get(
            INGRESOS_CSV, params={"desde": "2001-01-12", "hasta": "2001-01-20"}
        )
    )

    # Las capturas del 12 y del 17 y el reembolso del 20; nada de B ni de febrero
    assert [f[4] for f in filas[1:-1]] == ["captura", "captura", "reembolso"]
    assert filas[-1][5:] == ["8000.00", "900.00", "7100.00"]


async def test_15_43_ingresos_sin_asientos_solo_trae_el_total_en_cero(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.a.id)

    filas = _filas(
        await cliente.get(
            INGRESOS_CSV, params={"desde": "2001-06-01", "hasta": "2001-06-03"}
        )
    )

    assert len(filas) == 2
    assert filas[1] == ["TOTAL", "", "", "", "", "0.00", "0.00", "0.00"]


async def test_15_44_ingresos_con_rango_invalido_da_422(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.a.id)

    r = await cliente.get(
        INGRESOS_CSV, params={"desde": "2001-02-01", "hasta": "2001-01-01"}
    )

    assert r.status_code == 422


async def test_15_45_ingresos_dan_403_a_quien_no_es_artista(
    cliente, sesion_api, autenticar_como
):
    esc = await _escenario(sesion_api)
    autenticar_como(esc.c1.id)

    r = await cliente.get(INGRESOS_CSV, params=RANGO)

    assert r.status_code == 403
