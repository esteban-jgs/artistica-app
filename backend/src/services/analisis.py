"""Analisis de imagenes con IA: moderacion, hash perceptual, estilo y similitud.

La IA solo marca para revision humana: aca solo se crean filas en `reportes`,
se guardan el hash y el vector de una obra y se marca el medio como procesado.
Jamas se oculta, se borra ni se cambia el estado de una obra o una publicacion.

Los jobs corren sin transaccion abierta: se lee en una sesion corta, se llama a
Storage y a la IA sin sesion, y se escribe en otra sesion corta. Por eso estas
funciones abren sus propias sesiones y no reciben una de afuera, salvo
`obras_similares`, que solo lee para un endpoint.
"""

import asyncio
import uuid
from dataclasses import dataclass
from io import BytesIO

from PIL import Image, ImageOps
from sqlalchemy import cast, func, select
from sqlalchemy.dialects.postgresql import BIT
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from src.core.config import settings
from src.core.database import AsyncSessionLocal
from src.core.exceptions import ResourceNotFound
from src.ia.contrato import ProveedorIA
from src.ia.fabrica import obtener_proveedor_ia
from src.models import (
    EstadoMedia,
    EstadoReporte,
    MediaAsset,
    Obra,
    Profile,
    Reporte,
)
from src.services.catalogo import ObraDetalle
from src.services.medios import medios_de_obras
from src.services.visibilidad import perfil_activo
from src.storage import Almacenamiento, obtener_almacenamiento

Sesiones = async_sessionmaker[AsyncSession]

CONTENT_TYPE_ANALISIS = "image/jpeg"
CALIDAD_JPEG = 85
# dHash de 64 bits: una imagen de 9 por 8 que compara cada pixel con su vecino
DHASH_COLUMNAS = 9
DHASH_FILAS = 8

OBJETIVO_MEDIO = "medio"
OBJETIVO_OBRA = "obra"
PREFIJO_SENSIBLE = "ia_contenido_sensible"
PREFIJO_IA = "ia_posible_generada"
PREFIJO_DUPLICADO = "posible_duplicado"
LARGO_MAXIMO_MOTIVO = 500
SIN_DETALLE = "sin detalle"


@dataclass(frozen=True)
class _MedioALeer:
    bucket: str
    ruta: str


# Imagen


def _preparar_sync(contenido: bytes, lado_maximo: int) -> tuple[bytes, str]:
    with Image.open(BytesIO(contenido)) as abierta:
        imagen = ImageOps.exif_transpose(abierta)
        if imagen.mode in ("RGBA", "LA", "P"):
            # Los fondos transparentes quedan blancos, no negros
            con_alfa = imagen.convert("RGBA")
            imagen = Image.new("RGB", con_alfa.size, "white")
            imagen.paste(con_alfa, mask=con_alfa.getchannel("A"))
        else:
            imagen = imagen.convert("RGB")

        hash_perceptual = _dhash(imagen)

        imagen.thumbnail((lado_maximo, lado_maximo))
        salida = BytesIO()
        imagen.save(salida, format="JPEG", quality=CALIDAD_JPEG)
        return salida.getvalue(), hash_perceptual


def _dhash(imagen: Image.Image) -> str:
    gris = imagen.convert("L").resize(
        (DHASH_COLUMNAS, DHASH_FILAS), Image.Resampling.LANCZOS
    )
    # Una imagen en escala de grises: un byte por pixel
    pixeles = gris.tobytes()
    bits = 0
    for fila in range(DHASH_FILAS):
        for columna in range(DHASH_COLUMNAS - 1):
            izquierda = pixeles[fila * DHASH_COLUMNAS + columna]
            derecha = pixeles[fila * DHASH_COLUMNAS + columna + 1]
            bits = (bits << 1) | (1 if izquierda > derecha else 0)
    return f"{bits:016x}"


async def preparar_imagen(contenido: bytes) -> tuple[bytes, str]:
    """El JPEG reducido que se manda a la IA y el hash perceptual de 16 hex."""
    return await asyncio.to_thread(
        _preparar_sync, contenido, settings.IMAGEN_ANALISIS_LADO_MAXIMO
    )


# Reportes


def _motivo(prefijo: str, detalle: str | None) -> str:
    return f"{prefijo}: {detalle or SIN_DETALLE}"[:LARGO_MAXIMO_MOTIVO]


async def _reportar(
    session: AsyncSession,
    objetivo_tipo: str,
    objetivo_id: uuid.UUID,
    prefijo: str,
    detalle: str | None,
) -> None:
    """Crea el reporte salvo que ya haya uno pendiente con el mismo prefijo."""
    existente = await session.execute(
        select(Reporte.id)
        .where(
            Reporte.objetivo_tipo == objetivo_tipo,
            Reporte.objetivo_id == objetivo_id,
            Reporte.estado.in_((EstadoReporte.PENDIENTE,)),
            Reporte.motivo.startswith(prefijo, autoescape=True),
        )
        .limit(1)
    )
    if existente.first() is not None:
        return
    session.add(
        Reporte(
            reportante_id=None,
            objetivo_tipo=objetivo_tipo,
            objetivo_id=objetivo_id,
            motivo=_motivo(prefijo, detalle),
        )
    )
    await session.flush()


# Jobs


async def moderar_medio(
    medio_id: uuid.UUID,
    *,
    sesiones: Sesiones = AsyncSessionLocal,
    almacenamiento: Almacenamiento | None = None,
    proveedor: ProveedorIA | None = None,
) -> None:
    """Analiza una imagen publica y marca para revision lo sensible o lo que
    parece generado por IA. Si algo falla, el error sube y el worker reintenta."""
    async with sesiones() as session:
        medio = await session.get(MediaAsset, medio_id)
        if (
            medio is None
            or medio.deleted_at is not None
            or medio.bucket != settings.BUCKET_MEDIOS
        ):
            return
        origen = _MedioALeer(bucket=medio.bucket, ruta=medio.storage_path)

    almacenamiento = almacenamiento or obtener_almacenamiento()
    proveedor = proveedor or obtener_proveedor_ia()
    contenido = await almacenamiento.descargar(origen.bucket, origen.ruta)
    reducido, _hash = await preparar_imagen(contenido)
    analisis = await proveedor.analizar_imagen(reducido, CONTENT_TYPE_ANALISIS)

    async with sesiones.begin() as session:
        medio = await session.get(MediaAsset, medio_id)
        if medio is None or medio.deleted_at is not None:
            return
        if analisis.sensible or analisis.bloqueado:
            await _reportar(
                session,
                OBJETIVO_MEDIO,
                medio.id,
                PREFIJO_SENSIBLE,
                analisis.motivo_sensible,
            )
        if analisis.senal_ia:
            await _reportar(
                session, OBJETIVO_MEDIO, medio.id, PREFIJO_IA, analisis.motivo_ia
            )
        medio.estado = EstadoMedia.PROCESADO


async def analizar_obra(
    obra_id: uuid.UUID,
    *,
    sesiones: Sesiones = AsyncSessionLocal,
    almacenamiento: Almacenamiento | None = None,
    proveedor: ProveedorIA | None = None,
) -> None:
    """Guarda el hash perceptual y el vector de estilo de la obra, y marca un
    posible duplicado de otro artista. Usa la portada: el primer medio."""
    async with sesiones() as session:
        fila = (
            await session.execute(
                select(Obra.artista_id, MediaAsset.bucket, MediaAsset.storage_path)
                .join(MediaAsset, MediaAsset.obra_id == Obra.id)
                .where(
                    Obra.id == obra_id,
                    Obra.deleted_at.is_(None),
                    MediaAsset.deleted_at.is_(None),
                    # Un archivo del bucket privado jamas sale hacia la IA
                    MediaAsset.bucket == settings.BUCKET_MEDIOS,
                )
                .order_by(MediaAsset.orden, MediaAsset.id)
                .limit(1)
            )
        ).first()
        if fila is None:
            return
        artista_id = fila.artista_id
        origen = _MedioALeer(bucket=fila.bucket, ruta=fila.storage_path)

    almacenamiento = almacenamiento or obtener_almacenamiento()
    proveedor = proveedor or obtener_proveedor_ia()
    contenido = await almacenamiento.descargar(origen.bucket, origen.ruta)
    reducido, hash_perceptual = await preparar_imagen(contenido)

    # El hash se guarda antes de llamar a la IA: si esta falla y el job se
    # reintenta, el duplicado ya quedo marcado
    async with sesiones.begin() as session:
        obra = await session.get(Obra, obra_id)
        if obra is None or obra.deleted_at is not None:
            return
        obra.hash_imagen = hash_perceptual
        # Distancia de Hamming entre los dos dHash de 64 bits, calculada en SQL
        distancia = func.bit_count(
            cast(func.concat("x", Obra.hash_imagen), BIT(64)).op("#")(
                cast(func.concat("x", hash_perceptual), BIT(64))
            )
        )
        otra_id = (
            await session.execute(
                select(Obra.id)
                .where(
                    Obra.hash_imagen.is_not(None),
                    distancia <= settings.UMBRAL_HASH_DUPLICADO,
                    Obra.artista_id != artista_id,
                    Obra.id != obra_id,
                    Obra.deleted_at.is_(None),
                )
                .order_by(distancia, Obra.created_at, Obra.id)
                .limit(1)
            )
        ).scalar_one_or_none()
        if otra_id is not None:
            await _reportar(
                session,
                OBJETIVO_OBRA,
                obra_id,
                PREFIJO_DUPLICADO,
                f"obra {otra_id}",
            )

    analisis = await proveedor.analizar_imagen(reducido, CONTENT_TYPE_ANALISIS)
    if analisis.bloqueado:
        # Sin descripcion no hay estilo que vectorizar: moderar_medio ya marca la imagen
        return
    texto = f"Estilos: {', '.join(analisis.estilos)}. {analisis.descripcion_estilo}"
    vector = await proveedor.vectorizar(texto)

    async with sesiones.begin() as session:
        obra = await session.get(Obra, obra_id)
        if obra is None or obra.deleted_at is not None:
            return
        obra.style_embedding = vector


# Obras similares


async def obras_similares(
    session: AsyncSession, obra_id: uuid.UUID, limite: int
) -> list[ObraDetalle]:
    """Obras de otros artistas ordenadas por distancia coseno de su estilo. Sin
    vector en la obra no hay con que comparar y la lista va vacia."""
    origen = (
        await session.execute(
            select(Obra.artista_id, Obra.style_embedding.is_not(None)).where(
                Obra.id == obra_id,
                Obra.deleted_at.is_(None),
                perfil_activo(Obra.artista_id),
            )
        )
    ).first()
    if origen is None:
        raise ResourceNotFound("Obra no encontrada")
    artista_id, tiene_vector = origen
    if not tiene_vector:
        return []

    referencia = (
        select(Obra.style_embedding).where(Obra.id == obra_id).scalar_subquery()
    )
    filas = (
        await session.execute(
            select(Obra, Profile.handle)
            .join(Profile, Profile.id == Obra.artista_id)
            .where(
                Obra.id != obra_id,
                Obra.artista_id != artista_id,
                Obra.deleted_at.is_(None),
                perfil_activo(Obra.artista_id),
                Obra.style_embedding.is_not(None),
            )
            .order_by(Obra.style_embedding.cosine_distance(referencia), Obra.id)
            .limit(limite)
        )
    ).all()
    por_obra = await medios_de_obras(session, [obra.id for obra, _ in filas])
    return [
        ObraDetalle(obra=obra, artista_handle=handle, medios=por_obra.get(obra.id, []))
        for obra, handle in filas
    ]
