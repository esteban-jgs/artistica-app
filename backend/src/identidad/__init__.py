"""Capa de identidad: el usuario de inicio de sesion que vive en Supabase Auth.

Nada fuera de `src.identidad` conoce al proveedor. Unico punto donde se elige la
implementacion, igual que `src.storage` y `src.payments`.
"""

import functools
import uuid
from typing import Protocol, runtime_checkable

from src.core.config import ENTORNOS_PRODUCCION, settings


class ErrorIdentidad(Exception):
    """El proveedor de identidad fallo. Ningun mensaje lleva secretos."""


@runtime_checkable
class Identidad(Protocol):
    async def borrar_usuario(self, usuario_id: uuid.UUID) -> None:
        """Borra el usuario de inicio de sesion. Levanta `ErrorIdentidad` si falla.

        Un usuario que ya no existe cuenta como exito: el resultado buscado es el
        mismo y permite reintentar.
        """
        ...


def construir_identidad() -> Identidad:
    """Supabase si hay clave de servicio y `ALMACENAMIENTO=supabase`; si no, la falsa.

    En produccion se niega a usar la falsa: la cuenta quedaria con acceso.
    """
    clave = settings.SUPABASE_SERVICE_KEY
    if (
        clave is not None
        and clave.strip()
        and settings.ALMACENAMIENTO.strip().lower() == "supabase"
    ):
        # Diferido: el modulo importa este paquete para el error
        from src.identidad.supabase import desde_config  # noqa: PLC0415

        return desde_config(settings)
    if settings.ENVIRONMENT.strip().lower() in ENTORNOS_PRODUCCION:
        raise ValueError(
            "La identidad falsa no se permite en produccion: hace falta "
            "SUPABASE_SERVICE_KEY y ALMACENAMIENTO=supabase"
        )
    from src.identidad.falsa import IdentidadFalsa  # noqa: PLC0415  idem

    return IdentidadFalsa()


@functools.cache
def obtener_identidad() -> Identidad:
    """Una instancia por proceso, para que la falsa conserve su registro."""
    return construir_identidad()


__all__ = [
    "ErrorIdentidad",
    "Identidad",
    "construir_identidad",
    "obtener_identidad",
]
