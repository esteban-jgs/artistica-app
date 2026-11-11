"""Catalogo del artista: obras y servicios con los limites de su plan.

No cierra la transaccion: hace flush, y la abre y la cierra quien llama.
Los limites, el monto minimo y el almacenamiento llegan como parametros: este
modulo no lee `settings`.

D11: bajar de plan no oculta ni borra nada. Con mas de lo permitido solo se
impide crear o activar otro hasta quedar por debajo del limite.

Orden de los bloqueos en todo el backend: el perfil se bloquea antes que la
obra, el servicio o el pedido. Al reves dos transacciones se traban.
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import Select, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.exceptions import ReglaDeNegocioViolada, ResourceNotFound
from src.domain import catalogo as dominio
from src.domain.catalogo import LimitesPlan
from src.domain.pedidos import ESTADOS_TERMINALES
from src.models import (
    EstadoObra,
    Job,
    MediaAsset,
    Obra,
    Pedido,
    PlanArtista,
    Profile,
    Servicio,
)
from src.services.medios import (
    Destino,
    asignar_medios,
    borrar_objetos_de,
    medios_de_obras,
    tomar_medios_sueltos,
    trabajo_de_ia,
)
from src.services.paginacion import ParametrosPagina, traer_pagina
from src.services.perfiles import bloquear_perfil
from src.services.visibilidad import perfil_activo
from src.storage import Almacenamiento

TRABAJO_ANALIZAR_OBRA = "analizar_obra"

MOTIVO_PEDIDO_ACTIVO = "La obra tiene un pedido en curso"
MOTIVO_VENDIDA = "La obra ya se vendio: solo se puede editar su ficha"

CAMPOS_DE_OBRA = ("titulo", "descripcion", "categorias", "precio", "estado")
CAMPOS_DE_SERVICIO = ("titulo", "descripcion", "precio_base", "tipo", "activo")


def _ahora() -> datetime:
    return datetime.now(UTC)


# Lo que necesitan los esquemas de respuesta, sin volver a la base


@dataclass(frozen=True)
class ObraDetalle:
    obra: Obra
    artista_handle: str
    medios: list[MediaAsset]


@dataclass(frozen=True)
class ServicioDetalle:
    servicio: Servicio
    artista_handle: str


@dataclass(frozen=True)
class LimitesArtista:
    plan: PlanArtista
    servicios_activos: int
    limite_servicios_activos: int | None
    obras_disponibles: int
    limite_obras_disponibles: int | None


# Carga, bloqueo y conteos


async def _artista_por_handle(session: AsyncSession, handle: str) -> Profile:
    """El artista de la vista publica. Una cuenta suspendida da 404."""
    stmt = select(Profile).where(Profile.handle == handle, perfil_activo(Profile.id))
    perfil = (await session.execute(stmt)).scalar_one_or_none()
    if perfil is None:
        raise ResourceNotFound("Artista no encontrado")
    return perfil


async def _handle_de(session: AsyncSession, artista_id: uuid.UUID) -> str:
    stmt = select(Profile.handle).where(Profile.id == artista_id)
    handle = (await session.execute(stmt)).scalar_one_or_none()
    if handle is None:
        raise ResourceNotFound("Artista no encontrado")
    return handle


async def _bloquear_obra(
    session: AsyncSession, artista_id: uuid.UUID, obra_id: uuid.UUID
) -> Obra:
    """La obra del artista. Ajena o borrada da 404, para no revelar que existe."""
    stmt = (
        select(Obra)
        .where(
            Obra.id == obra_id,
            Obra.artista_id == artista_id,
            Obra.deleted_at.is_(None),
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    obra = (await session.execute(stmt)).scalar_one_or_none()
    if obra is None:
        raise ResourceNotFound("Obra no encontrada")
    return obra


async def _bloquear_servicio(
    session: AsyncSession, artista_id: uuid.UUID, servicio_id: uuid.UUID
) -> Servicio:
    stmt = (
        select(Servicio)
        .where(
            Servicio.id == servicio_id,
            Servicio.artista_id == artista_id,
            Servicio.deleted_at.is_(None),
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    servicio = (await session.execute(stmt)).scalar_one_or_none()
    if servicio is None:
        raise ResourceNotFound("Servicio no encontrado")
    return servicio


async def _contar_obras_disponibles(
    session: AsyncSession, artista_id: uuid.UUID, *, excepto: uuid.UUID | None = None
) -> int:
    stmt = select(func.count(Obra.id)).where(
        Obra.artista_id == artista_id,
        Obra.estado == EstadoObra.DISPONIBLE,
        Obra.deleted_at.is_(None),
    )
    if excepto is not None:
        stmt = stmt.where(Obra.id != excepto)
    return (await session.execute(stmt)).scalar_one()


async def _contar_servicios_activos(
    session: AsyncSession, artista_id: uuid.UUID, *, excepto: uuid.UUID | None = None
) -> int:
    stmt = select(func.count(Servicio.id)).where(
        Servicio.artista_id == artista_id,
        Servicio.activo.is_(True),
        Servicio.deleted_at.is_(None),
    )
    if excepto is not None:
        stmt = stmt.where(Servicio.id != excepto)
    return (await session.execute(stmt)).scalar_one()


async def _exigir_cupo_de_obra(
    session: AsyncSession,
    perfil: Profile,
    limites: LimitesPlan,
    *,
    excepto: uuid.UUID | None = None,
) -> None:
    """El perfil llega bloqueado: el conteo no cambia hasta el commit."""
    limite = limites.obras_disponibles(perfil.plan)
    actuales = await _contar_obras_disponibles(session, perfil.id, excepto=excepto)
    if not dominio.cabe_uno_mas(actuales, limite):
        raise ReglaDeNegocioViolada(
            f"Tu plan permite {limite} obras disponibles a la vez. "
            "Pasa alguna a exhibicion o cambia de plan"
        )


async def _exigir_cupo_de_servicio(
    session: AsyncSession,
    perfil: Profile,
    limites: LimitesPlan,
    *,
    excepto: uuid.UUID | None = None,
) -> None:
    """El perfil llega bloqueado: el conteo no cambia hasta el commit."""
    limite = limites.servicios_activos(perfil.plan)
    actuales = await _contar_servicios_activos(session, perfil.id, excepto=excepto)
    if not dominio.cabe_uno_mas(actuales, limite):
        raise ReglaDeNegocioViolada(
            f"Tu plan permite {limite} servicios activos. "
            "Desactiva alguno o cambia de plan"
        )


# Pedidos de una obra


async def _tiene_pedido_activo(session: AsyncSession, obra_id: uuid.UUID) -> bool:
    stmt = (
        select(Pedido.id)
        .where(Pedido.obra_id == obra_id, Pedido.estado.not_in(ESTADOS_TERMINALES))
        .limit(1)
    )
    return (await session.execute(stmt)).first() is not None


async def _tuvo_pedidos(session: AsyncSession, obra_id: uuid.UUID) -> bool:
    stmt = select(Pedido.id).where(Pedido.obra_id == obra_id).limit(1)
    return (await session.execute(stmt)).first() is not None


# Obras


async def _encolar_analisis(session: AsyncSession, obra_id: uuid.UUID) -> None:
    """Hash perceptual y vector de estilo. El worker lo ve al confirmar la
    transaccion. Si ya hay un analisis pendiente de la obra, no se encola otro:
    ese leera los medios nuevos cuando corra."""
    pendiente = await session.execute(
        select(Job.id)
        .where(
            Job.type == TRABAJO_ANALIZAR_OBRA,
            Job.status == "pending",
            Job.payload["obra_id"].as_string() == str(obra_id),
        )
        .limit(1)
    )
    if pendiente.first() is not None:
        return
    session.add(
        trabajo_de_ia(TRABAJO_ANALIZAR_OBRA, {"obra_id": str(obra_id)}, _ahora())
    )
    await session.flush()


async def crear_obra(
    session: AsyncSession,
    artista: Profile,
    datos: Mapping,
    *,
    limites: LimitesPlan,
    monto_minimo: Decimal,
) -> ObraDetalle:
    estado = datos.get("estado", EstadoObra.EXHIBICION)
    precio = datos.get("precio")
    # El perfil primero, y nada se escribe hasta que todo lo que puede fallar ya paso
    if estado == EstadoObra.DISPONIBLE:
        problema = dominio.problema_de_precio(precio, monto_minimo)
        if problema is not None:
            raise ReglaDeNegocioViolada(problema)
        perfil = await bloquear_perfil(session, artista.id)
        await _exigir_cupo_de_obra(session, perfil, limites)
    elegidos = await tomar_medios_sueltos(
        session,
        artista.id,
        list(datos["medios"]),
        maximo=limites.medios_por_obra,
        minimo=1,
        pertenece_a=None,
    )

    obra = Obra(
        id=uuid.uuid4(),
        artista_id=artista.id,
        titulo=datos["titulo"],
        descripcion=datos.get("descripcion"),
        categorias=list(datos.get("categorias") or []),
        estado=estado,
        precio=precio,
    )
    session.add(obra)
    await session.flush()
    medios = await asignar_medios(session, elegidos, obra_id=obra.id)
    if medios:
        await _encolar_analisis(session, obra.id)
    return ObraDetalle(obra=obra, artista_handle=artista.handle, medios=medios)


async def obtener_obra(session: AsyncSession, obra_id: uuid.UUID) -> ObraDetalle:
    """Vista publica: cualquier estado, pero nunca una obra borrada ni de una
    cuenta suspendida."""
    stmt = select(Obra).where(
        Obra.id == obra_id,
        Obra.deleted_at.is_(None),
        perfil_activo(Obra.artista_id),
    )
    obra = (await session.execute(stmt)).scalar_one_or_none()
    if obra is None:
        raise ResourceNotFound("Obra no encontrada")
    medios = (await medios_de_obras(session, [obra.id])).get(obra.id, [])
    return ObraDetalle(
        obra=obra,
        artista_handle=await _handle_de(session, obra.artista_id),
        medios=medios,
    )


def _aplicar(fila: object, cambios: Mapping, campos: Sequence[str]) -> None:
    """Solo los campos presentes en el cuerpo."""
    for campo in campos:
        if campo in cambios:
            setattr(fila, campo, cambios[campo])


async def _exigir_obra_editable(
    session: AsyncSession, obra: Obra, cambios: Mapping
) -> None:
    """La ficha se edita siempre. El precio, el estado y las imagenes no cuando
    la obra se vendio o tiene un pedido en curso."""
    if not dominio.campos_restringidos(cambios):
        return
    if not dominio.es_estado_editable(obra.estado):
        raise ReglaDeNegocioViolada(MOTIVO_VENDIDA)
    if await _tiene_pedido_activo(session, obra.id):
        raise ReglaDeNegocioViolada(MOTIVO_PEDIDO_ACTIVO)


async def _exigir_disponible_posible(
    session: AsyncSession,
    obra: Obra,
    perfil: Profile | None,
    precio: Decimal | None,
    *,
    limites: LimitesPlan,
    monto_minimo: Decimal,
) -> None:
    """El precio sirve y queda cupo. `perfil` llega bloqueado cuando los cambios
    pueden pasar la obra a disponible; si ya lo esta, el cupo no cambia."""
    problema = dominio.problema_de_precio(precio, monto_minimo)
    if problema is not None:
        raise ReglaDeNegocioViolada(problema)
    if perfil is None or obra.estado == EstadoObra.DISPONIBLE:
        return
    await _exigir_cupo_de_obra(session, perfil, limites, excepto=obra.id)


async def editar_obra(
    session: AsyncSession,
    artista: Profile,
    obra_id: uuid.UUID,
    cambios: Mapping,
    *,
    limites: LimitesPlan,
    monto_minimo: Decimal,
) -> ObraDetalle:
    # El perfil antes que la obra: al reves dos transacciones se traban
    perfil = (
        await bloquear_perfil(session, artista.id)
        if cambios.get("estado") == EstadoObra.DISPONIBLE
        else None
    )
    obra = await _bloquear_obra(session, artista.id, obra_id)
    await _exigir_obra_editable(session, obra, cambios)

    estado = cambios.get("estado", obra.estado)
    precio = cambios.get("precio", obra.precio)
    elegidos = None
    anteriores: list[uuid.UUID] = []
    if "medios" in cambios:
        anteriores = [
            m.id for m in (await medios_de_obras(session, [obra.id])).get(obra.id, [])
        ]
        elegidos = await tomar_medios_sueltos(
            session,
            artista.id,
            list(cambios["medios"]),
            maximo=limites.medios_por_obra,
            minimo=1,
            pertenece_a=Destino(obra_id=obra.id),
        )
    if estado == EstadoObra.DISPONIBLE:
        await _exigir_disponible_posible(
            session, obra, perfil, precio, limites=limites, monto_minimo=monto_minimo
        )

    _aplicar(obra, cambios, CAMPOS_DE_OBRA)
    await session.flush()

    if elegidos is not None:
        medios = await asignar_medios(session, elegidos, obra_id=obra.id)
        nuevos = [m.id for m in medios]
        # Cambia el conjunto de medios o la portada: el hash y el estilo quedaron viejos
        if set(nuevos) != set(anteriores) or nuevos[:1] != anteriores[:1]:
            await _encolar_analisis(session, obra.id)
    else:
        medios = (await medios_de_obras(session, [obra.id])).get(obra.id, [])
    return ObraDetalle(obra=obra, artista_handle=artista.handle, medios=medios)


async def eliminar_obra(
    session: AsyncSession,
    almacenamiento: Almacenamiento,
    artista: Profile,
    obra_id: uuid.UUID,
) -> None:
    obra = await _bloquear_obra(session, artista.id, obra_id)
    if await _tiene_pedido_activo(session, obra.id):
        raise ReglaDeNegocioViolada(MOTIVO_PEDIDO_ACTIVO)
    ahora = _ahora()
    obra.deleted_at = ahora
    # Si tuvo pedidos, sus imagenes son historial del pedido y se conservan
    huerfanos: list[MediaAsset] = []
    if not await _tuvo_pedidos(session, obra.id):
        filas = await session.execute(
            select(MediaAsset)
            .where(MediaAsset.obra_id == obra.id, MediaAsset.deleted_at.is_(None))
            .execution_options(populate_existing=True)
        )
        huerfanos = list(filas.scalars())
        for medio in huerfanos:
            medio.deleted_at = ahora
    await session.flush()
    if huerfanos:
        await borrar_objetos_de(almacenamiento, huerfanos)


async def listar_obras_de(
    session: AsyncSession, handle: str, parametros: ParametrosPagina
) -> tuple[list[ObraDetalle], str | None]:
    """Galeria publica del artista: todos los estados, sin las borradas."""
    artista = await _artista_por_handle(session, handle)
    stmt: Select[tuple[Obra]] = select(Obra).where(
        Obra.artista_id == artista.id, Obra.deleted_at.is_(None)
    )
    obras, siguiente = await traer_pagina(session, stmt, Obra, parametros)
    por_obra = await medios_de_obras(session, [o.id for o in obras])
    detalles = [
        ObraDetalle(
            obra=obra, artista_handle=artista.handle, medios=por_obra.get(obra.id, [])
        )
        for obra in obras
    ]
    return detalles, siguiente


# Servicios


async def crear_servicio(
    session: AsyncSession,
    artista: Profile,
    datos: Mapping,
    *,
    limites: LimitesPlan,
    monto_minimo: Decimal,
) -> ServicioDetalle:
    problema = dominio.problema_de_precio(datos.get("precio_base"), monto_minimo)
    if problema is not None:
        raise ReglaDeNegocioViolada(problema)
    activo = datos.get("activo", True)
    if activo:
        perfil = await bloquear_perfil(session, artista.id)
        await _exigir_cupo_de_servicio(session, perfil, limites)

    servicio = Servicio(
        id=uuid.uuid4(),
        artista_id=artista.id,
        titulo=datos["titulo"],
        descripcion=datos.get("descripcion"),
        precio_base=datos["precio_base"],
        tipo=datos["tipo"],
        activo=activo,
    )
    session.add(servicio)
    await session.flush()
    return ServicioDetalle(servicio=servicio, artista_handle=artista.handle)


async def obtener_servicio(
    session: AsyncSession, servicio_id: uuid.UUID
) -> ServicioDetalle:
    """Vista publica: solo un servicio activo, sin borrar y de una cuenta activa."""
    stmt = select(Servicio).where(
        Servicio.id == servicio_id,
        Servicio.activo.is_(True),
        Servicio.deleted_at.is_(None),
        perfil_activo(Servicio.artista_id),
    )
    servicio = (await session.execute(stmt)).scalar_one_or_none()
    if servicio is None:
        raise ResourceNotFound("Servicio no encontrado")
    return ServicioDetalle(
        servicio=servicio,
        artista_handle=await _handle_de(session, servicio.artista_id),
    )


async def editar_servicio(
    session: AsyncSession,
    artista: Profile,
    servicio_id: uuid.UUID,
    cambios: Mapping,
    *,
    limites: LimitesPlan,
    monto_minimo: Decimal,
) -> ServicioDetalle:
    # El perfil antes que el servicio. Desactivar nunca necesita su bloqueo
    perfil = (
        await bloquear_perfil(session, artista.id) if cambios.get("activo") else None
    )
    servicio = await _bloquear_servicio(session, artista.id, servicio_id)
    if "precio_base" in cambios:
        problema = dominio.problema_de_precio(cambios["precio_base"], monto_minimo)
        if problema is not None:
            raise ReglaDeNegocioViolada(problema)
    if perfil is not None and not servicio.activo:
        await _exigir_cupo_de_servicio(session, perfil, limites, excepto=servicio.id)

    _aplicar(servicio, cambios, CAMPOS_DE_SERVICIO)
    await session.flush()
    return ServicioDetalle(servicio=servicio, artista_handle=artista.handle)


async def eliminar_servicio(
    session: AsyncSession, artista: Profile, servicio_id: uuid.UUID
) -> None:
    servicio = await _bloquear_servicio(session, artista.id, servicio_id)
    servicio.deleted_at = _ahora()
    await session.flush()


async def listar_servicios_de(
    session: AsyncSession, handle: str, parametros: ParametrosPagina
) -> tuple[list[ServicioDetalle], str | None]:
    """Vitrina publica del artista: solo los activos."""
    artista = await _artista_por_handle(session, handle)
    stmt: Select[tuple[Servicio]] = select(Servicio).where(
        Servicio.artista_id == artista.id,
        Servicio.activo.is_(True),
        Servicio.deleted_at.is_(None),
    )
    servicios, siguiente = await traer_pagina(session, stmt, Servicio, parametros)
    detalles = [ServicioDetalle(s, artista.handle) for s in servicios]
    return detalles, siguiente


async def listar_servicios_propios(
    session: AsyncSession, artista: Profile, parametros: ParametrosPagina
) -> tuple[list[ServicioDetalle], str | None]:
    """Los del artista, activos e inactivos."""
    stmt: Select[tuple[Servicio]] = select(Servicio).where(
        Servicio.artista_id == artista.id, Servicio.deleted_at.is_(None)
    )
    servicios, siguiente = await traer_pagina(session, stmt, Servicio, parametros)
    detalles = [ServicioDetalle(s, artista.handle) for s in servicios]
    return detalles, siguiente


# Limites


async def limites_de(
    session: AsyncSession, artista: Profile, limites: LimitesPlan
) -> LimitesArtista:
    """Lo que el artista tiene activo y lo que su plan permite. Cuenta lo no borrado."""
    return LimitesArtista(
        plan=artista.plan,
        servicios_activos=await _contar_servicios_activos(session, artista.id),
        limite_servicios_activos=limites.servicios_activos(artista.plan),
        obras_disponibles=await _contar_obras_disponibles(session, artista.id),
        limite_obras_disponibles=limites.obras_disponibles(artista.plan),
    )
