"""Foto de perfil: poner, cambiar y quitar, y que salga en toda respuesta que
muestra a una persona. Cada prueba termina en rollback."""

import uuid
from datetime import UTC, datetime
from decimal import Decimal

import pytest
from sqlalchemy import select

from src.core.config import settings
from src.models import (
    Comentario,
    EstadoMedia,
    EstadoObra,
    Job,
    MediaAsset,
    Obra,
    Profile,
    Publicacion,
    RolPerfil,
)
from src.storage import obtener_almacenamiento

API = settings.API_V1_STR
WEBP = "image/webp"


@pytest.fixture
def cliente(async_client, sesion_api, almacenamiento_falso):  # noqa: ARG001  por su efecto
    """Cliente HTTP con la base y el almacenamiento de prueba ya puestos."""
    return async_client


# Ayudas


async def _perfil(sesion_api, rol=RolPerfil.PUBLICO) -> Profile:
    perfil = Profile(
        id=uuid.uuid4(), handle=f"u{uuid.uuid4().hex[:12]}", nombre="Ana", rol=rol
    )
    sesion_api.add(perfil)
    await sesion_api.flush()
    return perfil


async def _publico(sesion_api, autenticar_como) -> Profile:
    perfil = await _perfil(sesion_api)
    autenticar_como(perfil.id)
    return perfil


async def _subir(cliente, almacenamiento) -> uuid.UUID:
    """Pide la subida, simula el PUT a Storage y confirma, como lo hace la app."""
    r = await cliente.post(
        f"{API}/medios", json={"content_type": WEBP, "tamano_bytes": 1000}
    )
    assert r.status_code == 201, r.text
    datos = r.json()
    almacenamiento.simular_subida(datos["bucket"], datos["ruta"], b"x" * 700, WEBP)
    r = await cliente.post(f"{API}/medios/{datos['medio_id']}/confirmar")
    assert r.status_code == 200, r.text
    return uuid.UUID(datos["medio_id"])


async def _pedir_sin_confirmar(cliente) -> uuid.UUID:
    r = await cliente.post(
        f"{API}/medios", json={"content_type": WEBP, "tamano_bytes": 1000}
    )
    assert r.status_code == 201, r.text
    return uuid.UUID(r.json()["medio_id"])


def _poner(cliente, medio_id):
    return cliente.put(f"{API}/perfiles/yo/foto", json={"medio_id": str(medio_id)})


async def _medio(sesion_api, medio_id) -> MediaAsset:
    return await sesion_api.get(MediaAsset, medio_id, populate_existing=True)


def _url(medio: MediaAsset) -> str:
    ruta = medio.thumbnail_path or medio.storage_path
    return obtener_almacenamiento().url_publica(medio.bucket, ruta)


# Poner, cambiar y quitar


async def test_01_un_publico_pone_su_foto(
    cliente, sesion_api, autenticar_como, almacenamiento_falso
):
    perfil = await _publico(sesion_api, autenticar_como)
    assert (await cliente.get(f"{API}/perfiles/yo")).json()["foto_url"] is None

    medio_id = await _subir(cliente, almacenamiento_falso)
    r = await _poner(cliente, medio_id)
    assert r.status_code == 200, r.text
    medio = await _medio(sesion_api, medio_id)
    assert r.json()["foto_url"] == _url(medio)
    assert (await sesion_api.get(Profile, perfil.id)).avatar_medio_id == medio_id

    r = await cliente.get(f"{API}/perfiles/yo")
    assert r.json()["foto_url"] == _url(medio)
    r = await cliente.get(f"{API}/perfiles/{perfil.handle}")
    assert r.status_code == 200
    assert r.json()["foto_url"] == _url(medio)


async def test_02_la_miniatura_gana_al_original(
    cliente, sesion_api, autenticar_como, almacenamiento_falso
):
    await _publico(sesion_api, autenticar_como)
    medio_id = await _subir(cliente, almacenamiento_falso)
    medio = await _medio(sesion_api, medio_id)
    assert (
        (await _poner(cliente, medio_id))
        .json()["foto_url"]
        .endswith(medio.storage_path)
    )

    medio.thumbnail_path = f"{medio.storage_path}.min.jpg"
    await sesion_api.flush()
    r = await cliente.get(f"{API}/perfiles/yo")
    assert r.json()["foto_url"].endswith(medio.thumbnail_path)


async def test_03_cambiar_elimina_la_anterior_y_quitar_deja_nulo(
    cliente, sesion_api, autenticar_como, almacenamiento_falso
):
    await _publico(sesion_api, autenticar_como)
    primera = await _subir(cliente, almacenamiento_falso)
    assert (await _poner(cliente, primera)).status_code == 200
    ruta_primera = (await _medio(sesion_api, primera)).storage_path

    segunda = await _subir(cliente, almacenamiento_falso)
    r = await _poner(cliente, segunda)
    assert r.status_code == 200, r.text
    anterior = await _medio(sesion_api, primera)
    assert anterior.deleted_at is not None
    assert not almacenamiento_falso.existe(settings.BUCKET_MEDIOS, ruta_primera)
    nuevo = await _medio(sesion_api, segunda)
    assert r.json()["foto_url"] == _url(nuevo)

    r = await cliente.delete(f"{API}/perfiles/yo/foto")
    assert r.status_code == 200, r.text
    assert r.json()["foto_url"] is None
    assert (await _medio(sesion_api, segunda)).deleted_at is not None
    assert (await cliente.get(f"{API}/perfiles/yo")).json()["foto_url"] is None


async def test_04_quitar_sin_foto_no_hace_nada(cliente, sesion_api, autenticar_como):
    await _publico(sesion_api, autenticar_como)
    r = await cliente.delete(f"{API}/perfiles/yo/foto")
    assert r.status_code == 200
    assert r.json()["foto_url"] is None


async def test_05_poner_la_misma_foto_es_idempotente(
    cliente, sesion_api, autenticar_como, almacenamiento_falso
):
    await _publico(sesion_api, autenticar_como)
    medio_id = await _subir(cliente, almacenamiento_falso)
    assert (await _poner(cliente, medio_id)).status_code == 200
    r = await _poner(cliente, medio_id)
    assert r.status_code == 200
    assert (await _medio(sesion_api, medio_id)).deleted_at is None
    assert r.json()["foto_url"] is not None


async def test_06_reponer_tras_retiro_de_moderacion(
    cliente, sesion_api, autenticar_como, almacenamiento_falso
):
    await _publico(sesion_api, autenticar_como)
    primera = await _subir(cliente, almacenamiento_falso)
    assert (await _poner(cliente, primera)).status_code == 200
    (await _medio(sesion_api, primera)).deleted_at = datetime.now(UTC)
    await sesion_api.flush()

    segunda = await _subir(cliente, almacenamiento_falso)
    r = await _poner(cliente, segunda)
    assert r.status_code == 200, r.text
    assert r.json()["foto_url"] == _url(await _medio(sesion_api, segunda))


# Medios que no sirven


async def test_07_medios_que_no_sirven(
    cliente, sesion_api, autenticar_como, almacenamiento_falso
):
    otro = await _perfil(sesion_api)
    autenticar_como(otro.id)
    ajeno = await _subir(cliente, almacenamiento_falso)

    yo = await _publico(sesion_api, autenticar_como)
    sin_confirmar = await _pedir_sin_confirmar(cliente)

    en_obra_id = await _subir(cliente, almacenamiento_falso)
    obra = Obra(
        artista_id=yo.id,
        titulo="Colibri",
        estado=EstadoObra.DISPONIBLE,
        precio=Decimal("15000.00"),
    )
    sesion_api.add(obra)
    await sesion_api.flush()
    (await _medio(sesion_api, en_obra_id)).obra_id = obra.id

    borrado = await _subir(cliente, almacenamiento_falso)
    (await _medio(sesion_api, borrado)).deleted_at = datetime.now(UTC)

    entregable = MediaAsset(
        id=uuid.uuid4(),
        propietario_id=yo.id,
        tipo="imagen",
        storage_path=f"{yo.id}/entrega.webp",
        bucket=settings.BUCKET_ENTREGABLES,
        content_type=WEBP,
        tamano_bytes=100,
        estado=EstadoMedia.PENDIENTE,
        subido_en=datetime.now(UTC),
    )
    sesion_api.add(entregable)
    await sesion_api.flush()

    for medio_id in (ajeno, sin_confirmar, en_obra_id, borrado, entregable.id):
        r = await _poner(cliente, medio_id)
        assert r.status_code == 422, (medio_id, r.status_code, r.text)
    assert (await sesion_api.get(Profile, yo.id)).avatar_medio_id is None

    r = await _poner(cliente, uuid.uuid4())
    assert r.status_code == 404


async def test_08_una_foto_de_perfil_no_va_a_una_obra(
    cliente, sesion_api, autenticar_como, almacenamiento_falso
):
    artista = await _perfil(sesion_api, rol=RolPerfil.ARTISTA)
    autenticar_como(artista.id)
    foto = await _subir(cliente, almacenamiento_falso)
    assert (await _poner(cliente, foto)).status_code == 200

    r = await cliente.post(
        f"{API}/obras", json={"titulo": "Colibri", "medios": [str(foto)]}
    )
    assert r.status_code in (409, 422), r.text
    obras = await sesion_api.execute(
        select(Obra.id).where(Obra.artista_id == artista.id)
    )
    assert obras.first() is None
    assert (await _medio(sesion_api, foto)).obra_id is None


# La foto en las demas respuestas


async def test_09_la_foto_sale_en_comentarios_y_publicaciones(
    cliente, sesion_api, autenticar_como, almacenamiento_falso
):
    artista = await _perfil(sesion_api, rol=RolPerfil.ARTISTA)
    publicacion = Publicacion(id=uuid.uuid4(), artista_id=artista.id, texto="Proceso")
    sesion_api.add(publicacion)
    await sesion_api.flush()

    autor = await _publico(sesion_api, autenticar_como)
    sesion_api.add(
        Comentario(
            id=uuid.uuid4(),
            publicacion_id=publicacion.id,
            profile_id=autor.id,
            texto="Que lindo",
        )
    )
    await sesion_api.flush()
    medio_id = await _subir(cliente, almacenamiento_falso)
    assert (await _poner(cliente, medio_id)).status_code == 200
    url_autor = _url(await _medio(sesion_api, medio_id))

    r = await cliente.get(f"{API}/publicaciones/{publicacion.id}/comentarios")
    assert r.status_code == 200, r.text
    assert r.json()["items"][0]["autor"]["foto_url"] == url_autor
    r = await cliente.get(f"{API}/publicaciones/{publicacion.id}")
    assert r.json()["artista"]["foto_url"] is None

    autenticar_como(artista.id)
    foto_artista = await _subir(cliente, almacenamiento_falso)
    assert (await _poner(cliente, foto_artista)).status_code == 200
    url_artista = _url(await _medio(sesion_api, foto_artista))
    r = await cliente.get(f"{API}/publicaciones/{publicacion.id}")
    assert r.json()["artista"]["foto_url"] == url_artista


async def test_10_moderacion_retira_la_foto(
    cliente, sesion_api, autenticar_como, almacenamiento_falso
):
    perfil = await _publico(sesion_api, autenticar_como)
    medio_id = await _subir(cliente, almacenamiento_falso)
    assert (await _poner(cliente, medio_id)).json()["foto_url"] is not None

    (await _medio(sesion_api, medio_id)).deleted_at = datetime.now(UTC)
    await sesion_api.flush()
    assert (await cliente.get(f"{API}/perfiles/yo")).json()["foto_url"] is None
    r = await cliente.get(f"{API}/perfiles/{perfil.handle}")
    assert r.json()["foto_url"] is None

    # Quitarla despues del retiro no falla: no hay nada que borrar en Storage
    r = await cliente.delete(f"{API}/perfiles/yo/foto")
    assert r.status_code == 200
    assert r.json()["foto_url"] is None


async def test_11_borrar_por_medios_la_foto_de_perfil_deja_el_avatar_nulo(
    cliente, sesion_api, autenticar_como, almacenamiento_falso
):
    perfil = await _publico(sesion_api, autenticar_como)
    medio_id = await _subir(cliente, almacenamiento_falso)
    assert (await _poner(cliente, medio_id)).json()["foto_url"] is not None

    r = await cliente.delete(f"{API}/medios/{medio_id}")
    assert r.status_code == 204, r.text

    assert (await _medio(sesion_api, medio_id)).deleted_at is not None
    perfil = await sesion_api.get(Profile, perfil.id, populate_existing=True)
    assert perfil.avatar_medio_id is None
    assert (await cliente.get(f"{API}/perfiles/yo")).json()["foto_url"] is None


async def test_12_los_trabajos_de_ia_de_un_medio_usan_los_intentos_de_ia(
    cliente, sesion_api, autenticar_como, almacenamiento_falso
):
    await _publico(sesion_api, autenticar_como)
    medio_id = await _subir(cliente, almacenamiento_falso)

    stmt = select(Job).where(Job.payload["medio_id"].as_string() == str(medio_id))
    trabajos = {t.type: t for t in (await sesion_api.execute(stmt)).scalars()}
    assert trabajos["moderar_medio"].max_attempts == 8
    # La miniatura sigue con el valor por defecto
    assert trabajos["generate_thumbnail"].max_attempts == 3
