from src.services.catalogo import TRABAJO_ANALIZAR_OBRA
from src.services.medios import TRABAJO_MINIATURA, TRABAJO_MODERAR_MEDIO

from .handlers.embeddings import handle_analizar_obra
from .handlers.moderation import handle_moderar_medio
from .handlers.thumbnails import handle_generate_thumbnail

# Registro central de los jobs permitidos y sus handlers
HANDLERS = {
    TRABAJO_MINIATURA: handle_generate_thumbnail,
    TRABAJO_MODERAR_MEDIO: handle_moderar_medio,
    TRABAJO_ANALIZAR_OBRA: handle_analizar_obra,
}


async def dispatch_job(job_type: str, payload: dict):
    """Encuentra el handler correcto y lo ejecuta."""
    handler = HANDLERS.get(job_type)
    if not handler:
        raise ValueError(f"No hay handler registrado para el tipo de job: {job_type}")

    await handler(payload)
