"""Reglas puras de la analitica de la plataforma. No tocan la base."""

from datetime import date, timedelta

import pytest

from src.domain.analitica import celda_segura, rango_plataforma

HOY = date(2026, 11, 10)


def test_15_01_rango_por_defecto_son_los_ultimos_90_dias():
    desde, hasta = rango_plataforma(None, None, HOY)

    assert hasta == HOY
    assert desde == HOY - timedelta(days=89)
    assert (hasta - desde).days + 1 == 90


def test_15_02_rango_con_un_extremo_dado():
    fin = date(2026, 6, 30)

    # Sin desde: 90 dias terminando en hasta
    assert rango_plataforma(None, fin, HOY) == (fin - timedelta(days=89), fin)
    # Sin hasta: hasta hoy
    assert rango_plataforma(date(2026, 11, 1), None, HOY) == (date(2026, 11, 1), HOY)


def test_15_03_rango_de_un_solo_dia():
    assert rango_plataforma(HOY, HOY, HOY) == (HOY, HOY)


def test_15_04_desde_posterior_a_hasta():
    with pytest.raises(ValueError, match="desde es posterior a hasta"):
        rango_plataforma(date(2026, 11, 5), date(2026, 11, 4), HOY)


def test_15_05_rango_de_mas_de_366_dias():
    hasta = date(2026, 11, 10)

    # 366 dias justos se aceptan
    assert rango_plataforma(hasta - timedelta(days=365), hasta, HOY)
    with pytest.raises(ValueError, match="366"):
        rango_plataforma(hasta - timedelta(days=366), hasta, HOY)


@pytest.mark.parametrize(
    ("texto", "esperado"),
    [
        ("=SUMA(A1)", "'=SUMA(A1)"),
        ("+1", "'+1"),
        ("-1", "'-1"),
        ("@x", "'@x"),
        ("\tpestana", "'\tpestana"),
        ("\rretorno", "'\rretorno"),
    ],
)
def test_15_06_celda_segura_protege_las_formulas(texto, esperado):
    assert celda_segura(texto) == esperado


@pytest.mark.parametrize("texto", ["Ana Mora", "retrato a lapiz", "a=b", "", "1+1"])
def test_15_07_celda_segura_deja_pasar_el_texto_normal(texto):
    assert celda_segura(texto) == texto
