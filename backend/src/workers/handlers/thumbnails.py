import uuid

from src.services.medios import generar_miniatura


async def handle_generate_thumbnail(payload: dict):
    """Genera la miniatura de una imagen publica con Pillow.
    payload esperado: {"medio_id": "..."}"""
    await generar_miniatura(uuid.UUID(payload["medio_id"]))
