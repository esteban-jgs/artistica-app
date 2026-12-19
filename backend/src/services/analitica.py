"""Analitica de toda la plataforma y reportes CSV para moderacion.

No hay vista materializada (D4): todo se calcula al consultar y se agrupa en
SQL. Se mide respuesta real (consultas, conversion, pedidos y dinero). El dinero
sale del ledger, nunca del estado de los cobros. Los dias, las horas y los dias
de la semana son de Costa Rica; las fechas se guardan en UTC.
"""

import csv
import io
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import Date, case, cast, func, select, true
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from src.domain.analitica import celda_segura
from src.domain.enums import EstadoConsulta, EstadoPedido, RolPerfil, TipoPedido
from src.domain.metricas import ZONA, conversion
from src.models import Consulta, LedgerEntry, PostView, Profile, Resena
from src.models import Pedido as PedidoModelo
from src.services.ledger import CAPTURA, REEMBOLSO

LIMITE_DESTACADOS = 10
CERO = Decimal("0.00")
CENTAVOS = Decimal("0.01")
BOM = "﻿"
FORMATO_FECHA = "YYYY-MM-DD HH24:MI"
# Un pedido completado es el que ya cerro su ciclo de pago
ESTADOS_COMPLETADOS = (EstadoPedido.COMPLETADO, EstadoPedido.SALDO_PAGADO)


@dataclass(frozen=True)
class Resumen:
    perfiles_nuevos: int
    artistas_nuevos: int
    consultas: int
    consultas_convertidas: int
    conversion: Decimal | None
    pedidos: int
    pedidos_completados: int
    monto_cobrado: Decimal
    monto_reembolsado: Decimal
    tarifa_servicio: Decimal
    ticket_promedio: Decimal | None
    calificacion_promedio: Decimal | None
    vistas: int


@dataclass(frozen=True)
class DiaAnalitica:
    dia: date
    consultas: int
    pedidos: int
    monto_cobrado: Decimal


@dataclass(frozen=True)
class PasoEmbudo:
    estado: EstadoPedido
    pedidos: int


@dataclass(frozen=True)
class TipoAnalitica:
    tipo: TipoPedido
    pedidos: int
    monto_cobrado: Decimal


@dataclass(frozen=True)
class CategoriaAnalitica:
    categoria: str
    consultas: int
    pedidos: int
    conversion: Decimal | None


@dataclass(frozen=True)
class ProvinciaAnalitica:
    provincia: str | None
    consultas: int
    pedidos: int


@dataclass(frozen=True)
class ArtistaDestacado:
    handle: str
    nombre: str
    consultas: int
    pedidos: int
    conversion: Decimal | None
    monto_cobrado: Decimal
    calificacion_promedio: Decimal | None


@dataclass(frozen=True)
class Analitica:
    desde: date
    hasta: date
    resumen: Resumen
    por_dia: list[DiaAnalitica]
    embudo: list[PasoEmbudo]
    por_tipo: list[TipoAnalitica]
    por_categoria: list[CategoriaAnalitica]
    por_provincia: list[ProvinciaAnalitica]
    consultas_por_dia_semana: list[int]
    consultas_por_hora: list[int]
    artistas_destacados: list[ArtistaDestacado]


def _local(columna):
    """El instante en hora de Costa Rica."""
    return func.timezone(ZONA, columna)


def _dia(columna):
    return cast(_local(columna), Date)


def _dinero(valor: Decimal | None) -> Decimal:
    return CERO if valor is None else Decimal(valor).quantize(CENTAVOS, ROUND_HALF_UP)


def _calificacion(valor: Decimal | None) -> Decimal | None:
    """Promedio con un decimal, o None sin resenas."""
    if valor is None:
        return None
    return Decimal(valor).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)


def _dias(desde: date, hasta: date) -> list[date]:
    return [desde + timedelta(days=i) for i in range((hasta - desde).days + 1)]


def _monto_si(condicion, columna):
    """La suma de una columna solo en las filas que cumplen la condicion."""
    return func.coalesce(func.sum(case((condicion, columna), else_=0)), 0)


async def analitica(session: AsyncSession, desde: date, hasta: date) -> Analitica:
    """La analitica del rango, ya validado por `rango_plataforma`."""
    dia_consulta = _dia(Consulta.created_at)
    dia_pedido = _dia(PedidoModelo.created_at)
    dia_asiento = _dia(LedgerEntry.ocurrido_en)
    de_consultas = dia_consulta.between(desde, hasta)
    de_pedidos = dia_pedido.between(desde, hasta)
    de_asientos = dia_asiento.between(desde, hasta)
    convertida = case((Consulta.estado == EstadoConsulta.CONVERTIDA, 1), else_=0)
    es_captura = LedgerEntry.tipo_evento == CAPTURA
    cuenta = func.count().label("cuenta")

    perfiles_nuevos, artistas_nuevos = (
        await session.execute(
            select(
                func.count(),
                func.coalesce(
                    func.sum(case((Profile.rol == RolPerfil.ARTISTA, 1), else_=0)), 0
                ),
            ).where(_dia(Profile.created_at).between(desde, hasta))
        )
    ).one()

    consultas_por_dia = {
        dia: (total, int(conv))
        for dia, total, conv in await session.execute(
            select(dia_consulta, func.count(), func.sum(convertida))
            .where(de_consultas)
            .group_by(dia_consulta)
        )
    }
    consultas = sum(t for t, _ in consultas_por_dia.values())
    convertidas = sum(c for _, c in consultas_por_dia.values())

    pedidos_por_dia = dict(
        (
            await session.execute(
                select(dia_pedido, cuenta).where(de_pedidos).group_by(dia_pedido)
            )
        ).all()
    )
    por_estado = dict(
        (
            await session.execute(
                select(PedidoModelo.estado, cuenta)
                .where(de_pedidos)
                .group_by(PedidoModelo.estado)
            )
        ).all()
    )
    pedidos_por_tipo = dict(
        (
            await session.execute(
                select(PedidoModelo.tipo, cuenta)
                .where(de_pedidos)
                .group_by(PedidoModelo.tipo)
            )
        ).all()
    )

    # El dinero sale del ledger, por la fecha del asiento
    cobrado, reembolsado, tarifa, con_captura = (
        await session.execute(
            select(
                _monto_si(es_captura, LedgerEntry.monto_bruto),
                _monto_si(
                    LedgerEntry.tipo_evento == REEMBOLSO, LedgerEntry.monto_bruto
                ),
                func.coalesce(func.sum(LedgerEntry.tarifa_artistica), 0),
                func.count(LedgerEntry.pedido_id.distinct()).filter(es_captura),
            ).where(de_asientos)
        )
    ).one()
    cobrado_por_dia = dict(
        (
            await session.execute(
                select(dia_asiento, func.sum(LedgerEntry.monto_bruto))
                .where(de_asientos, es_captura)
                .group_by(dia_asiento)
            )
        ).all()
    )
    cobrado_por_tipo = dict(
        (
            await session.execute(
                select(PedidoModelo.tipo, func.sum(LedgerEntry.monto_bruto))
                .join(PedidoModelo, PedidoModelo.id == LedgerEntry.pedido_id)
                .where(de_asientos, es_captura)
                .group_by(PedidoModelo.tipo)
            )
        ).all()
    )

    calificacion = await session.scalar(
        select(func.avg(Resena.calificacion)).where(
            _dia(Resena.created_at).between(desde, hasta),
            Resena.deleted_at.is_(None),
        )
    )
    vistas = await session.scalar(
        select(func.count())
        .select_from(PostView)
        .where(PostView.dia.between(desde, hasta))
    )

    cobrado = _dinero(cobrado)
    resumen = Resumen(
        perfiles_nuevos=perfiles_nuevos,
        artistas_nuevos=int(artistas_nuevos),
        consultas=consultas,
        consultas_convertidas=convertidas,
        conversion=conversion(consultas, convertidas),
        pedidos=sum(pedidos_por_dia.values()),
        pedidos_completados=sum(
            por_estado.get(estado, 0) for estado in ESTADOS_COMPLETADOS
        ),
        monto_cobrado=cobrado,
        monto_reembolsado=_dinero(reembolsado),
        tarifa_servicio=_dinero(tarifa),
        ticket_promedio=_dinero(cobrado / con_captura) if con_captura else None,
        calificacion_promedio=_calificacion(calificacion),
        vistas=vistas,
    )

    por_semana, por_hora = await _horarios(session, de_consultas)
    return Analitica(
        desde=desde,
        hasta=hasta,
        resumen=resumen,
        por_dia=[
            DiaAnalitica(
                dia=dia,
                consultas=consultas_por_dia.get(dia, (0, 0))[0],
                pedidos=pedidos_por_dia.get(dia, 0),
                monto_cobrado=_dinero(cobrado_por_dia.get(dia)),
            )
            for dia in _dias(desde, hasta)
        ],
        embudo=[PasoEmbudo(e, por_estado.get(e, 0)) for e in EstadoPedido],
        por_tipo=[
            TipoAnalitica(
                t, pedidos_por_tipo.get(t, 0), _dinero(cobrado_por_tipo.get(t))
            )
            for t in TipoPedido
        ],
        por_categoria=await _por_categoria(session, de_consultas, de_pedidos),
        por_provincia=await _por_provincia(session, de_consultas, de_pedidos),
        consultas_por_dia_semana=por_semana,
        consultas_por_hora=por_hora,
        artistas_destacados=await _destacados(
            session, de_consultas, de_pedidos, de_asientos, convertida
        ),
    )


async def _horarios(session: AsyncSession, de_consultas) -> tuple[list[int], list[int]]:
    local = _local(Consulta.created_at)
    cuenta = func.count().label("cuenta")
    # isodow: 1 es lunes y 7 es domingo
    dia_semana = func.extract("isodow", local)
    hora = func.extract("hour", local)
    por_semana = dict(
        (
            await session.execute(
                select(dia_semana, cuenta).where(de_consultas).group_by(dia_semana)
            )
        ).all()
    )
    por_hora = dict(
        (
            await session.execute(
                select(hora, cuenta).where(de_consultas).group_by(hora)
            )
        ).all()
    )
    return (
        [int(por_semana.get(d, 0)) for d in range(1, 8)],
        [int(por_hora.get(h, 0)) for h in range(24)],
    )


async def _por_categoria(
    session: AsyncSession, de_consultas, de_pedidos
) -> list[CategoriaAnalitica]:
    """Un artista con dos categorias cuenta en las dos (unnest)."""
    # Una fila por categoria de cada artista, con LATERAL para ver su array
    cat = (
        func.unnest(Profile.categorias)
        .table_valued("categoria")
        .render_derived()
        .lateral()
    )
    categoria = cat.c.categoria
    convertida = case((Consulta.estado == EstadoConsulta.CONVERTIDA, 1), else_=0)

    consultas = {
        c: (total, int(conv))
        for c, total, conv in await session.execute(
            select(categoria, func.count(), func.sum(convertida))
            .select_from(Consulta)
            .join(Profile, Profile.id == Consulta.artista_id)
            .join(cat, true())
            .where(de_consultas)
            .group_by(categoria)
        )
    }
    pedidos = dict(
        (
            await session.execute(
                select(categoria, func.count())
                .select_from(PedidoModelo)
                .join(Profile, Profile.id == PedidoModelo.artista_id)
                .join(cat, true())
                .where(de_pedidos)
                .group_by(categoria)
            )
        ).all()
    )
    filas = [
        CategoriaAnalitica(
            categoria=c,
            consultas=consultas.get(c, (0, 0))[0],
            pedidos=pedidos.get(c, 0),
            conversion=conversion(*consultas.get(c, (0, 0))),
        )
        for c in consultas.keys() | pedidos.keys()
    ]
    return sorted(filas, key=lambda f: (-f.consultas, -f.pedidos, f.categoria))


async def _por_provincia(
    session: AsyncSession, de_consultas, de_pedidos
) -> list[ProvinciaAnalitica]:
    """Por la provincia del cliente, o None si no la dio."""
    consultas = dict(
        (
            await session.execute(
                select(Profile.provincia, func.count())
                .select_from(Consulta)
                .join(Profile, Profile.id == Consulta.cliente_id)
                .where(de_consultas)
                .group_by(Profile.provincia)
            )
        ).all()
    )
    pedidos = dict(
        (
            await session.execute(
                select(Profile.provincia, func.count())
                .select_from(PedidoModelo)
                .join(Profile, Profile.id == PedidoModelo.cliente_id)
                .where(de_pedidos)
                .group_by(Profile.provincia)
            )
        ).all()
    )
    filas = [
        ProvinciaAnalitica(p, consultas.get(p, 0), pedidos.get(p, 0))
        for p in consultas.keys() | pedidos.keys()
    ]
    return sorted(filas, key=lambda f: (-f.consultas, -f.pedidos, f.provincia or ""))


async def _destacados(
    session: AsyncSession, de_consultas, de_pedidos, de_asientos, convertida
) -> list[ArtistaDestacado]:
    """Hasta 10 artistas con consultas en el rango, por consultas recibidas."""
    cuenta = func.count().label("cuenta")
    top = (
        await session.execute(
            select(
                Profile.id,
                Profile.handle,
                Profile.nombre,
                cuenta,
                func.sum(convertida),
            )
            .select_from(Consulta)
            .join(Profile, Profile.id == Consulta.artista_id)
            .where(de_consultas)
            .group_by(Profile.id, Profile.handle, Profile.nombre)
            .order_by(cuenta.desc(), Profile.handle)
            .limit(LIMITE_DESTACADOS)
        )
    ).all()
    if not top:
        return []
    ids = [fila[0] for fila in top]

    pedidos = dict(
        (
            await session.execute(
                select(PedidoModelo.artista_id, func.count())
                .where(PedidoModelo.artista_id.in_(ids), de_pedidos)
                .group_by(PedidoModelo.artista_id)
            )
        ).all()
    )
    cobrado = dict(
        (
            await session.execute(
                select(LedgerEntry.profile_id, func.sum(LedgerEntry.monto_bruto))
                .where(
                    LedgerEntry.profile_id.in_(ids),
                    LedgerEntry.tipo_evento == CAPTURA,
                    de_asientos,
                )
                .group_by(LedgerEntry.profile_id)
            )
        ).all()
    )
    # De todas las resenas recibidas, no solo las del rango. Las retiradas no cuentan
    calificaciones = dict(
        (
            await session.execute(
                select(Resena.destinatario_id, func.avg(Resena.calificacion))
                .where(Resena.destinatario_id.in_(ids), Resena.deleted_at.is_(None))
                .group_by(Resena.destinatario_id)
            )
        ).all()
    )
    return [
        ArtistaDestacado(
            handle=handle,
            nombre=nombre,
            consultas=total,
            pedidos=pedidos.get(id_, 0),
            conversion=conversion(total, int(conv)),
            monto_cobrado=_dinero(cobrado.get(id_)),
            calificacion_promedio=_calificacion(calificaciones.get(id_)),
        )
        for id_, handle, nombre, total, conv in top
    ]


# CSV


def _texto_csv(valor) -> str:
    """Los textos pasan por celda_segura; los montos van con punto y sin simbolo.

    Los montos no son str, asi que un negativo no se confunde con una formula.
    """
    if valor is None:
        return ""
    if isinstance(valor, Decimal):
        return format(valor.quantize(CENTAVOS, ROUND_HALF_UP), "f")
    if isinstance(valor, str):
        return celda_segura(valor)
    return str(valor)


def a_csv(encabezado: list[str], filas: Iterable[Iterable]) -> str:
    """El archivo completo, con BOM para que Excel lea los acentos y los colones."""
    salida = io.StringIO()
    escritor = csv.writer(salida)
    escritor.writerow(encabezado)
    for fila in filas:
        escritor.writerow([_texto_csv(v) for v in fila])
    return BOM + salida.getvalue()


ENCABEZADO_PEDIDOS = [
    "fecha",
    "pedido_id",
    "tipo",
    "estado",
    "artista",
    "categorias_artista",
    "cliente",
    "provincia_cliente",
    "monto_total",
    "tarifa_porcentaje",
    "monto_cobrado",
    "monto_reembolsado",
    "tarifa_servicio",
]


async def pedidos_csv(session: AsyncSession, desde: date, hasta: date) -> str:
    """Una fila por pedido creado en el rango, del mas viejo al mas nuevo.

    Van handles y no correos. El dinero sale del ledger, por pedido.
    """
    artista = aliased(Profile)
    cliente = aliased(Profile)
    dinero = (
        select(
            LedgerEntry.pedido_id.label("pedido_id"),
            _monto_si(
                LedgerEntry.tipo_evento == CAPTURA, LedgerEntry.monto_bruto
            ).label("cobrado"),
            _monto_si(
                LedgerEntry.tipo_evento == REEMBOLSO, LedgerEntry.monto_bruto
            ).label("reembolsado"),
            func.coalesce(func.sum(LedgerEntry.tarifa_artistica), 0).label("tarifa"),
        )
        .where(LedgerEntry.pedido_id.is_not(None))
        .group_by(LedgerEntry.pedido_id)
        .subquery()
    )
    resultado = await session.execute(
        select(
            func.to_char(_local(PedidoModelo.created_at), FORMATO_FECHA),
            PedidoModelo.id,
            PedidoModelo.tipo,
            PedidoModelo.estado,
            artista.handle,
            func.array_to_string(artista.categorias, ";"),
            cliente.handle,
            cliente.provincia,
            PedidoModelo.monto_total,
            PedidoModelo.tarifa_porcentaje,
            func.coalesce(dinero.c.cobrado, 0),
            func.coalesce(dinero.c.reembolsado, 0),
            func.coalesce(dinero.c.tarifa, 0),
        )
        .join(artista, artista.id == PedidoModelo.artista_id)
        .join(cliente, cliente.id == PedidoModelo.cliente_id)
        .outerjoin(dinero, dinero.c.pedido_id == PedidoModelo.id)
        .where(_dia(PedidoModelo.created_at).between(desde, hasta))
        .order_by(PedidoModelo.created_at, PedidoModelo.id)
    )
    return a_csv(ENCABEZADO_PEDIDOS, resultado)
