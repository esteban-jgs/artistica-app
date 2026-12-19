"""Cuentas para moderacion: buscar, ver el detalle, suspender y reactivar.

La decision de suspender es siempre humana. Suspender solo fija
`profiles.suspendido_en` y deja una accion de moderacion: el contenido no se
toca, se oculta con `services/visibilidad.py` y vuelve al reactivar. Los pedidos
en curso quedan como estan, para que moderacion los resuelva.

No cierra la transaccion: hace flush, y la abre y la cierra quien llama.
"""

import uuid
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Select, and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.exceptions import ReglaDeNegocioViolada, ResourceNotFound
from src.models import (
    AccionModeracion,
    Comentario,
    EstadoReporte,
    MediaAsset,
    Obra,
    Pedido,
    Profile,
    Publicacion,
    Reporte,
    Resena,
    RolPerfil,
    Servicio,
)
from src.services.busqueda import ESCAPE, patron_contiene
from src.services.paginacion import ParametrosPagina, traer_pagina
from src.services.perfiles import bloquear_perfil

OBJETIVO_PERFIL = "perfil"
ACCION_SUSPENDER = "suspender"
ACCION_REACTIVAR = "reactivar"
ACCIONES_EN_EL_DETALLE = 20

# Lo que una cuenta puede recibir como reporte, ademas de su perfil: el tipo de
# objetivo, el modelo y la columna que dice de quien es
_CONTENIDO_DE_LA_CUENTA = (
    ("publicacion", Publicacion, Publicacion.artista_id),
    ("obra", Obra, Obra.artista_id),
    ("servicio", Servicio, Servicio.artista_id),
    ("comentario", Comentario, Comentario.profile_id),
    ("medio", MediaAsset, MediaAsset.propietario_id),
    ("resena", Resena, Resena.autor_id),
)


class CuentaNoSuspendible(ValueError):
    """Una cuenta admin o la propia. La capa de API lo traduce a 422."""


@dataclass(frozen=True)
class DetalleDeCuenta:
    perfil: Profile
    reportes_recibidos: dict[str, int]
    pedidos_como_cliente: dict[str, int]
    pedidos_como_artista: dict[str, int]
    acciones: list[AccionModeracion]


# Buscar


async def buscar(
    session: AsyncSession, termino: str, parametros: ParametrosPagina
) -> tuple[list[Profile], str | None]:
    """Cuentas de cualquier rol y estado cuyo handle o nombre contienen el
    termino, de la mas nueva a la mas vieja. El correo vive en Supabase Auth: no
    se busca por el."""
    patron = patron_contiene(termino)
    stmt: Select[tuple[Profile]] = select(Profile).where(
        or_(
            Profile.handle.ilike(patron, escape=ESCAPE),
            Profile.nombre.ilike(patron, escape=ESCAPE),
        )
    )
    return await traer_pagina(session, stmt, Profile, parametros)


# Detalle


async def _reportes_recibidos(
    session: AsyncSession, perfil_id: uuid.UUID
) -> dict[str, int]:
    """Los reportes sobre el perfil y sobre lo que la cuenta hizo, por estado."""
    objetivos = [
        and_(
            Reporte.objetivo_tipo == OBJETIVO_PERFIL, Reporte.objetivo_id == perfil_id
        ),
        *(
            and_(
                Reporte.objetivo_tipo == tipo,
                Reporte.objetivo_id.in_(select(modelo.id).where(columna == perfil_id)),
            )
            for tipo, modelo, columna in _CONTENIDO_DE_LA_CUENTA
        ),
    ]
    filas = await session.execute(
        select(Reporte.estado, func.count())
        .where(or_(*objetivos))
        .group_by(Reporte.estado)
    )
    por_estado = dict(filas.all())
    return {e.value: por_estado.get(e, 0) for e in EstadoReporte}


async def _pedidos(
    session: AsyncSession, perfil_id: uuid.UUID
) -> tuple[dict[str, int], dict[str, int]]:
    """Los pedidos de la cuenta por estado, como cliente y como artista."""
    filas = await session.execute(
        select(
            Pedido.estado,
            func.count().filter(Pedido.cliente_id == perfil_id),
            func.count().filter(Pedido.artista_id == perfil_id),
        )
        .where(or_(Pedido.cliente_id == perfil_id, Pedido.artista_id == perfil_id))
        .group_by(Pedido.estado)
    )
    como_cliente: dict[str, int] = {}
    como_artista: dict[str, int] = {}
    for estado, cliente, artista in filas.all():
        if cliente:
            como_cliente[estado.value] = cliente
        if artista:
            como_artista[estado.value] = artista
    return como_cliente, como_artista


async def detalle(session: AsyncSession, perfil_id: uuid.UUID) -> DetalleDeCuenta:
    perfil = await session.get(Profile, perfil_id)
    if perfil is None:
        raise ResourceNotFound("Cuenta no encontrada")
    acciones = await session.execute(
        select(AccionModeracion)
        .where(
            AccionModeracion.objetivo_tipo == OBJETIVO_PERFIL,
            AccionModeracion.objetivo_id == perfil_id,
        )
        .order_by(AccionModeracion.created_at.desc(), AccionModeracion.id.desc())
        .limit(ACCIONES_EN_EL_DETALLE)
    )
    como_cliente, como_artista = await _pedidos(session, perfil_id)
    return DetalleDeCuenta(
        perfil=perfil,
        reportes_recibidos=await _reportes_recibidos(session, perfil_id),
        pedidos_como_cliente=como_cliente,
        pedidos_como_artista=como_artista,
        acciones=list(acciones.scalars()),
    )


# Suspender y reactivar


def _registrar(
    session: AsyncSession,
    moderador: Profile,
    perfil: Profile,
    accion: str,
    nota: str | None,
) -> None:
    session.add(
        AccionModeracion(
            moderador_id=moderador.id,
            objetivo_tipo=OBJETIVO_PERFIL,
            objetivo_id=perfil.id,
            accion=accion,
            nota=nota,
        )
    )


def _exigir_no_eliminada(perfil: Profile) -> None:
    """Una cuenta anonimizada no vuelve: suspenderla o reactivarla no tiene sentido."""
    if perfil.eliminado_en is not None:
        raise ReglaDeNegocioViolada("La cuenta está eliminada")


async def suspender(
    session: AsyncSession,
    moderador: Profile,
    perfil_id: uuid.UUID,
    motivo: str,
    ahora: datetime,
) -> Profile:
    # El bloqueo evita que dos moderadores suspendan a la vez y dupliquen la accion
    perfil = await bloquear_perfil(session, perfil_id)
    _exigir_no_eliminada(perfil)
    if perfil.id == moderador.id:
        raise CuentaNoSuspendible("No podes suspender tu propia cuenta")
    if perfil.rol == RolPerfil.ADMIN:
        raise CuentaNoSuspendible("Una cuenta admin no se suspende")
    if perfil.suspendido_en is not None:
        raise ReglaDeNegocioViolada("La cuenta ya esta suspendida")
    perfil.suspendido_en = ahora
    _registrar(session, moderador, perfil, ACCION_SUSPENDER, motivo)
    await session.flush()
    return perfil


async def reactivar(
    session: AsyncSession,
    moderador: Profile,
    perfil_id: uuid.UUID,
    motivo: str | None,
) -> Profile:
    perfil = await bloquear_perfil(session, perfil_id)
    _exigir_no_eliminada(perfil)
    if perfil.suspendido_en is None:
        raise ReglaDeNegocioViolada("La cuenta no esta suspendida")
    perfil.suspendido_en = None
    _registrar(session, moderador, perfil, ACCION_REACTIVAR, motivo)
    await session.flush()
    return perfil
