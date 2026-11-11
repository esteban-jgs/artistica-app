"""Esquemas de la analitica de la plataforma."""

from datetime import date
from decimal import Decimal
from typing import Self

from pydantic import BaseModel

from src.domain.enums import EstadoPedido, TipoPedido
from src.services.analitica import Analitica


class ResumenRespuesta(BaseModel):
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


class DiaAnaliticaRespuesta(BaseModel):
    dia: date
    consultas: int
    pedidos: int
    monto_cobrado: Decimal


class PasoEmbudoRespuesta(BaseModel):
    estado: EstadoPedido
    pedidos: int


class TipoAnaliticaRespuesta(BaseModel):
    tipo: TipoPedido
    pedidos: int
    monto_cobrado: Decimal


class CategoriaAnaliticaRespuesta(BaseModel):
    categoria: str
    consultas: int
    pedidos: int
    conversion: Decimal | None


class ProvinciaAnaliticaRespuesta(BaseModel):
    provincia: str | None
    consultas: int
    pedidos: int


class ArtistaDestacadoRespuesta(BaseModel):
    handle: str
    nombre: str
    consultas: int
    pedidos: int
    conversion: Decimal | None
    monto_cobrado: Decimal
    calificacion_promedio: Decimal | None


class AnaliticaRespuesta(BaseModel):
    desde: date
    hasta: date
    resumen: ResumenRespuesta
    # Una entrada por dia del rango, con los ceros
    por_dia: list[DiaAnaliticaRespuesta]
    # Todos los estados, aunque den 0
    embudo: list[PasoEmbudoRespuesta]
    por_tipo: list[TipoAnaliticaRespuesta]
    por_categoria: list[CategoriaAnaliticaRespuesta]
    por_provincia: list[ProvinciaAnaliticaRespuesta]
    # De lunes a domingo, en hora de Costa Rica
    consultas_por_dia_semana: list[int]
    # De 0 a 23, en hora de Costa Rica
    consultas_por_hora: list[int]
    artistas_destacados: list[ArtistaDestacadoRespuesta]

    @classmethod
    def de_analitica(cls, a: Analitica) -> Self:
        return cls(
            desde=a.desde,
            hasta=a.hasta,
            resumen=ResumenRespuesta(**vars(a.resumen)),
            por_dia=[DiaAnaliticaRespuesta(**vars(d)) for d in a.por_dia],
            embudo=[PasoEmbudoRespuesta(**vars(p)) for p in a.embudo],
            por_tipo=[TipoAnaliticaRespuesta(**vars(t)) for t in a.por_tipo],
            por_categoria=[
                CategoriaAnaliticaRespuesta(**vars(c)) for c in a.por_categoria
            ],
            por_provincia=[
                ProvinciaAnaliticaRespuesta(**vars(p)) for p in a.por_provincia
            ],
            consultas_por_dia_semana=a.consultas_por_dia_semana,
            consultas_por_hora=a.consultas_por_hora,
            artistas_destacados=[
                ArtistaDestacadoRespuesta(**vars(d)) for d in a.artistas_destacados
            ],
        )
