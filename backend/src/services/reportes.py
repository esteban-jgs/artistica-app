"""Reportes de contenido y la cola de moderacion.

No cierra la transaccion: hace flush, y la abre y la cierra quien llama.
Retirar contenido es fijar `deleted_at`: jamas se borran filas. Resolver un
reporte no toca otra cosa que el contenido, los reportes y la accion.
"""

import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import or_, select, update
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
    Resena,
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
    "resena": Resena,
}
# Todo lo que se puede reportar, para leerlo en la cola
_MODELOS = {**_RETIRABLES, "perfil": Profile}
# La columna que dice quien lo hizo. En un perfil, el autor es el perfil mismo
_AUTOR = {
    "publicacion": "artista_id",
    "comentario": "profile_id",
    "obra": "artista_id",
    "servicio": "artista_id",
    "medio": "propietario_id",
    "resena": "autor_id",
}


# Indice unico parcial: una persona, un pendiente por objetivo (DT38)
INDICE_PENDIENTE = "uq_reportes_pendiente_por_persona"


class TipoNoRetirable(ValueError):
    """El tipo de objetivo no se puede retirar. La capa de API lo traduce a 422."""


class OriginalNoPermitido(ValueError):
    """Un original sin que el motivo sea plagio. La capa de API lo traduce a 422."""


@dataclass(frozen=True)
class Contenido:
    """Lo reportado, tal como esta ahora. `imagen` es el medio que se muestra."""

    tipo: str
    titulo: str | None
    texto: str | None
    imagen: MediaAsset | None
    calificacion: int | None
    autor: Profile | None
    creado_en: datetime
    retirado: bool


@dataclass(frozen=True)
class ObraOriginal:
    obra: Obra
    imagen: MediaAsset | None
    autor: Profile | None


@dataclass(frozen=True)
class Original:
    perfil: Profile | None
    obra: ObraOriginal | None


@dataclass(frozen=True)
class ReporteDetalle:
    reporte: Reporte
    reportante: Profile | None
    contenido: Contenido | None
    original: Original | None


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


async def _exigir_originales(
    session: AsyncSession,
    original_perfil_id: uuid.UUID | None,
    original_obra_id: uuid.UUID | None,
) -> None:
    if original_perfil_id is not None and not await _existe(
        session, "perfil", original_perfil_id
    ):
        raise ResourceNotFound("El perfil original no existe")
    if original_obra_id is not None and not await _existe(
        session, "obra", original_obra_id
    ):
        raise ResourceNotFound("La obra original no existe")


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
    *,
    original_perfil_id: uuid.UUID | None = None,
    original_obra_id: uuid.UUID | None = None,
) -> tuple[Reporte, bool]:
    """El reporte y si se creo ahora. Si la persona ya tiene uno pendiente sobre
    el mismo objetivo, devuelve ese. El original solo lo admite un plagio."""
    if not await _existe(session, objetivo_tipo, objetivo_id):
        raise ResourceNotFound("El contenido no existe")
    if original_perfil_id is not None or original_obra_id is not None:
        if not dominio.admite_original(motivo):
            raise OriginalNoPermitido("Solo un plagio puede traer el original")
        await _exigir_originales(session, original_perfil_id, original_obra_id)

    previo = await _pendiente(session, reportante, objetivo_tipo, objetivo_id)
    if previo is not None:
        return previo, False

    reporte = Reporte(
        reportante_id=reportante.id,
        objetivo_tipo=objetivo_tipo,
        objetivo_id=objetivo_id,
        motivo=dominio.motivo_completo(motivo, detalle),
        original_perfil_id=original_perfil_id,
        original_obra_id=original_obra_id,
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


def _id_de_obra_original(reporte: Reporte) -> uuid.UUID | None:
    """La obra con la que se compara: la que indico quien reporto un plagio, o la
    que marco la IA como parecida."""
    return reporte.original_obra_id or dominio.obra_de_duplicado(reporte.motivo)


async def _filas_reportadas(
    session: AsyncSession, reportes: list[Reporte]
) -> dict[tuple[str, uuid.UUID], Any]:
    """Los elementos reportados, con una consulta por tipo."""
    ids: dict[str, set[uuid.UUID]] = defaultdict(set)
    for r in reportes:
        if r.objetivo_tipo in _MODELOS:
            ids[r.objetivo_tipo].add(r.objetivo_id)
    filas: dict[tuple[str, uuid.UUID], Any] = {}
    for tipo, objetivos in ids.items():
        modelo = _MODELOS[tipo]
        resultado = await session.execute(
            select(modelo).where(modelo.id.in_(objetivos))
        )
        for fila in resultado.scalars():
            filas[(tipo, fila.id)] = fila
    return filas


async def _primeros_medios(
    session: AsyncSession, publicaciones: set[uuid.UUID], obras: set[uuid.UUID]
) -> tuple[dict[uuid.UUID, MediaAsset], dict[uuid.UUID, MediaAsset]]:
    """El primer medio publico de cada publicacion y de cada obra, en una consulta."""
    if not publicaciones and not obras:
        return {}, {}
    stmt = (
        select(MediaAsset)
        .where(
            MediaAsset.deleted_at.is_(None),
            MediaAsset.bucket == settings.BUCKET_MEDIOS,
            or_(
                MediaAsset.publicacion_id.in_(publicaciones),
                MediaAsset.obra_id.in_(obras),
            ),
        )
        .order_by(
            MediaAsset.orden.asc().nulls_last(), MediaAsset.created_at, MediaAsset.id
        )
    )
    por_publicacion: dict[uuid.UUID, MediaAsset] = {}
    por_obra: dict[uuid.UUID, MediaAsset] = {}
    for medio in (await session.execute(stmt)).scalars():
        if medio.publicacion_id is not None:
            por_publicacion.setdefault(medio.publicacion_id, medio)
        if medio.obra_id is not None:
            por_obra.setdefault(medio.obra_id, medio)
    return por_publicacion, por_obra


def _contenido(
    tipo: str,
    fila: Any,
    autores: dict[uuid.UUID, Profile],
    medios_publicacion: dict[uuid.UUID, MediaAsset],
    medios_obra: dict[uuid.UUID, MediaAsset],
) -> Contenido:
    autor_id = fila.id if tipo == "perfil" else getattr(fila, _AUTOR[tipo])
    base: dict[str, Any] = {
        "tipo": tipo,
        "titulo": None,
        "texto": None,
        "imagen": None,
        "calificacion": None,
        "autor": autores.get(autor_id),
        "creado_en": fila.created_at,
        # Un perfil no se retira: no tiene `deleted_at`
        "retirado": getattr(fila, "deleted_at", None) is not None,
    }
    if tipo == "publicacion":
        base |= {"texto": fila.texto, "imagen": medios_publicacion.get(fila.id)}
    elif tipo == "comentario":
        base |= {"texto": fila.texto}
    elif tipo == "obra":
        base |= {
            "titulo": fila.titulo,
            "texto": fila.descripcion,
            "imagen": medios_obra.get(fila.id),
        }
    elif tipo == "servicio":
        base |= {"titulo": fila.titulo, "texto": fila.descripcion}
    elif tipo == "perfil":
        avatar = fila.avatar
        visible = avatar is not None and avatar.deleted_at is None
        base |= {
            "titulo": fila.nombre,
            "texto": fila.bio,
            "imagen": avatar if visible else None,
        }
    elif tipo == "medio":
        publico = fila.bucket == settings.BUCKET_MEDIOS
        base |= {"imagen": fila if publico else None}
    else:
        base |= {"texto": fila.texto, "calificacion": fila.calificacion}
    return Contenido(**base)


async def _obras_de_comparacion(
    session: AsyncSession,
    reportes: list[Reporte],
    filas: dict[tuple[str, uuid.UUID], Any],
) -> dict[uuid.UUID, Obra]:
    """Las obras que se muestran: las reportadas y las originales, sin leer dos
    veces la misma."""
    obras = {id_: fila for (tipo, id_), fila in filas.items() if tipo == "obra"}
    faltan = {
        oid for r in reportes if (oid := _id_de_obra_original(r)) is not None
    } - set(obras)
    if faltan:
        resultado = await session.execute(select(Obra).where(Obra.id.in_(faltan)))
        obras |= {o.id: o for o in resultado.scalars()}
    return obras


async def _personas(
    session: AsyncSession,
    reportes: list[Reporte],
    filas: dict[tuple[str, uuid.UUID], Any],
    obras: dict[uuid.UUID, Obra],
) -> dict[uuid.UUID, Profile]:
    """Todas las personas de la pagina, en una sola consulta."""
    ids: set[uuid.UUID] = set()
    for r in reportes:
        ids.update(i for i in (r.reportante_id, r.original_perfil_id) if i)
    for (tipo, _), fila in filas.items():
        ids.add(fila.id if tipo == "perfil" else getattr(fila, _AUTOR[tipo]))
    ids.update(o.artista_id for o in obras.values())
    if not ids:
        return {}
    resultado = await session.execute(select(Profile).where(Profile.id.in_(ids)))
    return {p.id: p for p in resultado.scalars()}


def _original(
    reporte: Reporte,
    obras: dict[uuid.UUID, Obra],
    personas: dict[uuid.UUID, Profile],
    medios_obra: dict[uuid.UUID, MediaAsset],
) -> Original | None:
    perfil = (
        personas.get(reporte.original_perfil_id) if reporte.original_perfil_id else None
    )
    obra_id = _id_de_obra_original(reporte)
    obra = obras.get(obra_id) if obra_id else None
    if perfil is None and obra is None:
        return None
    return Original(
        perfil=perfil,
        obra=(
            None
            if obra is None
            else ObraOriginal(
                obra=obra,
                imagen=medios_obra.get(obra.id),
                autor=personas.get(obra.artista_id),
            )
        ),
    )


async def detallar(
    session: AsyncSession, reportes: list[Reporte]
) -> list[ReporteDetalle]:
    """El contenido, quien reporto y el original de una pagina entera. Son una
    consulta por tipo de contenido y unas pocas fijas, no una por fila."""
    if not reportes:
        return []
    filas = await _filas_reportadas(session, reportes)
    obras = await _obras_de_comparacion(session, reportes, filas)
    medios_publicacion, medios_obra = await _primeros_medios(
        session,
        {id_ for (tipo, id_) in filas if tipo == "publicacion"},
        set(obras),
    )
    personas = await _personas(session, reportes, filas, obras)

    detalles = []
    for r in reportes:
        fila = filas.get((r.objetivo_tipo, r.objetivo_id))
        detalles.append(
            ReporteDetalle(
                reporte=r,
                reportante=personas.get(r.reportante_id) if r.reportante_id else None,
                contenido=(
                    None
                    if fila is None
                    else _contenido(
                        r.objetivo_tipo, fila, personas, medios_publicacion, medios_obra
                    )
                ),
                original=_original(r, obras, personas, medios_obra),
            )
        )
    return detalles


async def cola(
    session: AsyncSession, estado: EstadoReporte, parametros: ParametrosPagina
) -> tuple[list[ReporteDetalle], str | None]:
    """Los reportes de personas y de la IA en un solo listado, del mas viejo al
    mas nuevo, con lo reportado a la vista."""
    stmt = select(Reporte).where(Reporte.estado == estado)
    filas, siguiente = await traer_pagina(
        session, stmt, Reporte, parametros, ascendente=True
    )
    return await detallar(session, filas), siguiente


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
