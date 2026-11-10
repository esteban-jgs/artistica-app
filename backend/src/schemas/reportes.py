"""Esquemas de reportes y de la cola de moderacion. Las validaciones de forma
dan 422."""

import uuid
from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import AfterValidator, BaseModel, ConfigDict, StringConstraints

from src.domain import moderacion as dominio
from src.domain.enums import EstadoReporte
from src.models import Reporte


def _tipo_valido(valor: str) -> str:
    if valor not in dominio.TIPOS_OBJETIVO:
        permitidos = ", ".join(dominio.TIPOS_OBJETIVO)
        raise ValueError(f"El tipo tiene que ser uno de: {permitidos}")
    return valor


def _motivo_valido(valor: str) -> str:
    if valor not in dominio.MOTIVOS:
        permitidos = ", ".join(dominio.MOTIVOS)
        raise ValueError(f"El motivo tiene que ser uno de: {permitidos}")
    return valor


TipoObjetivo = Annotated[str, AfterValidator(_tipo_valido)]
Motivo = Annotated[str, AfterValidator(_motivo_valido)]
Texto = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)
]


# Entrada


class NuevoReporte(BaseModel):
    model_config = ConfigDict(extra="forbid")

    objetivo_tipo: TipoObjetivo
    objetivo_id: uuid.UUID
    motivo: Motivo
    detalle: Texto | None = None


class ResolucionReporte(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["descartar", "retirar"]
    nota: Texto | None = None


# Salida


class ReporteRespuesta(BaseModel):
    id: uuid.UUID
    objetivo_tipo: str
    objetivo_id: uuid.UUID
    motivo: str
    estado: EstadoReporte
    # "ia" si lo marco el analisis automatico, "usuario" si lo hizo una persona
    origen: Literal["ia", "usuario"]
    created_at: datetime

    @classmethod
    def desde(cls, reporte: Reporte) -> Self:
        return cls(
            id=reporte.id,
            objetivo_tipo=reporte.objetivo_tipo,
            objetivo_id=reporte.objetivo_id,
            motivo=reporte.motivo,
            estado=reporte.estado,
            origen="ia" if reporte.reportante_id is None else "usuario",
            created_at=reporte.created_at,
        )
