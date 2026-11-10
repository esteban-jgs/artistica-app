"""Registro de vistas y panel de metricas del artista.

Las vistas las manda la app en lote y en segundo plano, sin esperar respuesta.
El panel mide respuesta real: consultas y conversion, no viralidad.
"""

from datetime import UTC, date, datetime

from fastapi import APIRouter, HTTPException, Response, status

from src.api.deps import Artista, Sesion, Usuario
from src.core.config import settings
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
