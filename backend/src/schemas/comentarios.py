"""Esquemas de comentarios. Las validaciones de forma dan 422.

Un comentario es texto publico: rechaza telefonos y WhatsApp igual que el
perfil, porque el contacto va por la plataforma.
"""

import uuid
from datetime import datetime
from typing import Annotated, Self

from pydantic import AfterValidator, BaseModel, ConfigDict, StringConstraints

from src.domain import perfiles as dominio_perfiles
from src.schemas.social import PerfilResumido
from src.services.comentarios import ComentarioDetalle, RespuestaDetalle


def _sin_contacto(texto: str) -> str:
    """El mismo rechazo que en el perfil: el contacto va por la plataforma."""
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


class NuevoComentario(BaseModel):
    model_config = ConfigDict(extra="forbid")

    texto: Texto
    # Si responde a otro comentario. Responder a una respuesta cuelga del primer nivel
    respuesta_a: uuid.UUID | None = None


# Salida


class PerfilEtiquetado(BaseModel):
    """A quien se respondia: lo que la app necesita para mostrar @handle."""

    handle: str
    nombre: str


def _campos(detalle: RespuestaDetalle) -> dict:
    comentario = detalle.comentario
    return {
        "id": comentario.id,
        "autor": PerfilResumido.desde(detalle.autor),
        "texto": comentario.texto,
        "created_at": comentario.created_at,
        "me_gusta_total": detalle.me_gusta_total,
        "mi_me_gusta": detalle.mi_me_gusta,
        "puedo_borrar": detalle.puedo_borrar,
        "respondiendo_a": (
            None
            if detalle.respondiendo_a is None
            else PerfilEtiquetado(
                handle=detalle.respondiendo_a.handle,
                nombre=detalle.respondiendo_a.nombre,
            )
        ),
    }


class RespuestaComentario(BaseModel):
    id: uuid.UUID
    autor: PerfilResumido
    texto: str
    created_at: datetime
    # Se muestran, no ordenan
    me_gusta_total: int
    # Nulo sin token
    mi_me_gusta: bool | None
    # Falso sin token. Es la regla del dominio: el autor o el artista de la publicacion
    puedo_borrar: bool
    # Nulo en un comentario de primer nivel
    respondiendo_a: PerfilEtiquetado | None

    @classmethod
    def desde(cls, detalle: RespuestaDetalle) -> Self:
        return cls(**_campos(detalle))


class ComentarioRespuesta(RespuestaComentario):
    respuestas_total: int
    # Las primeras, del mas viejo al mas nuevo; el resto se pagina aparte
    respuestas: list[RespuestaComentario]

    @classmethod
    def desde(cls, detalle: ComentarioDetalle) -> Self:
        return cls(
            **_campos(detalle),
            respuestas_total=detalle.respuestas_total,
            respuestas=[RespuestaComentario.desde(r) for r in detalle.respuestas],
        )
