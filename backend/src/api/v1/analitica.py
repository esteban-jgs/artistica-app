"""Analitica de toda la plataforma y reporte CSV de pedidos, para moderacion."""

from datetime import UTC, date, datetime

from fastapi import APIRouter, HTTPException, Response, status

from src.api.deps import Admin, Sesion
from src.domain.analitica import rango_plataforma
from src.domain.metricas import dia_local
from src.schemas.analitica import AnaliticaRespuesta
from src.services import analitica as servicio

router = APIRouter(prefix="/admin/analitica", tags=["analitica"])


def respuesta_csv(contenido: str, nombre: str) -> Response:
    """El CSV como descarga. El contenido ya lleva el BOM para Excel."""
    return Response(
        content=contenido.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{nombre}"'},
    )


def _rango(desde: date | None, hasta: date | None) -> tuple[date, date]:
    try:
        return rango_plataforma(desde, hasta, dia_local(datetime.now(UTC)))
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(e)
        ) from e


@router.get("")
async def analitica(
    _admin: Admin,
    session: Sesion,
    desde: date | None = None,
    hasta: date | None = None,
) -> AnaliticaRespuesta:
    """Las fechas son de Costa Rica. Un rango invalido da 422."""
    desde, hasta = _rango(desde, hasta)
    resultado = await servicio.analitica(session, desde, hasta)
    return AnaliticaRespuesta.de_analitica(resultado)


@router.get("/pedidos.csv")
async def pedidos_csv(
    _admin: Admin,
    session: Sesion,
    desde: date | None = None,
    hasta: date | None = None,
) -> Response:
    """Una fila por pedido creado en el rango. Van handles, no correos."""
    desde, hasta = _rango(desde, hasta)
    contenido = await servicio.pedidos_csv(session, desde, hasta)
    return respuesta_csv(contenido, f"pedidos_{desde}_{hasta}.csv")
