"""Reglas puras de moderacion: que se puede reportar, por que, y que se puede
retirar. Sin base de datos ni HTTP.

Quien decide es siempre una persona: la IA solo marca para revision.
"""

import uuid

TIPOS_OBJETIVO = (
    "publicacion",
    "comentario",
    "obra",
    "servicio",
    "perfil",
    "medio",
    "resena",
)
MOTIVOS = (
    "generado_por_ia",
    "contenido_sensible",
    "plagio",
    "spam",
    "acoso",
    "otro",
)
# Un perfil no se retira en el MVP: se resuelve por fuera de la cola
TIPOS_RETIRABLES = ("publicacion", "comentario", "obra", "servicio", "medio", "resena")

# Lo que escribe el analisis automatico cuando una obra se parece a otra
PREFIJO_DUPLICADO = "posible_duplicado: obra "
# Solo un plagio puede traer el original
MOTIVO_CON_ORIGINAL = "plagio"


def motivo_completo(motivo: str, detalle: str | None) -> str:
    """El texto que se guarda en el reporte: el motivo, con el detalle si hay."""
    return f"{motivo}: {detalle}" if detalle else motivo


def separar_motivo(motivo: str) -> tuple[str, str | None]:
    """Lo inverso de `motivo_completo`: corta en el primer ': '."""
    codigo, separador, detalle = motivo.partition(": ")
    return (codigo, detalle) if separador else (motivo, None)


def obra_de_duplicado(motivo: str) -> uuid.UUID | None:
    """La obra original de un `posible_duplicado: obra {uuid}`, o None si el
    motivo es otro o el id no es valido."""
    if not motivo.startswith(PREFIJO_DUPLICADO):
        return None
    try:
        return uuid.UUID(motivo.removeprefix(PREFIJO_DUPLICADO).strip())
    except ValueError:
        return None


def admite_original(motivo: str) -> bool:
    return motivo == MOTIVO_CON_ORIGINAL


def es_retirable(objetivo_tipo: str) -> bool:
    return objetivo_tipo in TIPOS_RETIRABLES
