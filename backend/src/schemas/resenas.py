"""Esquemas de resenas. Las validaciones de forma dan 422.

Una resena es texto publico: rechaza telefonos y WhatsApp igual que el perfil y
los comentarios, porque el contacto va por la plataforma.
"""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Self

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from src.domain import perfiles as dominio_perfiles
from src.models import TipoPedido
from src.schemas.social import PerfilResumido
from src.services.resenas import ResenaDetalle, ResumenResenas


def _sin_contacto(texto: str) -> str:
    if dominio_perfiles.contiene_contacto_prohibido(texto):
        raise ValueError(
            "No se permiten telefonos ni WhatsApp: el contacto va por la plataforma"
        )
    return texto


Texto = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=1000),
    AfterValidator(_sin_contacto),
]


# Entrada


class NuevaResena(BaseModel):
    model_config = ConfigDict(extra="forbid")

    calificacion: int = Field(ge=1, le=5)
    texto: Texto | None = None


# Salida


class ResenaRespuesta(BaseModel):
    id: uuid.UUID
    pedido_id: uuid.UUID
    tipo_pedido: TipoPedido
    calificacion: int
    texto: str | None
    created_at: datetime
    autor: PerfilResumido

    @classmethod
    def desde(cls, detalle: ResenaDetalle) -> Self:
        resena = detalle.resena
        return cls(
            id=resena.id,
            pedido_id=resena.pedido_id,
            tipo_pedido=detalle.tipo_pedido,
            calificacion=resena.calificacion,
            texto=resena.texto,
            created_at=resena.created_at,
            autor=PerfilResumido.desde(detalle.autor),
        )


class ResumenResenasRespuesta(BaseModel):
    total: int
    # Un decimal, como "4.5". Nulo sin resenas
    promedio: Decimal | None

    @classmethod
    def desde(cls, resumen: ResumenResenas) -> Self:
        return cls(total=resumen.total, promedio=resumen.promedio)
