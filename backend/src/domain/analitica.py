"""Reglas puras de la analitica de la plataforma y de los reportes CSV."""

from datetime import date, timedelta

from src.domain.metricas import DIAS_MAXIMOS_RANGO

DIAS_POR_DEFECTO = 90
# Un texto que empieza asi se interpreta como formula en Excel y en Sheets
_INICIOS_DE_FORMULA = ("=", "+", "-", "@", "\t", "\r")


def rango_plataforma(
    desde: date | None, hasta: date | None, hoy: date
) -> tuple[date, date]:
    """El rango de la analitica: por defecto, los ultimos 90 dias hasta hoy.

    Levanta ValueError si desde es posterior a hasta o si pasa de 366 dias.
    """
    hasta = hasta or hoy
    desde = desde or hasta - timedelta(days=DIAS_POR_DEFECTO - 1)
    if desde > hasta:
        raise ValueError("El rango es invalido: desde es posterior a hasta")
    if (hasta - desde).days + 1 > DIAS_MAXIMOS_RANGO:
        raise ValueError(f"El rango no puede pasar de {DIAS_MAXIMOS_RANGO} dias")
    return desde, hasta


def celda_segura(valor: str) -> str:
    """Evita la inyeccion de formulas: antepone ' si el texto parece una formula."""
    if valor.startswith(_INICIOS_DE_FORMULA):
        return "'" + valor
    return valor
