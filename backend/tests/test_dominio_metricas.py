"""Reglas puras de las metricas. No tocan la base."""

from datetime import UTC, date, datetime
from decimal import Decimal

import pytest

from src.domain import metricas
from src.domain.enums import PlanArtista
from src.domain.metricas import conversion, dia_local, rango_efectivo

HOY = date(2026, 11, 10)
DIAS = 30


def test_10_01_dia_local_en_el_cambio_de_dia():
    # Costa Rica es UTC-6: a las 06:00 UTC ya es el dia siguiente
    assert dia_local(datetime(2026, 11, 10, 5, 59, tzinfo=UTC)) == date(2026, 11, 9)
    assert dia_local(datetime(2026, 11, 10, 6, 0, tzinfo=UTC)) == date(2026, 11, 10)


def test_10_02_dia_local_con_el_respaldo_sin_base_de_zonas(monkeypatch):
    # Sin tzdata se usa el desplazamiento fijo de Costa Rica
    def sin_zona(_nombre):
        raise metricas.ZoneInfoNotFoundError

    monkeypatch.setattr(metricas, "ZoneInfo", sin_zona)
    assert dia_local(datetime(2026, 11, 10, 5, 59, tzinfo=UTC)) == date(2026, 11, 9)
    assert dia_local(datetime(2026, 11, 10, 6, 0, tzinfo=UTC)) == date(2026, 11, 10)


def test_10_03_rango_por_defecto_son_los_dias_de_taller():
    assert rango_efectivo(PlanArtista.TALLER, None, None, HOY, DIAS) == (
        date(2026, 10, 12),
        HOY,
        False,
    )


def test_10_04_taller_se_recorta_a_su_ventana():
    desde, hasta, limitado = rango_efectivo(
        PlanArtista.TALLER, date(2026, 1, 1), None, HOY, DIAS
    )
    assert (desde, hasta, limitado) == (date(2026, 10, 12), HOY, True)


def test_10_05_taller_en_el_limite_exacto_no_se_recorta():
    primero = date(2026, 10, 12)
    assert rango_efectivo(PlanArtista.TALLER, primero, None, HOY, DIAS) == (
        primero,
        HOY,
        False,
    )


def test_10_06_estudio_no_se_recorta():
    assert rango_efectivo(PlanArtista.ESTUDIO, date(2026, 1, 1), None, HOY, DIAS) == (
        date(2026, 1, 1),
        HOY,
        False,
    )


def test_10_07_desde_posterior_a_hasta():
    with pytest.raises(ValueError, match="posterior"):
        rango_efectivo(
            PlanArtista.ESTUDIO, date(2026, 11, 5), date(2026, 11, 4), HOY, DIAS
        )


def test_10_08_rango_de_mas_de_366_dias():
    with pytest.raises(ValueError, match="366"):
        rango_efectivo(PlanArtista.ESTUDIO, date(2025, 11, 9), HOY, HOY, DIAS)
    # 366 dias justos si se aceptan
    desde, _, _ = rango_efectivo(
        PlanArtista.ESTUDIO, date(2025, 11, 10), HOY, HOY, DIAS
    )
    assert desde == date(2025, 11, 10)


def test_10_09_taller_con_un_rango_entero_fuera_de_su_ventana():
    with pytest.raises(ValueError, match="Taller"):
        rango_efectivo(
            PlanArtista.TALLER, date(2026, 1, 1), date(2026, 1, 31), HOY, DIAS
        )


def test_10_10_conversion():
    assert conversion(0, 0) is None
    assert conversion(4, 3) == Decimal("75.00")
    assert conversion(3, 1) == Decimal("33.33")
    assert conversion(3, 2) == Decimal("66.67")
