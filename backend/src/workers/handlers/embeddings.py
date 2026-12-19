import uuid

from src.services.analisis import analizar_obra


async def handle_analizar_obra(payload: dict):
    """Guarda el hash perceptual y el vector de estilo de una obra, y marca un
    posible duplicado. Un ErrorIA sube para que el worker reintente con espera.
    payload esperado: {"obra_id": "..."}"""
    await analizar_obra(uuid.UUID(payload["obra_id"]))
