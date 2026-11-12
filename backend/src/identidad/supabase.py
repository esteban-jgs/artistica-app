"""Adaptador de Supabase Auth: borra al usuario de inicio de sesion.

Todo lo que depende de la API de Auth vive en el bloque de mapeo de abajo.
"""

import uuid
from collections.abc import Generator
from typing import Any

import httpx
from pydantic import SecretStr

from src.identidad import ErrorIdentidad

# ======================================================================
# MAPEO DE SUPABASE AUTH
# Fuente: https://supabase.com/docs/reference/python/auth-admin-deleteuser
# (Admin API de GoTrue: DELETE /auth/v1/admin/users/{id}, con la clave de
# servicio en `apikey` y como Bearer en `Authorization`)
# ======================================================================
RUTA_BORRAR_USUARIO = "/auth/v1/admin/users/{usuario_id}"
ENCABEZADO_APIKEY = "apikey"
ENCABEZADO_AUTORIZACION = "Authorization"
PREFIJO_AUTORIZACION = "Bearer "
# El usuario ya no existe: se cuenta como exito
HTTP_NO_ENCONTRADO = 404
# ======================================================================
# FIN DEL MAPEO
# ======================================================================


class _ClaveServicio(httpx.Auth):
    """Pone la clave en la solicitud sin dejarla en variables locales."""

    def __init__(self, clave: SecretStr) -> None:
        self._clave = clave

    def auth_flow(
        self, request: httpx.Request
    ) -> Generator[httpx.Request, httpx.Response, None]:
        valor = self._clave.get_secret_value()
        request.headers[ENCABEZADO_APIKEY] = valor
        request.headers[ENCABEZADO_AUTORIZACION] = PREFIJO_AUTORIZACION + valor
        yield request

    def __repr__(self) -> str:
        return "_ClaveServicio(**********)"


class IdentidadSupabase:
    def __init__(
        self,
        *,
        url: str,
        clave: SecretStr,
        timeout_segundos: float = 15,
        cliente: httpx.AsyncClient | None = None,
    ) -> None:
        if not clave.get_secret_value().strip():
            raise ErrorIdentidad("Falta SUPABASE_SERVICE_KEY")
        self._clave = clave
        self._auth = _ClaveServicio(clave)
        self._url_base = url.rstrip("/")
        self._timeout = httpx.Timeout(timeout_segundos)
        self._cliente = cliente or httpx.AsyncClient(timeout=self._timeout)

    def __repr__(self) -> str:
        return f"IdentidadSupabase(url_base={self._url_base!r})"

    async def borrar_usuario(self, usuario_id: uuid.UUID) -> None:
        ruta = RUTA_BORRAR_USUARIO.format(usuario_id=usuario_id)
        try:
            respuesta = await self._cliente.delete(
                self._url_base + ruta, auth=self._auth, timeout=self._timeout
            )
        except httpx.TimeoutException:
            raise ErrorIdentidad("Auth no respondio a tiempo") from None
        except httpx.TransportError:
            raise ErrorIdentidad("Error de red con Auth") from None

        if 200 <= respuesta.status_code < 300:
            return
        if respuesta.status_code == HTTP_NO_ENCONTRADO:
            return
        raise ErrorIdentidad(
            f"Auth rechazo el borrado (HTTP {respuesta.status_code}): "
            f"{self._limpiar(_detalle(respuesta))}"
        )

    def _limpiar(self, texto: str) -> str:
        """Ningun secreto sale en un mensaje, aunque el proveedor lo devuelva."""
        return texto[:300].replace(self._clave.get_secret_value(), "**********")


def _detalle(respuesta: httpx.Response) -> str:
    try:
        datos: Any = respuesta.json()
    except ValueError:
        return "sin detalle"
    if not isinstance(datos, dict):
        return "sin detalle"
    partes = [str(datos[c]) for c in ("msg", "message", "error") if datos.get(c)]
    return " | ".join(partes) or "sin detalle"


def desde_config(config: Any) -> IdentidadSupabase:
    """Construye el adaptador desde `Settings`. Exige la clave de servicio."""
    clave = config.SUPABASE_SERVICE_KEY
    if clave is None or not str(clave).strip():
        raise ErrorIdentidad("La identidad de Supabase necesita SUPABASE_SERVICE_KEY")
    return IdentidadSupabase(
        url=str(config.SUPABASE_URL),
        clave=SecretStr(str(clave)),
        timeout_segundos=config.ALMACENAMIENTO_TIMEOUT_SEGUNDOS,
    )
