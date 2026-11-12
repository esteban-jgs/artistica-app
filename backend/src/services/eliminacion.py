"""Borrar la cuenta es anonimizarla.

Los pedidos, los cobros y el ledger son registros de dinero que se conservan por
obligacion tributaria, y la otra parte de un pedido necesita su historial. Por
eso la fila de `profiles` queda, sin datos personales, como ancla de esos
registros. Todo lo demas se retira o se borra.

Dos fases. Primero una sola transaccion valida y anonimiza. Despues del commit,
sin transaccion abierta, se borran los archivos publicos y el usuario de inicio
de sesion: si eso falla, la cuenta ya quedo anonimizada y sin acceso.
"""

import logging
import uuid
from datetime import datetime
from typing import TypedDict

from sqlalchemy import delete, exists, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.core.config import settings
from src.core.exceptions import ReglaDeNegocioViolada
from src.domain.pedidos import ESTADOS_TERMINALES
from src.identidad import ErrorIdentidad, Identidad
from src.models import (
    AccionModeracion,
    Comentario,
    Consulta,
    Entregable,
    EstadoConsulta,
    Follow,
    MediaAsset,
    MeGustaComentario,
    Obra,
    Pedido,
    PostView,
    Profile,
    Publicacion,
    Reaccion,
    RolPerfil,
    Servicio,
)
from src.services.medios import borrar_objetos_de
from src.services.perfiles import bloquear_perfil
from src.storage import Almacenamiento

logger = logging.getLogger(__name__)

NOMBRE_ELIMINADA = "Cuenta eliminada"
ACCION_CUENTA_ELIMINADA = "cuenta_eliminada"
OBJETIVO_PERFIL = "perfil"


class CuentaNoEliminable(ValueError):
    """La cuenta no se puede eliminar por su naturaleza. La capa de API lo da como 422."""


class ResultadoEliminacion(TypedDict):
    eliminada: bool
    acceso_revocado: bool


def handle_de_eliminada(usuario_id: uuid.UUID) -> str:
    """`eliminada_` y 16 hex: 26 caracteres, dentro del maximo de 30 del handle.
    Con 64 bits del id no hay colisiones en la practica."""
    return f"eliminada_{usuario_id.hex[:16]}"


async def _exigir_sin_pedidos_activos(
    session: AsyncSession, usuario_id: uuid.UUID
) -> None:
    stmt = select(func.count(Pedido.id)).where(
        or_(Pedido.cliente_id == usuario_id, Pedido.artista_id == usuario_id),
        Pedido.estado.not_in(ESTADOS_TERMINALES),
    )
    activos = (await session.execute(stmt)).scalar_one()
    if activos:
        pedidos = "pedido activo" if activos == 1 else "pedidos activos"
        raise ReglaDeNegocioViolada(
            f"Tenes {activos} {pedidos}. Terminalos o cancelalos antes de "
            "eliminar la cuenta"
        )


async def _medios_publicos_a_retirar(
    session: AsyncSession, usuario_id: uuid.UUID
) -> list[MediaAsset]:
    """Los archivos del bucket publico. Un entregable nunca se toca: es lo que el
    cliente compro."""
    stmt = select(MediaAsset).where(
        MediaAsset.propietario_id == usuario_id,
        MediaAsset.bucket == settings.BUCKET_MEDIOS,
        MediaAsset.deleted_at.is_(None),
        ~exists().where(Entregable.media_asset_id == MediaAsset.id),
    )
    medios = list((await session.execute(stmt)).scalars())
    # Se usan despues del commit, ya sin sesion: se sueltan con lo cargado
    for medio in medios:
        session.expunge(medio)
    return medios


async def _anonimizar(
    session: AsyncSession, perfil: Profile, ahora: datetime
) -> list[MediaAsset]:
    """Todo lo que cambia en la base. Devuelve los medios cuyo archivo hay que
    borrar de Storage una vez cerrada la transaccion."""
    usuario_id = perfil.id
    medios = await _medios_publicos_a_retirar(session, usuario_id)

    perfil.handle = handle_de_eliminada(usuario_id)
    perfil.nombre = NOMBRE_ELIMINADA
    perfil.bio = None
    perfil.provincia = None
    perfil.categorias = []
    perfil.avatar = None
    perfil.eliminado_en = ahora

    # Contenido propio: se retira sin borrar la fila
    for modelo, columna in (
        (Publicacion, Publicacion.artista_id),
        (Obra, Obra.artista_id),
        (Servicio, Servicio.artista_id),
        (Comentario, Comentario.profile_id),
    ):
        await session.execute(
            update(modelo)
            .where(columna == usuario_id, modelo.deleted_at.is_(None))
            .values(deleted_at=ahora)
            .execution_options(synchronize_session=False)
        )
    await session.execute(
        update(MediaAsset)
        .where(MediaAsset.id.in_([m.id for m in medios]))
        .values(deleted_at=ahora)
        .execution_options(synchronize_session=False)
    )

    # Relaciones sociales
    await session.execute(
        delete(Follow).where(
            or_(Follow.seguidor_id == usuario_id, Follow.seguido_id == usuario_id)
        )
    )
    for modelo in (Reaccion, MeGustaComentario, PostView):
        await session.execute(delete(modelo).where(modelo.profile_id == usuario_id))

    # Una consulta sin pedido no tiene a quien esperar
    await session.execute(
        update(Consulta)
        .where(
            or_(Consulta.cliente_id == usuario_id, Consulta.artista_id == usuario_id),
            Consulta.estado.in_([EstadoConsulta.ABIERTA, EstadoConsulta.COTIZADA]),
        )
        .values(estado=EstadoConsulta.DESCARTADA)
        .execution_options(synchronize_session=False)
    )

    session.add(
        AccionModeracion(
            moderador_id=None,
            objetivo_tipo=OBJETIVO_PERFIL,
            objetivo_id=usuario_id,
            accion=ACCION_CUENTA_ELIMINADA,
        )
    )
    await session.flush()
    return medios


async def eliminar_cuenta(
    sesiones: async_sessionmaker[AsyncSession],
    almacenamiento: Almacenamiento,
    identidad: Identidad,
    usuario_id: uuid.UUID,
    ahora: datetime,
) -> ResultadoEliminacion:
    async with sesiones.begin() as session:
        # El perfil se bloquea primero, como en todo el backend
        perfil = await bloquear_perfil(session, usuario_id)
        if perfil.eliminado_en is not None:
            raise ReglaDeNegocioViolada("La cuenta ya esta eliminada")
        if perfil.rol == RolPerfil.ADMIN:
            raise CuentaNoEliminable("Una cuenta de administracion no se elimina aca")
        await _exigir_sin_pedidos_activos(session, usuario_id)
        medios = await _anonimizar(session, perfil, ahora)

    # Desde aca no hay transaccion abierta
    await borrar_objetos_de(almacenamiento, medios)

    acceso_revocado = True
    try:
        await identidad.borrar_usuario(usuario_id)
    except ErrorIdentidad:
        # Sin acceso de todos modos: get_current_user rechaza la cuenta eliminada
        acceso_revocado = False
        logger.exception(
            "Cuenta %s anonimizada, pero no se pudo borrar su usuario de inicio "
            "de sesion",
            usuario_id,
        )
    return {"eliminada": True, "acceso_revocado": acceso_revocado}
