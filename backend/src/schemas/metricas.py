"""Esquemas de vistas y del panel de metricas."""

import uuid
from datetime import date
from decimal import Decimal
from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field

from src.domain.enums import PlanArtista
from src.services.metricas import Panel

# De 1 a 50 ids por lote; el servicio cuenta una vez los repetidos
IdsDePublicaciones = Annotated[list[uuid.UUID], Field(min_length=1, max_length=50)]


class NuevasVistas(BaseModel):
    model_config = ConfigDict(extra="forbid")

    publicaciones: IdsDePublicaciones


class MetricaDia(BaseModel):
    dia: date
    vistas: int
    consultas: int


class ObraConConsultas(BaseModel):
    obra_id: uuid.UUID
    titulo: str
    consultas: int


class PublicacionMasVista(BaseModel):
    publicacion_id: uuid.UUID
    vistas: int


class ProvinciaConConsultas(BaseModel):
    provincia: str | None
    consultas: int


class PanelRespuesta(BaseModel):
    desde: date
    hasta: date
    plan: PlanArtista
    limitado_por_plan: bool
    vistas: int
    personas: int
    consultas: int
    consultas_convertidas: int
    conversion: Decimal | None
    por_dia: list[MetricaDia]
    # Solo Estudio: en Taller van en null
    obras_con_consultas: list[ObraConConsultas] | None
    publicaciones_mas_vistas: list[PublicacionMasVista] | None
    # De lunes a domingo, en hora de Costa Rica
    consultas_por_dia_semana: list[int] | None
    # De 0 a 23, en hora de Costa Rica
    consultas_por_hora: list[int] | None
    provincias: list[ProvinciaConConsultas] | None

    @classmethod
    def de_panel(cls, panel: Panel) -> Self:
        e = panel.estudio
        return cls(
            desde=panel.desde,
            hasta=panel.hasta,
            plan=panel.plan,
            limitado_por_plan=panel.limitado_por_plan,
            vistas=panel.vistas,
            personas=panel.personas,
            consultas=panel.consultas,
            consultas_convertidas=panel.consultas_convertidas,
            conversion=panel.conversion,
            por_dia=[MetricaDia(**vars(d)) for d in panel.por_dia],
            obras_con_consultas=(
                None
                if e is None
                else [ObraConConsultas(**vars(o)) for o in e.obras_con_consultas]
            ),
            publicaciones_mas_vistas=(
                None
                if e is None
                else [
                    PublicacionMasVista(**vars(p)) for p in e.publicaciones_mas_vistas
                ]
            ),
            consultas_por_dia_semana=None if e is None else e.consultas_por_dia_semana,
            consultas_por_hora=None if e is None else e.consultas_por_hora,
            provincias=(
                None
                if e is None
                else [ProvinciaConConsultas(**vars(p)) for p in e.provincias]
            ),
        )
