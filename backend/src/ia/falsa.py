"""Proveedor de IA falso: determinista y sin red. Lo usan las pruebas y la demo."""

import hashlib
import struct

from src.ia.contrato import DIMENSIONES_VECTOR, AnalisisImagen

MARCA_SENSIBLE = b"falso_sensible"
MARCA_IA = b"falso_ia"
MARCA_BLOQUEADO = b"falso_bloqueado"


class ProveedorIAFalso:
    def __repr__(self) -> str:
        return "ProveedorIAFalso()"

    async def analizar_imagen(
        self,
        contenido: bytes,
        content_type: str,  # noqa: ARG002  parte del contrato
    ) -> AnalisisImagen:
        bloqueado = MARCA_BLOQUEADO in contenido
        sensible = bloqueado or MARCA_SENSIBLE in contenido
        senal_ia = MARCA_IA in contenido
        return AnalisisImagen(
            sensible=sensible,
            motivo_sensible="Contenido sensible falso" if sensible else None,
            senal_ia=senal_ia,
            motivo_ia="Senal de IA falsa" if senal_ia else None,
            estilos=[] if bloqueado else ["falso"],
            descripcion_estilo="" if bloqueado else "Descripcion de estilo falsa",
            bloqueado=bloqueado,
        )

    async def vectorizar(self, texto: str) -> list[float]:
        """El mismo texto da siempre el mismo vector, con valores entre -1 y 1."""
        valores: list[float] = []
        bloque = 0
        while len(valores) < DIMENSIONES_VECTOR:
            resumen = hashlib.sha256(f"{bloque}:{texto}".encode()).digest()
            valores.extend(
                (entero / 2**31) - 1.0
                for (entero,) in struct.iter_unpack(">I", resumen)
            )
            bloque += 1
        return valores[:DIMENSIONES_VECTOR]
