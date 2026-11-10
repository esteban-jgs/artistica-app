"""Endpoints de moderacion: disputas abiertas, su evidencia y su resolucion, y
los eventos de la pasarela que necesitan revision, y la cola de reportes.

Todos exigen un perfil admin: un cliente, un artista o un tercero reciben 403.
Ninguna respuesta lleva la referencia de la pasarela ni una url de
autenticacion.
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, status

from src.api.deps import Admin, AlmacenamientoDeMedios, Pasarela, Sesion
from src.api.paginacion import Pagina, Paginacion
from src.core.config import settings
from src.domain.enums import EstadoReporte
from src.domain.politicas import PoliticasPedido
from src.schemas.pagos import EventoPasarelaRespuesta
from src.schemas.pedidos import MensajeModeracion, PedidoRespuesta, ResolucionDisputa
from src.schemas.reportes import ReporteRespuesta, ResolucionReporte
from src.services import consultas, contratacion, reportes, webhooks
from src.services import pedidos as servicio

router = APIRouter(prefix="/moderacion", tags=["moderacion"])


@router.get("/disputas")
async def disputas_abiertas(
    _admin: Admin,
    session: Sesion,
    paginacion: Paginacion,
    almacenamiento: AlmacenamientoDeMedios,
) -> Pagina[PedidoRespuesta]:
    """De la disputa mas vieja a la mas nueva."""
    detalles, siguiente = await servicio.disputas_abiertas(session, paginacion)
    return Pagina(
        items=[PedidoRespuesta.desde(d, almacenamiento) for d in detalles],
        siguiente_cursor=siguiente,
    )


@router.get("/pedidos/{pedido_id}")
async def detalle(
    pedido_id: uuid.UUID,
    _admin: Admin,
    session: Sesion,
    almacenamiento: AlmacenamientoDeMedios,
) -> PedidoRespuesta:
    return PedidoRespuesta.desde(
        await servicio.detalle_para_moderacion(session, pedido_id), almacenamiento
    )


@router.get("/pedidos/{pedido_id}/mensajes")
async def mensajes(
    pedido_id: uuid.UUID,
    _admin: Admin,
    session: Sesion,
    paginacion: Paginacion,
) -> Pagina[MensajeModeracion]:
    """El chat de la consulta del pedido, del mas viejo al mas nuevo."""
    detalles, siguiente = await consultas.mensajes_para_moderacion(
        session, pedido_id, paginacion
    )
    return Pagina(
        items=[MensajeModeracion.desde(d) for d in detalles],
        siguiente_cursor=siguiente,
    )


@router.post("/pedidos/{pedido_id}/disputa/resolver")
async def resolver_disputa(
    pedido_id: uuid.UUID,
    datos: ResolucionDisputa,
    admin: Admin,
    session: Sesion,
    pasarela: Pasarela,
    almacenamiento: AlmacenamientoDeMedios,
) -> PedidoRespuesta:
    detalle_ = await contratacion.resolver_disputa(
        session,
        pasarela,
        admin,
        pedido_id,
        destino=datos.destino,
        resolucion=datos.resolucion,
        reembolsos=datos.reembolsos_por_cobro(),
        ahora=datetime.now(UTC),
        politicas=PoliticasPedido.desde_config(settings),
    )
    await session.commit()
    return PedidoRespuesta.desde(detalle_, almacenamiento)


@router.get("/pagos/eventos")
async def eventos_con_error(
    _admin: Admin, session: Sesion, paginacion: Paginacion
) -> Pagina[EventoPasarelaRespuesta]:
    """Discrepancias, eventos sin cobro y los que no se pudieron procesar, del
    mas nuevo al mas viejo."""
    eventos, siguiente = await webhooks.con_error(session, paginacion)
    return Pagina(
        items=[EventoPasarelaRespuesta.desde(e) for e in eventos],
        siguiente_cursor=siguiente,
    )


@router.get("/reportes")
async def cola_de_reportes(
    _admin: Admin,
    session: Sesion,
    paginacion: Paginacion,
    estado: EstadoReporte = EstadoReporte.PENDIENTE,
) -> Pagina[ReporteRespuesta]:
    """Los reportes de personas y de la IA, del mas viejo al mas nuevo."""
    filas, siguiente = await reportes.cola(session, estado, paginacion)
    return Pagina(
        items=[ReporteRespuesta.desde(r) for r in filas], siguiente_cursor=siguiente
    )


@router.post("/reportes/{reporte_id}/resolver")
async def resolver_reporte(
    reporte_id: uuid.UUID,
    datos: ResolucionReporte,
    admin: Admin,
    session: Sesion,
) -> ReporteRespuesta:
    """Descartar deja el contenido como esta; retirar fija `deleted_at`."""
    try:
        reporte = await reportes.resolver(
            session, admin, reporte_id, datos.decision, datos.nota
        )
    except reportes.TipoNoRetirable as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
        ) from exc
    await session.commit()
    return ReporteRespuesta.desde(reporte)
