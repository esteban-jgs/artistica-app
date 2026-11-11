import asyncio
import contextlib
import logging
from contextlib import asynccontextmanager
from datetime import UTC, datetime

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from src.api.v1.router import api_router
from src.core.config import settings
from src.core.database import AsyncSessionLocal
from src.core.exceptions import (
    ActorNoAutorizado,
    EnlaceNoPermitido,
    InvalidStateTransition,
    LimiteExcedido,
    ReglaDeNegocioViolada,
    ResourceNotFound,
)
from src.core.sentry import configurar_sentry
from src.domain.politicas import PoliticasPedido
from src.payments.errores import ErrorPasarela, PasarelaNoDisponible
from src.payments.fabrica import obtener_pasarela
from src.storage import AlmacenamientoNoDisponible, ErrorAlmacenamiento
from src.tareas.barrido import ciclo
from src.workers.main import worker_loop

logger = logging.getLogger(__name__)

configurar_sentry(settings)


def _ahora() -> datetime:
    return datetime.now(UTC)


def _politicas() -> PoliticasPedido:
    return PoliticasPedido.desde_config(settings)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # El barrido corre aca y no en el worker: usa la misma pasarela que la API
    barrido: asyncio.Task | None = None
    if settings.BARRIDO_ACTIVO:
        barrido = asyncio.create_task(
            ciclo(
                AsyncSessionLocal,
                obtener_pasarela(),
                intervalo=settings.BARRIDO_INTERVALO_SEGUNDOS,
                politicas_de=_politicas,
                reloj=_ahora,
            )
        )
    # Render no da workers gratuitos: con JOBS_EN_PROCESO el loop corre aca
    jobs: asyncio.Task | None = None
    if settings.JOBS_EN_PROCESO:
        jobs = asyncio.create_task(worker_loop())
    yield
    for tarea in (barrido, jobs):
        if tarea is not None:
            tarea.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await tarea


app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    lifespan=lifespan,
)

app.include_router(api_router, prefix=settings.API_V1_STR)


def agregar_cors(aplicacion: FastAPI, origenes: list[str]) -> None:
    """CORS solo para los origenes listados. Sin lista, no se agrega nada."""
    if not origenes:
        return
    aplicacion.add_middleware(
        CORSMiddleware,
        allow_origins=origenes,
        # El token viaja en Authorization, no en cookies
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )


agregar_cors(app, settings.ORIGENES_CORS)


# Manejadores de error. Starlette elige el de la clase mas especifica.


def _respuesta(codigo: int, detalle: str) -> JSONResponse:
    return JSONResponse(status_code=codigo, content={"detail": detalle})


async def _no_encontrado(_: Request, exc: Exception) -> JSONResponse:
    return _respuesta(status.HTTP_404_NOT_FOUND, str(exc))


async def _no_autorizado(_: Request, exc: Exception) -> JSONResponse:
    return _respuesta(status.HTTP_403_FORBIDDEN, str(exc))


async def _conflicto(_: Request, exc: Exception) -> JSONResponse:
    return _respuesta(status.HTTP_409_CONFLICT, str(exc))


async def _limite_excedido(_: Request, exc: Exception) -> JSONResponse:
    return _respuesta(status.HTTP_429_TOO_MANY_REQUESTS, str(exc))


async def _enlace_no_permitido(_: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        content={"detail": str(exc), "codigo": EnlaceNoPermitido.codigo},
    )


async def _pasarela_no_disponible(_: Request, exc: Exception) -> JSONResponse:
    # El mensaje del proveedor no se copia: solo se loguea el tipo
    logger.warning("Pasarela no disponible: %s", type(exc).__name__)
    return _respuesta(
        status.HTTP_503_SERVICE_UNAVAILABLE, "La pasarela de pagos no esta disponible"
    )


async def _pasarela_rechazo(_: Request, exc: Exception) -> JSONResponse:
    logger.warning("La pasarela rechazo la operacion: %s", type(exc).__name__)
    return _respuesta(
        status.HTTP_502_BAD_GATEWAY, "La pasarela de pagos rechazo la operacion"
    )


async def _almacenamiento_no_disponible(_: Request, exc: Exception) -> JSONResponse:
    logger.warning("Almacenamiento no disponible: %s", type(exc).__name__)
    return _respuesta(
        status.HTTP_503_SERVICE_UNAVAILABLE, "El almacenamiento no esta disponible"
    )


async def _almacenamiento_rechazo(_: Request, exc: Exception) -> JSONResponse:
    logger.warning("El almacenamiento rechazo la operacion: %s", type(exc).__name__)
    return _respuesta(
        status.HTTP_502_BAD_GATEWAY, "El almacenamiento rechazo la operacion"
    )


app.add_exception_handler(ResourceNotFound, _no_encontrado)
app.add_exception_handler(ActorNoAutorizado, _no_autorizado)
app.add_exception_handler(LimiteExcedido, _limite_excedido)
app.add_exception_handler(InvalidStateTransition, _conflicto)
app.add_exception_handler(EnlaceNoPermitido, _enlace_no_permitido)
app.add_exception_handler(ReglaDeNegocioViolada, _conflicto)
app.add_exception_handler(PasarelaNoDisponible, _pasarela_no_disponible)
app.add_exception_handler(ErrorPasarela, _pasarela_rechazo)
app.add_exception_handler(AlmacenamientoNoDisponible, _almacenamiento_no_disponible)
app.add_exception_handler(ErrorAlmacenamiento, _almacenamiento_rechazo)


@app.get("/health", tags=["health"])
async def health_check():
    return {"status": "ok", "environment": settings.ENVIRONMENT}
