from fastapi import APIRouter

from src.api.v1 import (
    analitica,
    busqueda,
    catalogo,
    comentarios,
    consultas,
    demo,
    medios,
    metricas,
    moderacion,
    pagos,
    pedidos,
    perfiles,
    publicaciones,
    reportes,
    resenas,
    social,
)
from src.core.config import settings

api_router = APIRouter()
api_router.include_router(perfiles.router)
api_router.include_router(medios.router)
api_router.include_router(catalogo.router)
api_router.include_router(publicaciones.router)
api_router.include_router(social.router)
api_router.include_router(comentarios.router)
api_router.include_router(busqueda.router)
api_router.include_router(consultas.router)
api_router.include_router(pedidos.router)
api_router.include_router(reportes.router)
api_router.include_router(resenas.router)
api_router.include_router(moderacion.router)
api_router.include_router(metricas.router)
api_router.include_router(analitica.router)
api_router.include_router(pagos.router)
# Paginas para completar onboarding y 3DS con la pasarela falsa
if demo.demo_habilitada(settings):
    api_router.include_router(demo.router)
