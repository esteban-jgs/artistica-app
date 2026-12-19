"""Endpoints de resenas.

Resenar y ver las de un pedido piden token y son solo de las dos partes. Las
resenas recibidas por un perfil y su resumen son publicas.
"""

import uuid

from fastapi import APIRouter, status

from src.api.deps import Sesion, Usuario
from src.api.paginacion import Pagina, Paginacion
from src.schemas.resenas import NuevaResena, ResenaRespuesta, ResumenResenasRespuesta
from src.services import resenas as servicio

router = APIRouter(tags=["resenas"])


@router.post("/pedidos/{pedido_id}/resenas", status_code=status.HTTP_201_CREATED)
async def resenar(
    pedido_id: uuid.UUID, datos: NuevaResena, usuario: Usuario, session: Sesion
) -> ResenaRespuesta:
    detalle = await servicio.resenar(
        session, usuario, pedido_id, datos.calificacion, datos.texto
    )
    await session.commit()
    return ResenaRespuesta.desde(detalle)


@router.get("/pedidos/{pedido_id}/resenas")
async def resenas_del_pedido(
    pedido_id: uuid.UUID, usuario: Usuario, session: Sesion
) -> list[ResenaRespuesta]:
    detalles = await servicio.del_pedido(session, usuario, pedido_id)
    return [ResenaRespuesta.desde(d) for d in detalles]


@router.get("/perfiles/{handle}/resenas")
async def resenas_recibidas(
    handle: str, session: Sesion, paginacion: Paginacion
) -> Pagina[ResenaRespuesta]:
    """De la mas nueva a la mas vieja."""
    detalles, siguiente = await servicio.recibidas(session, handle, paginacion)
    return Pagina(
        items=[ResenaRespuesta.desde(d) for d in detalles], siguiente_cursor=siguiente
    )


@router.get("/perfiles/{handle}/resenas/resumen")
async def resumen_de_resenas(handle: str, session: Sesion) -> ResumenResenasRespuesta:
    return ResumenResenasRespuesta.desde(await servicio.resumen(session, handle))
