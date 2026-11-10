"""Vistas de publicaciones y panel de metricas del artista.

No hay vista materializada (D4): el panel se calcula al consultar y todas las
cuentas se hacen en SQL. Se miden consultas y conversion, nunca me gusta,
seguidores ni comentarios.
"""

import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import Date, case, cast, func, literal, select
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.domain.enums import EstadoConsulta, PlanArtista
from src.domain.metricas import ZONA, conversion, dia_local, rango_efectivo
from src.models import Consulta, Obra, PostView, Profile, Publicacion

LIMITE_RANKING = 10


@dataclass(frozen=True)
class DiaMetrica:
    dia: date
    vistas: int
    consultas: int


@dataclass(frozen=True)
class ObraConsultada:
    obra_id: uuid.UUID
    titulo: str
    consultas: int


@dataclass(frozen=True)
class PublicacionVista:
    publicacion_id: uuid.UUID
    vistas: int


@dataclass(frozen=True)
class ProvinciaConsultas:
    provincia: str | None
    consultas: int


@dataclass(frozen=True)
class DetalleEstudio:
    obras_con_consultas: list[ObraConsultada]
    publicaciones_mas_vistas: list[PublicacionVista]
    consultas_por_dia_semana: list[int]
    consultas_por_hora: list[int]
    provincias: list[ProvinciaConsultas]


@dataclass(frozen=True)
class Panel:
    desde: date
    hasta: date
    plan: PlanArtista
    limitado_por_plan: bool
    vistas: int
    personas: int
    consultas: int
    consultas_convertidas: int
    conversion: Decimal | None
    por_dia: list[DiaMetrica]
    estudio: DetalleEstudio | None


async def registrar_vistas(
    session: AsyncSession,
    profile_id: uuid.UUID,
    publicaciones: list[uuid.UUID],
    ahora: datetime,
) -> None:
    """Una vista por persona, publicacion y dia, en un solo INSERT ... SELECT.

    Toma solo las publicaciones que existen y no son del propio usuario; el
    resto se ignora en silencio. Lo que ya estaba registrado hoy no se repite.
    """
    ids = list(dict.fromkeys(publicaciones))
    elegibles = select(
        Publicacion.id,
        literal(profile_id, UUID(as_uuid=True)),
        literal(dia_local(ahora), Date),
    ).where(
        Publicacion.id.in_(ids),
        Publicacion.artista_id != profile_id,
        Publicacion.deleted_at.is_(None),
    )
    # Sin defaults de Python: el id y las marcas los pone la base, fila por fila
    insercion = (
        pg_insert(PostView)
        .from_select(
            ["publicacion_id", "profile_id", "dia"], elegibles, include_defaults=False
        )
        .on_conflict_do_nothing(index_elements=["publicacion_id", "profile_id", "dia"])
    )
    await session.execute(insercion)


def _dias(desde: date, hasta: date) -> list[date]:
    return [desde + timedelta(days=i) for i in range((hasta - desde).days + 1)]


async def panel(
    session: AsyncSession,
    artista: Profile,
    desde: date | None,
    hasta: date | None,
    ahora: datetime,
    dias_taller: int,
) -> Panel:
    """El panel del artista. Levanta ValueError si el rango no es valido."""
    desde, hasta, limitado = rango_efectivo(
        artista.plan, desde, hasta, dia_local(ahora), dias_taller
    )

    # created_at esta en UTC: el dia, la hora y el dia de la semana son de Costa Rica
    local = func.timezone(ZONA, Consulta.created_at)
    dia_consulta = cast(local, Date)
    de_la_consulta = (
        Consulta.artista_id == artista.id,
        dia_consulta.between(desde, hasta),
    )
    de_la_vista = (
        Publicacion.artista_id == artista.id,
        PostView.dia.between(desde, hasta),
    )

    total_vistas, personas = (
        await session.execute(
            select(func.count(), func.count(PostView.profile_id.distinct()))
            .select_from(PostView)
            .join(Publicacion, Publicacion.id == PostView.publicacion_id)
            .where(*de_la_vista)
        )
    ).one()

    vistas_por_dia = dict(
        (
            await session.execute(
                select(PostView.dia, func.count())
                .join(Publicacion, Publicacion.id == PostView.publicacion_id)
                .where(*de_la_vista)
                .group_by(PostView.dia)
            )
        ).all()
    )

    convertida = case((Consulta.estado == EstadoConsulta.CONVERTIDA, 1), else_=0)
    consultas_por_dia = {
        dia: (total, convertidas)
        for dia, total, convertidas in (
            await session.execute(
                select(dia_consulta, func.count(), func.sum(convertida))
                .where(*de_la_consulta)
                .group_by(dia_consulta)
            )
        )
    }

    consultas = sum(total for total, _ in consultas_por_dia.values())
    convertidas = sum(int(c) for _, c in consultas_por_dia.values())
    por_dia = [
        DiaMetrica(
            dia=dia,
            vistas=vistas_por_dia.get(dia, 0),
            consultas=consultas_por_dia.get(dia, (0, 0))[0],
        )
        for dia in _dias(desde, hasta)
    ]

    estudio = None
    if artista.plan == PlanArtista.ESTUDIO:
        estudio = await _detalle_estudio(session, de_la_consulta, de_la_vista, local)

    return Panel(
        desde=desde,
        hasta=hasta,
        plan=artista.plan,
        limitado_por_plan=limitado,
        vistas=total_vistas,
        personas=personas,
        consultas=consultas,
        consultas_convertidas=convertidas,
        conversion=conversion(consultas, convertidas),
        por_dia=por_dia,
        estudio=estudio,
    )


async def _detalle_estudio(
    session: AsyncSession, de_la_consulta, de_la_vista, local
) -> DetalleEstudio:
    """Lo que solo ve Estudio. Todo agrupado en SQL."""
    cuenta = func.count().label("cuenta")

    obras = await session.execute(
        select(Obra.id, Obra.titulo, cuenta)
        .select_from(Consulta)
        .join(Obra, Obra.id == Consulta.obra_id)
        .where(*de_la_consulta)
        .group_by(Obra.id, Obra.titulo)
        .order_by(cuenta.desc(), Obra.id)
        .limit(LIMITE_RANKING)
    )

    # Una publicacion borrada ya no se muestra, aunque sus vistas cuenten arriba
    publicaciones = await session.execute(
        select(PostView.publicacion_id, cuenta)
        .join(Publicacion, Publicacion.id == PostView.publicacion_id)
        .where(*de_la_vista, Publicacion.deleted_at.is_(None))
        .group_by(PostView.publicacion_id)
        .order_by(cuenta.desc(), PostView.publicacion_id)
        .limit(LIMITE_RANKING)
    )

    # isodow: 1 es lunes y 7 es domingo
    dia_semana = func.extract("isodow", local)
    por_semana = dict(
        (
            await session.execute(
                select(dia_semana, cuenta).where(*de_la_consulta).group_by(dia_semana)
            )
        ).all()
    )
    hora = func.extract("hour", local)
    por_hora = dict(
        (
            await session.execute(
                select(hora, cuenta).where(*de_la_consulta).group_by(hora)
            )
        ).all()
    )

    provincias = await session.execute(
        select(Profile.provincia, cuenta)
        .select_from(Consulta)
        .join(Profile, Profile.id == Consulta.cliente_id)
        .where(*de_la_consulta)
        .group_by(Profile.provincia)
        .order_by(cuenta.desc(), Profile.provincia)
    )

    return DetalleEstudio(
        obras_con_consultas=[ObraConsultada(o, t, c) for o, t, c in obras],
        publicaciones_mas_vistas=[PublicacionVista(p, c) for p, c in publicaciones],
        consultas_por_dia_semana=[int(por_semana.get(d, 0)) for d in range(1, 8)],
        consultas_por_hora=[int(por_hora.get(h, 0)) for h in range(24)],
        provincias=[ProvinciaConsultas(p, c) for p, c in provincias],
    )
