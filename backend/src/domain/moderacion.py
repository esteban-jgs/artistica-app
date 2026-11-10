"""Reglas puras de moderacion: que se puede reportar, por que, y que se puede
retirar. Sin base de datos ni HTTP.

Quien decide es siempre una persona: la IA solo marca para revision.
"""

TIPOS_OBJETIVO = ("publicacion", "comentario", "obra", "servicio", "perfil", "medio")
MOTIVOS = (
    "generado_por_ia",
    "contenido_sensible",
    "plagio",
    "spam",
    "acoso",
    "otro",
)
# Un perfil no se retira en el MVP: se resuelve por fuera de la cola
TIPOS_RETIRABLES = ("publicacion", "comentario", "obra", "servicio", "medio")


def motivo_completo(motivo: str, detalle: str | None) -> str:
    """El texto que se guarda en el reporte: el motivo, con el detalle si hay."""
    return f"{motivo}: {detalle}" if detalle else motivo


def es_retirable(objetivo_tipo: str) -> bool:
    return objetivo_tipo in TIPOS_RETIRABLES
