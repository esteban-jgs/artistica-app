"""Resenas entre las dos partes de un pedido terminado.

No cierra la transaccion: hace flush, y la abre y la cierra quien llama. Una
resena es un hecho aparte: jamas cambia el estado de un pedido.
"""

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.exceptions import (
    ActorNoAutorizado,
    ReglaDeNegocioViolada,
    ResourceNotFound,
)
from src.domain import resenas as dominio
from src.models import Pedido, Profile, Resena, TipoPedido
from src.services.paginacion import ParametrosPagina, traer_pagina

UNICO_POR_AUTOR = "uq_resenas_pedido_id_autor_id"
MOTIVO_NO_PARTICIPA = "Solo las partes del pedido ven y escriben resenas"
MOTIVO_NO_TERMINADO = "El pedido todavia no se puede resenar"
MOTIVO_YA_RESENO = "Ya resenaste este pedido"


@dataclass(frozen=True)
class ResenaDetalle:
    resena: Resena
    autor: Profile
    tipo_pedido: TipoPedido


@dataclass(frozen=True)
class ResumenResenas:
    total: int
    # Un decimal. Nulo sin resenas
    promedio: Decimal | None


async def _pedido(session: AsyncSession, pedido_id: uuid.UUID) -> Pedido:
    pedido = await session.get(Pedido, pedido_id)
    if pedido is None:
        raise ResourceNotFound("Pedido no encontrado")
    return pedido


def _exigir_parte(pedido: Pedido, usuario: Profile) -> None:
    if usuario.id not in (pedido.cliente_id, pedido.artista_id):
        raise ActorNoAutorizado(MOTIVO_NO_PARTICIPA)


async def _detallar(
    session: AsyncSession, resenas: Sequence[Resena]
) -> list[ResenaDetalle]:
    """Autores y tipo de pedido de una pagina entera: dos consultas."""
    if not resenas:
        return []
    autores = await session.execute(
        select(Profile).where(Profile.id.in_({r.autor_id for r in resenas}))
    )
    por_autor = {p.id: p for p in autores.scalars()}
    tipos = await session.execute(
        select(Pedido.id, Pedido.tipo).where(
            Pedido.id.in_({r.pedido_id for r in resenas})
        )
    )
    por_pedido = dict(tipos.all())
    return [
        ResenaDetalle(
            resena=r, autor=por_autor[r.autor_id], tipo_pedido=por_pedido[r.pedido_id]
        )
        for r in resenas
    ]


async def _ya_reseno(
    session: AsyncSession, pedido_id: uuid.UUID, autor_id: uuid.UUID
) -> bool:
    stmt = select(Resena.id).where(
        Resena.pedido_id == pedido_id, Resena.autor_id == autor_id
    )
    return (await session.execute(stmt.limit(1))).first() is not None


async def resenar(
    session: AsyncSession,
    usuario: Profile,
    pedido_id: uuid.UUID,
    calificacion: int,
    texto: str | None,
) -> ResenaDetalle:
    pedido = await _pedido(session, pedido_id)
    _exigir_parte(pedido, usuario)
    if pedido.estado not in dominio.ESTADOS_RESENABLES:
        raise ReglaDeNegocioViolada(MOTIVO_NO_TERMINADO)
    if await _ya_reseno(session, pedido.id, usuario.id):
        raise ReglaDeNegocioViolada(MOTIVO_YA_RESENO)

    resena = Resena(
        pedido_id=pedido.id,
        autor_id=usuario.id,
        destinatario_id=dominio.destinatario(
            pedido.cliente_id, pedido.artista_id, usuario.id
        ),
        calificacion=calificacion,
        texto=texto,
    )
    # El savepoint aisla la carrera contra la restriccion unica sin romper la
    # transaccion de quien llama
    try:
        async with session.begin_nested():
            session.add(resena)
            await session.flush()
    except IntegrityError as exc:
        diag = getattr(exc.orig, "diag", None)
        if getattr(diag, "constraint_name", None) == UNICO_POR_AUTOR:
            raise ReglaDeNegocioViolada(MOTIVO_YA_RESENO) from exc
        raise
    # created_at lo pone la base: se lee de vuelta
    await session.refresh(resena)
    return ResenaDetalle(resena=resena, autor=usuario, tipo_pedido=pedido.tipo)


async def del_pedido(
    session: AsyncSession, usuario: Profile, pedido_id: uuid.UUID
) -> list[ResenaDetalle]:
    """Las resenas del pedido, como mucho dos. Solo para sus partes."""
    pedido = await _pedido(session, pedido_id)
    _exigir_parte(pedido, usuario)
    filas = await session.execute(
        select(Resena)
        .where(Resena.pedido_id == pedido.id, Resena.deleted_at.is_(None))
        .order_by(Resena.created_at, Resena.id)
    )
    return await _detallar(session, list(filas.scalars()))


async def _perfil_id(session: AsyncSession, handle: str) -> uuid.UUID:
    stmt = select(Profile.id).where(Profile.handle == handle.strip().lower())
    perfil_id = (await session.execute(stmt)).scalar_one_or_none()
    if perfil_id is None:
        raise ResourceNotFound("Perfil no encontrado")
    return perfil_id


async def recibidas(
    session: AsyncSession, handle: str, parametros: ParametrosPagina
) -> tuple[list[ResenaDetalle], str | None]:
    """Las resenas que recibio el perfil, de la mas nueva a la mas vieja."""
    perfil_id = await _perfil_id(session, handle)
    stmt = select(Resena).where(
        Resena.destinatario_id == perfil_id, Resena.deleted_at.is_(None)
    )
    resenas, siguiente = await traer_pagina(session, stmt, Resena, parametros)
    return await _detallar(session, resenas), siguiente


async def resumen(session: AsyncSession, handle: str) -> ResumenResenas:
    """Cuantas resenas recibio el perfil y su promedio, calculado en SQL. Las que
    moderacion retiro no cuentan."""
    perfil_id = await _perfil_id(session, handle)
    total, promedio = (
        await session.execute(
            select(
                func.count(Resena.id), func.round(func.avg(Resena.calificacion), 1)
            ).where(Resena.destinatario_id == perfil_id, Resena.deleted_at.is_(None))
        )
    ).one()
    return ResumenResenas(total=total, promedio=promedio)
