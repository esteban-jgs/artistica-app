"""Reportes de contenido y la cola de moderacion.

No cierra la transaccion: hace flush, y la abre y la cierra quien llama.
Retirar contenido es fijar `deleted_at`: jamas se borran filas. Resolver un
reporte no toca otra cosa que el contenido, los reportes y la accion.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.config import settings
from src.core.exceptions import ReglaDeNegocioViolada, ResourceNotFound
from src.domain import moderacion as dominio
from src.models import (
    AccionModeracion,
    Comentario,
    EstadoReporte,
    MediaAsset,
    Obra,
    Profile,
    Publicacion,
    Reporte,
    Servicio,
)
from src.services.paginacion import ParametrosPagina, traer_pagina

# Los tipos con `deleted_at`. El perfil no esta: no se retira en el MVP.
_RETIRABLES = {
    "publicacion": Publicacion,
    "comentario": Comentario,
    "obra": Obra,
    "servicio": Servicio,
    "medio": MediaAsset,
}


# Indice unico parcial: una persona, un pendiente por objetivo (DT38)
INDICE_PENDIENTE = "uq_reportes_pendiente_por_persona"


class TipoNoRetirable(ValueError):
    """El tipo de objetivo no se puede retirar. La capa de API lo traduce a 422."""


async def _existe(
    session: AsyncSession, objetivo_tipo: str, objetivo_id: uuid.UUID
) -> bool:
    if objetivo_tipo == "perfil":
        stmt = select(Profile.id).where(Profile.id == objetivo_id)
    else:
        modelo = _RETIRABLES[objetivo_tipo]
        stmt = select(modelo.id).where(
            modelo.id == objetivo_id, modelo.deleted_at.is_(None)
        )
        if modelo is MediaAsset:
            # Un archivo del bucket privado no se reporta ni se revela
            stmt = stmt.where(MediaAsset.bucket == settings.BUCKET_MEDIOS)
    return (await session.execute(stmt.limit(1))).first() is not None


async def _pendiente(
    session: AsyncSession,
    reportante: Profile,
    objetivo_tipo: str,
    objetivo_id: uuid.UUID,
) -> Reporte | None:
    return (
        await session.execute(
            select(Reporte)
            .where(
                Reporte.reportante_id == reportante.id,
                Reporte.objetivo_tipo == objetivo_tipo,
                Reporte.objetivo_id == objetivo_id,
                Reporte.estado == EstadoReporte.PENDIENTE,
            )
            .order_by(Reporte.created_at, Reporte.id)
            .limit(1)
        )
    ).scalar_one_or_none()


async def reportar(
    session: AsyncSession,
    reportante: Profile,
    objetivo_tipo: str,
    objetivo_id: uuid.UUID,
    motivo: str,
    detalle: str | None,
) -> tuple[Reporte, bool]:
    """El reporte y si se creo ahora. Si la persona ya tiene uno pendiente sobre
    el mismo objetivo, devuelve ese."""
    if not await _existe(session, objetivo_tipo, objetivo_id):
        raise ResourceNotFound("El contenido no existe")

    previo = await _pendiente(session, reportante, objetivo_tipo, objetivo_id)
    if previo is not None:
        return previo, False

    reporte = Reporte(
        reportante_id=reportante.id,
        objetivo_tipo=objetivo_tipo,
        objetivo_id=objetivo_id,
        motivo=dominio.motivo_completo(motivo, detalle),
    )
    # El savepoint aisla el choque con otra peticion simultanea sin romper la
    # transaccion de quien llama
    try:
        async with session.begin_nested():
            session.add(reporte)
            await session.flush()
    except IntegrityError as exc:
        diag = getattr(exc.orig, "diag", None)
        if getattr(diag, "constraint_name", None) != INDICE_PENDIENTE:
            raise
        existente = await _pendiente(session, reportante, objetivo_tipo, objetivo_id)
        if existente is None:
            raise
        return existente, False
    # created_at lo pone la base: se lee de vuelta
    await session.refresh(reporte)
    return reporte, True


async def cola(
    session: AsyncSession, estado: EstadoReporte, parametros: ParametrosPagina
) -> tuple[list[Reporte], str | None]:
    """Los reportes de personas y de la IA en un solo listado, del mas viejo al
    mas nuevo."""
    stmt = select(Reporte).where(Reporte.estado == estado)
    return await traer_pagina(session, stmt, Reporte, parametros, ascendente=True)


async def resolver(
    session: AsyncSession,
    moderador: Profile,
    reporte_id: uuid.UUID,
    decision: str,
    nota: str | None,
) -> Reporte:
    """Descarta el reporte, o retira el contenido y da por revisados todos los
    pendientes del mismo objetivo. Deja una accion de moderacion."""
    reporte = (
        await session.execute(
            select(Reporte)
            .where(Reporte.id == reporte_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if reporte is None:
        raise ResourceNotFound("Reporte no encontrado")
    if reporte.estado != EstadoReporte.PENDIENTE:
        raise ReglaDeNegocioViolada("El reporte ya fue resuelto")

    if decision == "retirar":
        if not dominio.es_retirable(reporte.objetivo_tipo):
            raise TipoNoRetirable(
                f"Un objetivo de tipo {reporte.objetivo_tipo} no se retira"
            )
        modelo = _RETIRABLES[reporte.objetivo_tipo]
        await session.execute(
            update(modelo)
            .where(modelo.id == reporte.objetivo_id, modelo.deleted_at.is_(None))
            .values(deleted_at=datetime.now(UTC))
            .execution_options(synchronize_session="fetch")
        )
        await session.execute(
            update(Reporte)
            .where(
                Reporte.objetivo_tipo == reporte.objetivo_tipo,
                Reporte.objetivo_id == reporte.objetivo_id,
                Reporte.estado == EstadoReporte.PENDIENTE,
            )
            .values(estado=EstadoReporte.REVISADO)
            .execution_options(synchronize_session="fetch")
        )
    else:
        reporte.estado = EstadoReporte.DESCARTADO

    session.add(
        AccionModeracion(
            moderador_id=moderador.id,
            objetivo_tipo=reporte.objetivo_tipo,
            objetivo_id=reporte.objetivo_id,
            accion=decision,
            nota=nota,
        )
    )
    await session.flush()
    return reporte
