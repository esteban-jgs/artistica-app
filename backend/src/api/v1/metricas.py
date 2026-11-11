"""Registro de vistas y panel de metricas del artista.

Las vistas las manda la app en lote y en segundo plano, sin esperar respuesta.
El panel mide respuesta real: consultas y conversion, no viralidad.
"""

from datetime import UTC, date, datetime

from fastapi import APIRouter, HTTPException, Response, status

from src.api.deps import Artista, Sesion, Usuario
from src.api.v1.analitica import respuesta_csv
from src.core.config import settings
from src.domain.enums import PlanArtista
from src.schemas.metricas import NuevasVistas, PanelRespuesta
from src.services import metricas as servicio

router = APIRouter(prefix="/metricas", tags=["metricas"])


@router.post("/vistas", status_code=status.HTTP_204_NO_CONTENT)
async def registrar_vistas(
    datos: NuevasVistas, usuario: Usuario, session: Sesion
) -> Response:
    await servicio.registrar_vistas(
        session, usuario.id, datos.publicaciones, datetime.now(UTC)
    )
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/panel")
async def panel(
    artista: Artista,
    session: Sesion,
    desde: date | None = None,
    hasta: date | None = None,
) -> PanelRespuesta:
    """Las fechas son de Costa Rica. Un rango invalido da 422."""
    try:
        resultado = await servicio.panel(
            session,
            artista,
            desde,
            hasta,
            datetime.now(UTC),
            settings.METRICAS_DIAS_TALLER,
        )
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(e)
        ) from e
    return PanelRespuesta.de_panel(resultado)


@router.get("/ingresos.csv")
async def ingresos_csv(
    artista: Artista,
    session: Sesion,
    desde: date | None = None,
    hasta: date | None = None,
) -> Response:
    """Reporte de ingresos del artista, solo del plan Estudio.

    Una fila por asiento del ledger y una de totales. Las fechas son de Costa
    Rica; un rango invalido da 422.
    """
    if artista.plan != PlanArtista.ESTUDIO:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="El reporte de ingresos es del plan Estudio",
        )
    try:
        desde, hasta, contenido = await servicio.ingresos_csv(
            session,
            artista,
            desde,
            hasta,
            datetime.now(UTC),
            settings.METRICAS_DIAS_TALLER,
        )
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(e)
        ) from e
    return respuesta_csv(contenido, f"ingresos_{desde}_{hasta}.csv")
