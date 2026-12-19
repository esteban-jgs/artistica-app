"""Reglas puras de las metricas: la zona horaria, el rango del panel y la conversion.

Todo se guarda en UTC. El dia de una vista o de una consulta es el de Costa Rica.
"""

from datetime import UTC, date, datetime, timedelta, timezone, tzinfo
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from src.domain.enums import PlanArtista

ZONA = "America/Costa_Rica"
# Costa Rica es UTC-6 todo el ano, sin horario de verano. Respaldo para los
# sistemas sin base de zonas (Windows sin tzdata, imagenes minimas)
DESPLAZAMIENTO_COSTA_RICA = timedelta(hours=-6)
DIAS_MAXIMOS_RANGO = 366


def _zona() -> tzinfo:
    try:
        return ZoneInfo(ZONA)
    except ZoneInfoNotFoundError:
        return timezone(DESPLAZAMIENTO_COSTA_RICA)


def dia_local(instante_utc: datetime) -> date:
    """La fecha en Costa Rica de un instante en UTC."""
    if instante_utc.tzinfo is None:
        instante_utc = instante_utc.replace(tzinfo=UTC)
    return instante_utc.astimezone(_zona()).date()


def rango_efectivo(
    plan: PlanArtista,
    desde: date | None,
    hasta: date | None,
    hoy: date,
    dias_taller: int,
) -> tuple[date, date, bool]:
    """El rango que se consulta y si el plan lo recorto.

    Sin `hasta` es hoy; sin `desde`, `dias_taller` dias terminando en `hasta`.
    Taller no ve antes de su ventana: se recorta y se avisa con el tercer valor.
    """
    hasta = hasta or hoy
    desde = desde or hasta - timedelta(days=dias_taller - 1)
    if desde > hasta:
        raise ValueError("El rango es invalido: desde es posterior a hasta")
    if (hasta - desde).days + 1 > DIAS_MAXIMOS_RANGO:
        raise ValueError(f"El rango no puede pasar de {DIAS_MAXIMOS_RANGO} dias")
    if plan == PlanArtista.TALLER:
        primero_visible = hoy - timedelta(days=dias_taller - 1)
        if desde < primero_visible:
            if primero_visible > hasta:
                raise ValueError(
                    f"El plan Taller solo muestra los ultimos {dias_taller} dias"
                )
            return primero_visible, hasta, True
    return desde, hasta, False


def conversion(consultas: int, convertidas: int) -> Decimal | None:
    """Porcentaje de consultas que terminaron en pedido, o None sin consultas."""
    if consultas == 0:
        return None
    porcentaje = Decimal(convertidas) * 100 / Decimal(consultas)
    return porcentaje.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
