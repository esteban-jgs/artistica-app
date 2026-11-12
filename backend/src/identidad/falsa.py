"""Identidad falsa, en memoria. La usan las pruebas y el desarrollo local."""

import uuid

from src.identidad import ErrorIdentidad


class IdentidadFalsa:
    def __init__(self) -> None:
        self.borrados: list[uuid.UUID] = []
        self._fallas: list[ErrorIdentidad] = []

    def __repr__(self) -> str:
        return f"IdentidadFalsa(borrados={len(self.borrados)})"

    def programar_falla(self, error: ErrorIdentidad | None = None) -> None:
        """La proxima llamada a `borrar_usuario` levanta `error`."""
        self._fallas.append(error or ErrorIdentidad("Falla simulada"))

    async def borrar_usuario(self, usuario_id: uuid.UUID) -> None:
        if self._fallas:
            raise self._fallas.pop(0)
        self.borrados.append(usuario_id)
