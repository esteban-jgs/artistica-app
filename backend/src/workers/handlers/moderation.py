import uuid

from src.services.analisis import moderar_medio


async def handle_moderar_medio(payload: dict):
    """Analiza una imagen publica con la IA y marca para revision humana lo
    sensible. Un ErrorIA sube para que el worker reintente con espera.
    payload esperado: {"medio_id": "..."}"""
    await moderar_medio(uuid.UUID(payload["medio_id"]))
