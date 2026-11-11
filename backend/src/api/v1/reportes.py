"""Reportar contenido. Cualquier persona con perfil puede; decide moderacion."""

from fastapi import APIRouter, HTTPException, Response, status

from src.api.deps import Sesion, Usuario
from src.schemas.reportes import NuevoReporte, ReporteRespuesta
from src.services import reportes as servicio

router = APIRouter(prefix="/reportes", tags=["reportes"])


@router.post("", status_code=status.HTTP_201_CREATED)
async def reportar(
    datos: NuevoReporte,
    respuesta: Response,
    usuario: Usuario,
    session: Sesion,
) -> ReporteRespuesta:
    """201 si se creo; 200 con el mismo reporte si ya tenia uno pendiente."""
    try:
        reporte, creado = await servicio.reportar(
            session,
            usuario,
            datos.objetivo_tipo,
            datos.objetivo_id,
            datos.motivo,
            datos.detalle,
            original_perfil_id=datos.original_perfil_id,
            original_obra_id=datos.original_obra_id,
        )
    except servicio.OriginalNoPermitido as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
        ) from exc
    await session.commit()
    if not creado:
        respuesta.status_code = status.HTTP_200_OK
    return ReporteRespuesta.desde(reporte)
