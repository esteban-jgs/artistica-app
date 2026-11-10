"""Adaptador de Gemini (Google AI Studio) por REST, sin SDK.

La clave viaja en el encabezado `x-goog-api-key` y nunca entra en un mensaje de
error ni en un log. 429 y 5xx son reintentables: el nivel gratuito acepta pocas
solicitudes por minuto y el worker vuelve a intentar con espera.
"""

import base64
import json
from typing import Any

import httpx
from pydantic import BaseModel, SecretStr, ValidationError

from src.ia.contrato import DIMENSIONES_VECTOR, AnalisisImagen, ErrorIA

URL_BASE = "https://generativelanguage.googleapis.com/v1beta"
ENCABEZADO_CLAVE = "x-goog-api-key"

# Razones con las que Gemini corta la respuesta por sus filtros
RAZONES_DE_BLOQUEO = frozenset(
    {"SAFETY", "PROHIBITED_CONTENT", "IMAGE_SAFETY", "BLOCKLIST"}
)

LARGO_MAXIMO_DETALLE_ERROR = 200

INSTRUCCION = (
    "Sos un asistente de moderacion de una plataforma donde solo se publica arte "
    "hecho por personas. Analiza la imagen y responde en JSON, en espanol:\n"
    "- sensible: true si muestra desnudez, violencia grafica, odio o algo que una "
    "persona deberia revisar. motivo_sensible explica por que, o es null.\n"
    "- senal_ia: true si parece generada por inteligencia artificial (manos o "
    "texto deformes, texturas incoherentes, aspecto tipico de un generador). "
    "motivo_ia explica la senal, o es null. Es una sospecha, no una certeza.\n"
    "- estilos: de 1 a 5 etiquetas cortas del estilo artistico (por ejemplo "
    "acuarela, realismo, ilustracion digital).\n"
    "- descripcion_estilo: una o dos frases sobre la tecnica y el estilo visual."
)

ESQUEMA_RESPUESTA: dict[str, Any] = {
    "type": "OBJECT",
    "properties": {
        "sensible": {"type": "BOOLEAN"},
        "motivo_sensible": {"type": "STRING", "nullable": True},
        "senal_ia": {"type": "BOOLEAN"},
        "motivo_ia": {"type": "STRING", "nullable": True},
        "estilos": {"type": "ARRAY", "items": {"type": "STRING"}},
        "descripcion_estilo": {"type": "STRING"},
    },
    "required": ["sensible", "senal_ia", "estilos", "descripcion_estilo"],
}


class _RespuestaAnalisis(BaseModel):
    """Lo que Gemini devuelve: los campos de `AnalisisImagen` sin `bloqueado`."""

    sensible: bool
    motivo_sensible: str | None = None
    senal_ia: bool
    motivo_ia: str | None = None
    estilos: list[str]
    descripcion_estilo: str


class ProveedorGemini:
    def __init__(
        self,
        api_key: SecretStr,
        *,
        modelo: str,
        modelo_embeddings: str,
        timeout_segundos: float,
        url_base: str = URL_BASE,
        cliente: httpx.AsyncClient | None = None,
    ) -> None:
        if not api_key.get_secret_value().strip():
            raise ValueError("Falta GEMINI_API_KEY")
        self._clave = api_key
        self._modelo = modelo
        self._modelo_embeddings = modelo_embeddings
        self._url_base = url_base.rstrip("/")
        self._cliente_propio = cliente is None
        self._cliente = cliente or httpx.AsyncClient(
            timeout=httpx.Timeout(timeout_segundos)
        )

    def __repr__(self) -> str:
        return f"ProveedorGemini(modelo={self._modelo!r})"

    async def cerrar(self) -> None:
        if self._cliente_propio:
            await self._cliente.aclose()

    async def analizar_imagen(
        self, contenido: bytes, content_type: str
    ) -> AnalisisImagen:
        cuerpo = {
            "contents": [
                {
                    "parts": [
                        {"text": INSTRUCCION},
                        {
                            "inline_data": {
                                "mime_type": content_type,
                                "data": base64.b64encode(contenido).decode("ascii"),
                            }
                        },
                    ]
                }
            ],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseSchema": ESQUEMA_RESPUESTA,
            },
        }
        datos = await self._publicar(f"/models/{self._modelo}:generateContent", cuerpo)

        razon = self._razon_de_bloqueo(datos)
        if razon is not None:
            return AnalisisImagen(
                sensible=True,
                motivo_sensible=f"El proveedor se nego a analizar la imagen ({razon})",
                senal_ia=False,
                motivo_ia=None,
                estilos=[],
                descripcion_estilo="",
                bloqueado=True,
            )
        return self._leer_analisis(datos)

    async def vectorizar(self, texto: str) -> list[float]:
        cuerpo = {
            "content": {"parts": [{"text": texto}]},
            "outputDimensionality": DIMENSIONES_VECTOR,
        }
        datos = await self._publicar(
            f"/models/{self._modelo_embeddings}:embedContent", cuerpo
        )
        embedding = datos.get("embedding")
        valores = embedding.get("values") if isinstance(embedding, dict) else None
        if not isinstance(valores, list) or not all(
            isinstance(v, int | float) and not isinstance(v, bool) for v in valores
        ):
            raise ErrorIA("Gemini devolvio un embedding ilegible", reintentable=False)
        if len(valores) != DIMENSIONES_VECTOR:
            raise ErrorIA(
                f"Gemini devolvio un embedding de {len(valores)} valores, "
                f"se esperaban {DIMENSIONES_VECTOR}",
                reintentable=False,
            )
        return [float(v) for v in valores]

    # Interno

    @staticmethod
    def _razon_de_bloqueo(datos: dict[str, Any]) -> str | None:
        retroalimentacion = datos.get("promptFeedback")
        if isinstance(retroalimentacion, dict) and retroalimentacion.get("blockReason"):
            return str(retroalimentacion["blockReason"])
        candidatos = datos.get("candidates")
        if isinstance(candidatos, list) and candidatos:
            primero = candidatos[0]
            razon = primero.get("finishReason") if isinstance(primero, dict) else None
            if razon in RAZONES_DE_BLOQUEO:
                return str(razon)
        return None

    @staticmethod
    def _leer_analisis(datos: dict[str, Any]) -> AnalisisImagen:
        try:
            texto = datos["candidates"][0]["content"]["parts"][0]["text"]
            leido = _RespuestaAnalisis.model_validate(json.loads(texto))
        except (KeyError, IndexError, TypeError, ValueError, ValidationError) as exc:
            # ValidationError y JSONDecodeError son ValueError. No se copia la
            # respuesta: podria traer contenido del usuario.
            raise ErrorIA(
                f"Gemini devolvio una respuesta que no valida ({type(exc).__name__})",
                reintentable=False,
            ) from exc
        return AnalisisImagen(
            sensible=leido.sensible,
            motivo_sensible=leido.motivo_sensible,
            senal_ia=leido.senal_ia,
            motivo_ia=leido.motivo_ia,
            estilos=list(leido.estilos),
            descripcion_estilo=leido.descripcion_estilo,
            bloqueado=False,
        )

    async def _publicar(self, ruta: str, cuerpo: dict[str, Any]) -> dict[str, Any]:
        try:
            respuesta = await self._cliente.post(
                self._url_base + ruta,
                json=cuerpo,
                headers={ENCABEZADO_CLAVE: self._clave.get_secret_value()},
            )
        except httpx.TransportError as exc:
            # Tiempo agotado o red caida: se vuelve a intentar
            raise ErrorIA(
                f"No se pudo hablar con Gemini ({type(exc).__name__})",
                reintentable=True,
            ) from exc
        if respuesta.status_code >= 400:
            reintentable = respuesta.status_code == 429 or respuesta.status_code >= 500
            raise ErrorIA(self._mensaje_http(respuesta), reintentable=reintentable)
        try:
            datos = respuesta.json()
        except ValueError as exc:
            raise ErrorIA(
                "Gemini devolvio algo que no es JSON", reintentable=False
            ) from exc
        if not isinstance(datos, dict):
            raise ErrorIA("Gemini devolvio un JSON inesperado", reintentable=False)
        return datos

    def _mensaje_http(self, respuesta: httpx.Response) -> str:
        detalle = ""
        try:
            error = respuesta.json().get("error")
            if isinstance(error, dict) and isinstance(error.get("message"), str):
                detalle = error["message"]
        except (ValueError, AttributeError):
            pass
        # Defensa por si el proveedor repite la clave en su mensaje
        detalle = detalle.replace(self._clave.get_secret_value(), "***")
        mensaje = f"Gemini respondio {respuesta.status_code}"
        if detalle:
            mensaje += f": {detalle[:LARGO_MAXIMO_DETALLE_ERROR]}"
        return mensaje
