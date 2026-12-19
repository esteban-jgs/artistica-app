"""Adaptador de Gemini y proveedor falso. Nada llama a la red: el cliente HTTP es
un `httpx.MockTransport`."""

import base64
import json

import httpx
import pytest
from pydantic import SecretStr

from src.ia.contrato import DIMENSIONES_VECTOR, ErrorIA
from src.ia.fabrica import construir_proveedor_ia
from src.ia.falsa import ProveedorIAFalso
from src.ia.gemini import ProveedorGemini

CLAVE = "AIzaClaveSecretaDePrueba123"
MODELO = "gemini-flash-lite-latest"
MODELO_EMBEDDINGS = "gemini-embedding-001"
IMAGEN = b"bytes-de-una-imagen"

ANALISIS_VALIDO = {
    "sensible": False,
    "motivo_sensible": None,
    "senal_ia": True,
    "motivo_ia": "Manos deformes",
    "estilos": ["acuarela", "paisaje"],
    "descripcion_estilo": "Lavados suaves de acuarela.",
}


def _respuesta_de_analisis(contenido: dict) -> dict:
    return {
        "candidates": [
            {
                "content": {"parts": [{"text": json.dumps(contenido)}]},
                "finishReason": "STOP",
            }
        ]
    }


def _proveedor(handler) -> tuple[ProveedorGemini, list[httpx.Request]]:
    vistas: list[httpx.Request] = []

    def _con_registro(request: httpx.Request) -> httpx.Response:
        vistas.append(request)
        return handler(request)

    cliente = httpx.AsyncClient(transport=httpx.MockTransport(_con_registro))
    proveedor = ProveedorGemini(
        SecretStr(CLAVE),
        modelo=MODELO,
        modelo_embeddings=MODELO_EMBEDDINGS,
        timeout_segundos=5,
        cliente=cliente,
    )
    return proveedor, vistas


async def test_01_una_respuesta_valida_se_convierte_en_analisis():
    proveedor, vistas = _proveedor(
        lambda _r: httpx.Response(200, json=_respuesta_de_analisis(ANALISIS_VALIDO))
    )

    analisis = await proveedor.analizar_imagen(IMAGEN, "image/jpeg")

    assert analisis.sensible is False
    assert analisis.senal_ia is True
    assert analisis.motivo_ia == "Manos deformes"
    assert analisis.estilos == ["acuarela", "paisaje"]
    assert analisis.descripcion_estilo == "Lavados suaves de acuarela."
    assert analisis.bloqueado is False

    (peticion,) = vistas
    assert peticion.url.path.endswith(f"/models/{MODELO}:generateContent")
    cuerpo = json.loads(peticion.content)
    partes = cuerpo["contents"][0]["parts"]
    assert partes[1]["inline_data"]["mime_type"] == "image/jpeg"
    assert base64.b64decode(partes[1]["inline_data"]["data"]) == IMAGEN
    config = cuerpo["generationConfig"]
    assert config["responseMimeType"] == "application/json"
    assert "bloqueado" not in config["responseSchema"]["properties"]
    assert "sensible" in config["responseSchema"]["properties"]


@pytest.mark.parametrize(
    "respuesta",
    [
        {"promptFeedback": {"blockReason": "SAFETY"}},
        {"candidates": [{"finishReason": "SAFETY"}]},
        {"candidates": [{"finishReason": "PROHIBITED_CONTENT"}]},
        {"candidates": [{"finishReason": "IMAGE_SAFETY"}]},
        {"candidates": [{"finishReason": "BLOCKLIST"}]},
    ],
)
async def test_02_un_bloqueo_del_proveedor_devuelve_bloqueado(respuesta):
    proveedor, _ = _proveedor(lambda _r: httpx.Response(200, json=respuesta))

    analisis = await proveedor.analizar_imagen(IMAGEN, "image/jpeg")

    assert analisis.bloqueado is True
    assert analisis.sensible is True
    assert analisis.motivo_sensible


async def test_03_429_es_reintentable_y_400_no():
    proveedor, _ = _proveedor(
        lambda _r: httpx.Response(429, json={"error": {"message": "cuota"}})
    )
    with pytest.raises(ErrorIA) as excinfo:
        await proveedor.analizar_imagen(IMAGEN, "image/jpeg")
    assert excinfo.value.reintentable is True

    proveedor, _ = _proveedor(lambda _r: httpx.Response(503))
    with pytest.raises(ErrorIA) as excinfo:
        await proveedor.vectorizar("texto")
    assert excinfo.value.reintentable is True

    proveedor, _ = _proveedor(
        lambda _r: httpx.Response(400, json={"error": {"message": "mala solicitud"}})
    )
    with pytest.raises(ErrorIA) as excinfo:
        await proveedor.analizar_imagen(IMAGEN, "image/jpeg")
    assert excinfo.value.reintentable is False


async def test_04_un_fallo_de_red_es_reintentable():
    def _caido(_r: httpx.Request) -> httpx.Response:
        raise httpx.ConnectTimeout("sin respuesta")

    proveedor, _ = _proveedor(_caido)
    with pytest.raises(ErrorIA) as excinfo:
        await proveedor.analizar_imagen(IMAGEN, "image/jpeg")
    assert excinfo.value.reintentable is True


@pytest.mark.parametrize(
    "cuerpo",
    [
        {"candidates": [{"content": {"parts": [{"text": "esto no es json"}]}}]},
        {"candidates": [{"content": {"parts": [{"text": '{"sensible": "tal vez"}'}]}}]},
        {"candidates": []},
        {},
    ],
)
async def test_05_un_json_que_no_valida_no_es_reintentable(cuerpo):
    proveedor, _ = _proveedor(lambda _r: httpx.Response(200, json=cuerpo))

    with pytest.raises(ErrorIA) as excinfo:
        await proveedor.analizar_imagen(IMAGEN, "image/jpeg")

    assert excinfo.value.reintentable is False


async def test_06_un_embedding_de_1536_valores_se_acepta():
    proveedor, vistas = _proveedor(
        lambda _r: httpx.Response(
            200, json={"embedding": {"values": [0.5] * DIMENSIONES_VECTOR}}
        )
    )

    vector = await proveedor.vectorizar("Estilos: acuarela.")

    assert len(vector) == DIMENSIONES_VECTOR
    (peticion,) = vistas
    assert peticion.url.path.endswith(f"/models/{MODELO_EMBEDDINGS}:embedContent")
    assert json.loads(peticion.content)["outputDimensionality"] == DIMENSIONES_VECTOR


@pytest.mark.parametrize("largo", [0, 768, DIMENSIONES_VECTOR + 1])
async def test_07_un_embedding_de_otro_largo_da_error(largo):
    proveedor, _ = _proveedor(
        lambda _r: httpx.Response(200, json={"embedding": {"values": [0.1] * largo}})
    )

    with pytest.raises(ErrorIA) as excinfo:
        await proveedor.vectorizar("texto")

    assert excinfo.value.reintentable is False


async def test_08_la_clave_va_en_el_encabezado_y_no_en_los_errores():
    # Aun si el proveedor repitiera la clave en su mensaje, no sale
    def _eco(_r: httpx.Request) -> httpx.Response:
        return httpx.Response(
            400, json={"error": {"message": f"clave invalida {CLAVE}"}}
        )

    proveedor, vistas = _proveedor(_eco)
    with pytest.raises(ErrorIA) as excinfo:
        await proveedor.analizar_imagen(IMAGEN, "image/jpeg")

    (peticion,) = vistas
    assert peticion.headers["x-goog-api-key"] == CLAVE
    assert CLAVE not in str(peticion.url)
    assert CLAVE not in peticion.content.decode()
    assert CLAVE not in str(excinfo.value)
    assert CLAVE not in excinfo.value.mensaje
    assert CLAVE not in repr(proveedor)


async def test_09_un_fallo_de_red_no_incluye_la_clave():
    def _caido(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(f"fallo {request.headers['x-goog-api-key']}")

    proveedor, _ = _proveedor(_caido)
    with pytest.raises(ErrorIA) as excinfo:
        await proveedor.vectorizar("texto")

    assert CLAVE not in str(excinfo.value)


def test_10_sin_clave_el_adaptador_no_se_construye():
    with pytest.raises(ValueError, match="GEMINI_API_KEY"):
        ProveedorGemini(
            SecretStr("  "),
            modelo=MODELO,
            modelo_embeddings=MODELO_EMBEDDINGS,
            timeout_segundos=5,
        )


def test_11_la_fabrica_exige_la_clave_con_gemini(monkeypatch):
    from src.core.config import settings  # noqa: PLC0415  se parchea solo aca

    monkeypatch.setattr(settings, "GEMINI_API_KEY", None)
    with pytest.raises(ValueError, match="GEMINI_API_KEY"):
        construir_proveedor_ia("gemini")
    with pytest.raises(ValueError, match="desconocido"):
        construir_proveedor_ia("otro")
    assert isinstance(construir_proveedor_ia(" Falsa "), ProveedorIAFalso)


# Proveedor falso


async def test_12_el_falso_marca_por_el_contenido():
    falso = ProveedorIAFalso()

    limpio = await falso.analizar_imagen(b"nada raro", "image/jpeg")
    assert (limpio.sensible, limpio.senal_ia, limpio.bloqueado) == (False, False, False)

    sensible = await falso.analizar_imagen(b"..falso_sensible..", "image/jpeg")
    assert sensible.sensible is True
    assert sensible.bloqueado is False

    generada = await falso.analizar_imagen(b"..falso_ia..", "image/jpeg")
    assert generada.senal_ia is True

    bloqueada = await falso.analizar_imagen(b"..falso_bloqueado..", "image/jpeg")
    assert bloqueada.bloqueado is True
    assert bloqueada.sensible is True


async def test_13_el_vector_falso_es_determinista_y_de_1536_valores():
    falso = ProveedorIAFalso()

    uno = await falso.vectorizar("acuarela")
    otro = await falso.vectorizar("acuarela")
    distinto = await falso.vectorizar("oleo")

    assert len(uno) == DIMENSIONES_VECTOR
    assert uno == otro
    assert uno != distinto
