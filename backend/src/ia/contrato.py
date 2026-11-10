"""Contrato de la IA que analiza imagenes y vectoriza texto.

La IA solo marca para revision humana: jamas oculta, borra ni banea. Quien la
usa decide que hacer con el resultado (crear un reporte, guardar un vector).
"""

from dataclasses import dataclass
from typing import Protocol

# Largo del vector de estilo: tiene que coincidir con `Obra.style_embedding`
DIMENSIONES_VECTOR = 1536


class ErrorIA(Exception):
    """Fallo del proveedor. Si es reintentable, el worker vuelve a intentar."""

    def __init__(self, mensaje: str, reintentable: bool) -> None:  # noqa: FBT001  forma fijada por el contrato
        super().__init__(mensaje)
        self.mensaje = mensaje
        self.reintentable = reintentable


@dataclass(frozen=True)
class AnalisisImagen:
    sensible: bool
    motivo_sensible: str | None
    # Posible imagen generada por IA: una sospecha, no una certeza
    senal_ia: bool
    motivo_ia: str | None
    estilos: list[str]
    descripcion_estilo: str
    # Verdadero cuando el proveedor se nego a responder por sus filtros
    bloqueado: bool


class ProveedorIA(Protocol):
    async def analizar_imagen(
        self, contenido: bytes, content_type: str
    ) -> AnalisisImagen: ...

    async def vectorizar(self, texto: str) -> list[float]:
        """Un vector de exactamente `DIMENSIONES_VECTOR` valores."""
        ...
