"""Endpoints de moderacion: disputas abiertas, su evidencia y su resolucion, y
los eventos de la pasarela que necesitan revision, la cola de reportes y las
cuentas: buscar, ver su detalle, suspender y reactivar.

Todos exigen un perfil admin: un cliente, un artista o un tercero reciben 403.
Ninguna respuesta lleva la referencia de la pasarela ni una url de
autenticacion.
"""

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Response, status

from src.api.deps import Admin, AlmacenamientoDeMedios, Pasarela, Sesion
from src.api.paginacion import Pagina, Paginacion
from src.api.v1.busqueda import Termino
from src.core.config import settings
from src.domain.enums import EstadoReporte
from src.domain.politicas import PoliticasPedido
from src.schemas.cuentas import (
    CuentaDetalle,
    PerfilCuenta,
    ReactivacionCuenta,
    SuspensionCuenta,
)
from src.schemas.pagos import EventoPasarelaRespuesta
from src.schemas.pedidos import (
    DescargaRespuesta,
    MensajeModeracion,
    PedidoRespuesta,
    ResolucionDisputa,
)
from src.schemas.reportes import ReporteRespuesta, ResolucionReporte
from src.services import consultas, contratacion, cuentas, reportes, webhooks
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


@router.get("/pedidos/{pedido_id}/entregables/{entregable_id}/descarga")
async def descargar_entregable(
    pedido_id: uuid.UUID,
    entregable_id: uuid.UUID,
    _admin: Admin,
    session: Sesion,
    almacenamiento: AlmacenamientoDeMedios,
    response: Response,
) -> DescargaRespuesta:
    """El archivo final de un pedido en disputa: la misma URL firmada y corta que
    reciben las partes."""
    descarga = await contratacion.descargar_entregable_para_moderacion(
        session,
        almacenamiento,
        pedido_id,
        entregable_id,
        segundos=settings.DESCARGA_FIRMADA_SEGUNDOS,
    )
    # Ningun intermediario guarda la URL firmada
    response.headers["Cache-Control"] = "no-store"
    return DescargaRespuesta.desde(descarga)


@router.get("/pagos/eventos")
async def eventos_con_error(
    _admin: Admin, session: Sesion, paginacion: Paginacion
) -> Pagina[EventoPasarelaRespuesta]:
    """Discrepancias de conciliacion y eventos que no se pudieron procesar, del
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
    almacenamiento: AlmacenamientoDeMedios,
    estado: EstadoReporte = EstadoReporte.PENDIENTE,
) -> Pagina[ReporteRespuesta]:
    """Los reportes de personas y de la IA, del mas viejo al mas nuevo, con lo
    reportado, quien lo reporto y el original si lo hay."""
    filas, siguiente = await reportes.cola(session, estado, paginacion)
    return Pagina(
        items=[ReporteRespuesta.desde_detalle(d, almacenamiento) for d in filas],
        siguiente_cursor=siguiente,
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


@router.get("/cuentas")
async def buscar_cuentas(
    termino: Termino,
    _admin: Admin,
    session: Sesion,
    paginacion: Paginacion,
) -> Pagina[PerfilCuenta]:
    """Cuentas por handle o nombre, de la mas nueva a la mas vieja. Por correo no
    se busca: vive en Supabase Auth."""
    perfiles, siguiente = await cuentas.buscar(session, termino, paginacion)
    return Pagina(
        items=[PerfilCuenta.desde(p) for p in perfiles], siguiente_cursor=siguiente
    )


@router.get("/cuentas/{perfil_id}")
async def detalle_de_cuenta(
    perfil_id: uuid.UUID, _admin: Admin, session: Sesion
) -> CuentaDetalle:
    return CuentaDetalle.desde(await cuentas.detalle(session, perfil_id))


@router.post("/cuentas/{perfil_id}/suspension")
async def suspender_cuenta(
    perfil_id: uuid.UUID,
    datos: SuspensionCuenta,
    admin: Admin,
    session: Sesion,
) -> PerfilCuenta:
    """Su contenido se oculta, no se borra. Una cuenta admin o la propia dan 422."""
    try:
        perfil = await cuentas.suspender(
            session, admin, perfil_id, datos.motivo, datetime.now(UTC)
        )
    except cuentas.CuentaNoSuspendible as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
        ) from exc
    await session.commit()
    return PerfilCuenta.desde(perfil)


@router.delete("/cuentas/{perfil_id}/suspension")
async def reactivar_cuenta(
    perfil_id: uuid.UUID,
    admin: Admin,
    session: Sesion,
    datos: ReactivacionCuenta | None = None,
) -> PerfilCuenta:
    motivo = datos.motivo if datos is not None else None
    perfil = await cuentas.reactivar(session, admin, perfil_id, motivo)
    await session.commit()
    return PerfilCuenta.desde(perfil)
