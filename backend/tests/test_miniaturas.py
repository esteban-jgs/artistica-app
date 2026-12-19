"""Miniaturas contra una base migrada, con el almacenamiento falso: ninguna
prueba llama a la red. Cada prueba termina en rollback."""

import uuid
from datetime import UTC, datetime
from io import BytesIO

import pytest
from PIL import Image
from sqlalchemy import func, select

from src.core.config import settings
from src.models import Job, MediaAsset, Profile, RolPerfil
from src.services import medios as servicio
from src.workers.handlers.thumbnails import handle_generate_thumbnail

API = settings.API_V1_STR
BUCKET = settings.BUCKET_MEDIOS
BUCKET_PRIVADO = settings.BUCKET_ENTREGABLES
WEBP = "image/webp"


@pytest.fixture
def cliente(async_client, sesion_api, almacenamiento_falso):  # noqa: ARG001  por su efecto
    return async_client


@pytest.fixture
def subidas(almacenamiento_falso, monkeypatch) -> list[tuple[str, str]]:
    """Cada `subir` que llega al almacenamiento, como (bucket, ruta)."""
    registradas: list[tuple[str, str]] = []
    original = almacenamiento_falso.subir

    async def _subir(bucket, ruta, contenido, content_type):
        registradas.append((bucket, ruta))
        await original(bucket, ruta, contenido, content_type)

    monkeypatch.setattr(almacenamiento_falso, "subir", _subir)
    return registradas


# Ayudas


async def _perfil(sesion_api) -> Profile:
    perfil = Profile(
        id=uuid.uuid4(),
        handle=f"u{uuid.uuid4().hex[:12]}",
        nombre="Ana",
        rol=RolPerfil.ARTISTA,
    )
    sesion_api.add(perfil)
    await sesion_api.flush()
    return perfil


def _imagen(ancho=2000, alto=1000, formato="PNG", modo="RGB") -> bytes:
    salida = BytesIO()
    Image.new(modo, (ancho, alto), "red" if modo == "RGB" else (255, 0, 0, 0)).save(
        salida, format=formato
    )
    return salida.getvalue()


async def _medio(
    sesion_api, almacen, propietario, contenido, *, bucket=BUCKET
) -> MediaAsset:
    medio_id = uuid.uuid4()
    ruta = f"{propietario.id}/{medio_id}.webp"
    medio = MediaAsset(
        id=medio_id,
        propietario_id=propietario.id,
        tipo="imagen",
        storage_path=ruta,
        bucket=bucket,
        content_type=WEBP,
        tamano_bytes=len(contenido),
        subido_en=datetime.now(UTC),
    )
    sesion_api.add(medio)
    await sesion_api.flush()
    await almacen.subir(bucket, ruta, contenido, WEBP)
    return medio


async def _recargar(sesion_api, medio_id) -> MediaAsset:
    return await sesion_api.get(MediaAsset, medio_id, populate_existing=True)


async def _generar(medio_id, sesiones_prueba, almacen):
    await servicio.generar_miniatura(
        medio_id, sesiones=sesiones_prueba, almacenamiento=almacen
    )


async def _jobs(sesion_api, medio_id) -> set[str]:
    stmt = select(Job.type).where(Job.payload["medio_id"].astext == str(medio_id))
    return set((await sesion_api.execute(stmt)).scalars())


# Dominio


def test_01_ruta_de_miniatura():
    assert servicio.ruta_de_miniatura("a/b/foto.webp") == "a/b/foto_min.jpg"
    assert servicio.ruta_de_miniatura("a.b/foto.final.png") == "a.b/foto.final_min.jpg"
    assert (
        servicio.ruta_de_miniatura("a.b/sin_extension") == "a.b/sin_extension_min.jpg"
    )


# Generar


async def test_02_una_imagen_apaisada_deja_su_miniatura(
    cliente, sesion_api, autenticar_como, almacenamiento_falso, sesiones_prueba
):
    artista = await _perfil(sesion_api)
    autenticar_como(artista.id)
    medio = await _medio(sesion_api, almacenamiento_falso, artista, _imagen(2000, 1000))

    await _generar(medio.id, sesiones_prueba, almacenamiento_falso)

    medio = await _recargar(sesion_api, medio.id)
    esperada = medio.storage_path.removesuffix(".webp") + "_min.jpg"
    assert medio.thumbnail_path == esperada
    descargada = await almacenamiento_falso.descargar(BUCKET, esperada)
    miniatura = Image.open(BytesIO(descargada))
    assert miniatura.format == "JPEG"
    assert miniatura.size == (480, 240)

    r = await cliente.get(f"{API}/medios/{medio.id}")
    assert r.status_code == 200
    assert r.json()["miniatura_url"] == almacenamiento_falso.url_publica(
        BUCKET, esperada
    )


async def test_03_una_imagen_chica_no_se_agranda(
    sesion_api, almacenamiento_falso, sesiones_prueba
):
    artista = await _perfil(sesion_api)
    medio = await _medio(sesion_api, almacenamiento_falso, artista, _imagen(100, 50))

    await _generar(medio.id, sesiones_prueba, almacenamiento_falso)

    medio = await _recargar(sesion_api, medio.id)
    miniatura = Image.open(
        BytesIO(await almacenamiento_falso.descargar(BUCKET, medio.thumbnail_path))
    )
    assert miniatura.size == (100, 50)


async def test_04_la_transparencia_queda_blanca(
    sesion_api, almacenamiento_falso, sesiones_prueba
):
    artista = await _perfil(sesion_api)
    contenido = _imagen(600, 600, formato="PNG", modo="RGBA")
    medio = await _medio(sesion_api, almacenamiento_falso, artista, contenido)

    await _generar(medio.id, sesiones_prueba, almacenamiento_falso)

    medio = await _recargar(sesion_api, medio.id)
    miniatura = Image.open(
        BytesIO(await almacenamiento_falso.descargar(BUCKET, medio.thumbnail_path))
    )
    assert miniatura.mode == "RGB"
    r, g, b = miniatura.getpixel((10, 10))
    assert min(r, g, b) > 240


async def test_05_correrla_dos_veces_no_sube_dos_veces(
    sesion_api, almacenamiento_falso, sesiones_prueba, subidas
):
    artista = await _perfil(sesion_api)
    medio = await _medio(sesion_api, almacenamiento_falso, artista, _imagen())
    subidas.clear()

    await _generar(medio.id, sesiones_prueba, almacenamiento_falso)
    await _generar(medio.id, sesiones_prueba, almacenamiento_falso)

    assert len(subidas) == 1


async def test_06_un_archivo_privado_no_tiene_miniatura(
    sesion_api, almacenamiento_falso, sesiones_prueba, subidas
):
    artista = await _perfil(sesion_api)
    privado = await _medio(
        sesion_api, almacenamiento_falso, artista, _imagen(), bucket=BUCKET_PRIVADO
    )
    subidas.clear()

    await _generar(privado.id, sesiones_prueba, almacenamiento_falso)

    assert subidas == []
    assert (await _recargar(sesion_api, privado.id)).thumbnail_path is None


async def test_07_confirmar_solo_encola_la_miniatura_de_un_medio_publico(
    sesion_api, almacenamiento_falso
):
    artista = await _perfil(sesion_api)
    creados = {}
    for bucket in (BUCKET, BUCKET_PRIVADO):
        medio, subida = await servicio.solicitar_subida(
            sesion_api,
            almacenamiento_falso,
            artista,
            WEBP,
            10,
            maximo_pendientes=20,
            bucket=bucket,
        )
        almacenamiento_falso.simular_subida(bucket, subida.ruta, b"contenido", WEBP)
        await servicio.confirmar_subida(
            sesion_api,
            almacenamiento_falso,
            artista.id,
            medio.id,
            maximo_bytes=10_000,
        )
        creados[bucket] = medio.id

    assert "generate_thumbnail" in await _jobs(sesion_api, creados[BUCKET])
    assert await _jobs(sesion_api, creados[BUCKET_PRIVADO]) == set()
    total = select(func.count(Job.id)).where(
        Job.type == "generate_thumbnail",
        Job.payload["medio_id"].astext == str(creados[BUCKET_PRIVADO]),
    )
    assert (await sesion_api.execute(total)).scalar_one() == 0


async def test_08_un_medio_inexistente_o_borrado_termina_sin_subir(
    sesion_api, almacenamiento_falso, sesiones_prueba, subidas
):
    artista = await _perfil(sesion_api)
    borrado = await _medio(sesion_api, almacenamiento_falso, artista, _imagen())
    borrado.deleted_at = datetime.now(UTC)
    await sesion_api.flush()
    subidas.clear()

    await _generar(uuid.uuid4(), sesiones_prueba, almacenamiento_falso)
    await _generar(borrado.id, sesiones_prueba, almacenamiento_falso)

    assert subidas == []


async def test_09_un_archivo_ilegible_levanta_error_y_no_toca_el_medio(
    sesion_api, almacenamiento_falso, sesiones_prueba, subidas
):
    artista = await _perfil(sesion_api)
    medio = await _medio(
        sesion_api, almacenamiento_falso, artista, b"esto no es una imagen"
    )
    subidas.clear()

    with pytest.raises(servicio.ImagenIlegible):
        await _generar(medio.id, sesiones_prueba, almacenamiento_falso)

    assert subidas == []
    assert (await _recargar(sesion_api, medio.id)).thumbnail_path is None


async def test_10_si_el_medio_se_borra_a_mitad_no_queda_la_miniatura(
    sesion_api, almacenamiento_falso, sesiones_prueba, monkeypatch
):
    artista = await _perfil(sesion_api)
    medio = await _medio(sesion_api, almacenamiento_falso, artista, _imagen())
    ruta_min = servicio.ruta_de_miniatura(medio.storage_path)
    subir = almacenamiento_falso.subir

    async def _subir_y_borrar(bucket, ruta, contenido, content_type):
        await subir(bucket, ruta, contenido, content_type)
        fila = await sesion_api.get(MediaAsset, medio.id)
        fila.deleted_at = datetime.now(UTC)
        await sesion_api.flush()

    monkeypatch.setattr(almacenamiento_falso, "subir", _subir_y_borrar)
    await _generar(medio.id, sesiones_prueba, almacenamiento_falso)

    assert not almacenamiento_falso.existe(BUCKET, ruta_min)
    assert (await _recargar(sesion_api, medio.id)).thumbnail_path is None


async def test_11_el_handler_llama_a_generar_miniatura(monkeypatch):
    recibidos = []

    async def _falsa(medio_id):
        recibidos.append(medio_id)

    monkeypatch.setattr("src.workers.handlers.thumbnails.generar_miniatura", _falsa)
    medio_id = uuid.uuid4()
    await handle_generate_thumbnail({"medio_id": str(medio_id)})
    assert recibidos == [medio_id]
