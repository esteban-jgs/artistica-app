"""Esquemas de reportes y de la cola de moderacion. Las validaciones de forma
dan 422."""

import uuid
from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    StringConstraints,
    model_validator,
)

from src.domain import moderacion as dominio
from src.domain.enums import EstadoReporte
from src.models import MediaAsset, Reporte
from src.schemas.social import PerfilResumido
from src.services.reportes import (
    Contenido,
    ObraOriginal,
    Original,
    ReporteDetalle,
)
from src.storage import Almacenamiento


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
    # Solo en un plagio: el perfil o la obra que se copio
    original_perfil_id: uuid.UUID | None = None
    original_obra_id: uuid.UUID | None = None

    @model_validator(mode="after")
    def _original_solo_en_plagio(self) -> Self:
        con_original = self.original_perfil_id or self.original_obra_id
        if con_original and not dominio.admite_original(self.motivo):
            raise ValueError("El original solo se indica en un reporte de plagio")
        return self


class ResolucionReporte(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["descartar", "retirar"]
    nota: Texto | None = None


# Salida


def _url_imagen(medio: MediaAsset | None, almacenamiento: Almacenamiento) -> str | None:
    """La miniatura si ya existe, si no el original."""
    if medio is None:
        return None
    ruta = medio.thumbnail_path or medio.storage_path
    return almacenamiento.url_publica(medio.bucket, ruta)


class ContenidoReportado(BaseModel):
    tipo: str
    titulo: str | None
    texto: str | None
    imagen_url: str | None
    # Solo en una resena
    calificacion: int | None
    autor: PerfilResumido | None
    creado_en: datetime
    # Si moderacion ya lo retiro
    retirado: bool

    @classmethod
    def desde(cls, contenido: Contenido, almacenamiento: Almacenamiento) -> Self:
        return cls(
            tipo=contenido.tipo,
            titulo=contenido.titulo,
            texto=contenido.texto,
            imagen_url=_url_imagen(contenido.imagen, almacenamiento),
            calificacion=contenido.calificacion,
            autor=None
            if contenido.autor is None
            else PerfilResumido.desde(contenido.autor),
            creado_en=contenido.creado_en,
            retirado=contenido.retirado,
        )


class ObraOriginalRespuesta(BaseModel):
    id: uuid.UUID
    titulo: str
    imagen_url: str | None
    autor: PerfilResumido | None
    creado_en: datetime

    @classmethod
    def desde(cls, original: ObraOriginal, almacenamiento: Almacenamiento) -> Self:
        return cls(
            id=original.obra.id,
            titulo=original.obra.titulo,
            imagen_url=_url_imagen(original.imagen, almacenamiento),
            autor=None
            if original.autor is None
            else PerfilResumido.desde(original.autor),
            creado_en=original.obra.created_at,
        )


class OriginalRespuesta(BaseModel):
    """Con lo que se compara lo reportado, para ponerlo al lado."""

    perfil: PerfilResumido | None
    obra: ObraOriginalRespuesta | None

    @classmethod
    def desde(cls, original: Original, almacenamiento: Almacenamiento) -> Self:
        return cls(
            perfil=None
            if original.perfil is None
            else PerfilResumido.desde(original.perfil),
            obra=(
                None
                if original.obra is None
                else ObraOriginalRespuesta.desde(original.obra, almacenamiento)
            ),
        )


class ReporteRespuesta(BaseModel):
    id: uuid.UUID
    objetivo_tipo: str
    objetivo_id: uuid.UUID
    motivo: str
    estado: EstadoReporte
    # "ia" si lo marco el analisis automatico, "usuario" si lo hizo una persona
    origen: Literal["ia", "usuario"]
    created_at: datetime
    # El texto de quien reporto, separado del motivo
    detalle: str | None = None
    # Los tres siguientes solo van en la cola de moderacion
    reportante: PerfilResumido | None = None
    contenido: ContenidoReportado | None = None
    original: OriginalRespuesta | None = None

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
            detalle=dominio.separar_motivo(reporte.motivo)[1],
        )

    @classmethod
    def desde_detalle(
        cls, detalle: ReporteDetalle, almacenamiento: Almacenamiento
    ) -> Self:
        base = cls.desde(detalle.reporte)
        base.reportante = (
            None
            if detalle.reportante is None
            else PerfilResumido.desde(detalle.reportante)
        )
        base.contenido = (
            None
            if detalle.contenido is None
            else ContenidoReportado.desde(detalle.contenido, almacenamiento)
        )
        base.original = (
            None
            if detalle.original is None
            else OriginalRespuesta.desde(detalle.original, almacenamiento)
        )
        return base
