"""Unico punto donde se elige el proveedor de IA. El resto usa el contrato."""

import functools

from src.core.config import ENTORNOS_PRODUCCION, settings
from src.ia.contrato import ProveedorIA
from src.ia.falsa import ProveedorIAFalso
from src.ia.gemini import ProveedorGemini

PROVEEDORES = ("falsa", "gemini")


def construir_proveedor_ia(nombre: str) -> ProveedorIA:
    """Construye el proveedor indicado. Falla con un mensaje claro si falta algo."""
    normalizado = nombre.strip().lower()
    if normalizado == "falsa":
        if settings.ENVIRONMENT.strip().lower() in ENTORNOS_PRODUCCION:
            raise ValueError("IA_PROVEEDOR=falsa no se permite en produccion")
        return ProveedorIAFalso()
    if normalizado == "gemini":
        clave = settings.GEMINI_API_KEY
        if clave is None or not clave.get_secret_value().strip():
            raise ValueError("IA_PROVEEDOR=gemini necesita GEMINI_API_KEY")
        return ProveedorGemini(
            clave,
            modelo=settings.GEMINI_MODELO,
            modelo_embeddings=settings.GEMINI_MODELO_EMBEDDINGS,
            timeout_segundos=settings.IA_TIMEOUT_SEGUNDOS,
        )
    raise ValueError(
        f"IA_PROVEEDOR desconocido: {nombre!r}. "
        f"Valores validos: {', '.join(PROVEEDORES)}"
    )


@functools.cache
def obtener_proveedor_ia() -> ProveedorIA:
    """Una instancia por proceso."""
    return construir_proveedor_ia(settings.IA_PROVEEDOR)
