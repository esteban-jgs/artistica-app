"""Analisis de imagenes con IA contra una base migrada. Usa el almacenamiento y la
IA falsos: ninguna prueba llama a la red. Cada prueba termina en rollback."""

import random
import uuid
from datetime import UTC, datetime
from io import BytesIO

import pytest
from PIL import Image
from sqlalchemy import func, select

from src.core.config import settings
from src.ia.contrato import DIMENSIONES_VECTOR, ErrorIA
from src.ia.falsa import ProveedorIAFalso
from src.models import (
    EstadoMedia,
    EstadoObra,
    Job,
    MediaAsset,
    Obra,
    Profile,
    Publicacion,
    Reporte,
    RolPerfil,
)
from src.services import analisis
from src.services.medios import confirmar_subida, solicitar_subida
from src.storage import AlmacenamientoFalso

API = settings.API_V1_STR
BUCKET = settings.BUCKET_MEDIOS
BUCKET_PRIVADO = settings.BUCKET_ENTREGABLES
WEBP = "image/webp"


@pytest.fixture
def cliente(async_client, sesion_api, almacenamiento_falso):  # noqa: ARG001  por su efecto
    return async_client


@pytest.fixture
def almacen() -> AlmacenamientoFalso:
    return AlmacenamientoFalso()


@pytest.fixture
def marcas_en_bytes(monkeypatch):
    """Con la reduccion real, Pillow reencodea la imagen y las marcas del falso
    se pierden: aca el contenido pasa tal cual, con un hash fijo."""

    async def _sin_reducir(contenido: bytes) -> tuple[bytes, str]:
        return contenido, "0" * 16

    monkeypatch.setattr(analisis, "preparar_imagen", _sin_reducir)


class ProveedorQueNoDebeLlamarse:
    async def analizar_imagen(self, contenido, content_type):  # noqa: ARG002
        raise AssertionError("No se le manda nada a la IA")

    async def vectorizar(self, texto):  # noqa: ARG002
        raise AssertionError("No se le manda nada a la IA")


class ProveedorSaturado(ProveedorIAFalso):
    """Responde como el nivel gratuito de Gemini al pasarse de cuota."""

    async def analizar_imagen(self, contenido, content_type):  # noqa: ARG002
        raise ErrorIA("Gemini respondio 429", reintentable=True)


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


def _imagen(semilla: int = 1) -> bytes:
    """Un PNG real con un degradado distinto por semilla."""
    lienzo = Image.new("RGB", (64, 48))
    lienzo.putdata(
        [
            ((x * 4 * semilla) % 256, (y * 5 + semilla * 30) % 256, (x * y) % 256)
            for y in range(48)
            for x in range(64)
        ]
    )
    salida = BytesIO()
    lienzo.save(salida, format="PNG")
    return salida.getvalue()


async def _medio(
    sesion_api,
    almacen,
    propietario,
    contenido: bytes,
    *,
    bucket=BUCKET,
    obra_id=None,
    orden=None,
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
        estado=EstadoMedia.PENDIENTE,
        subido_en=datetime.now(UTC),
        obra_id=obra_id,
        orden=orden,
    )
    sesion_api.add(medio)
    await sesion_api.flush()
    await almacen.subir(bucket, ruta, contenido, WEBP)
    return medio


async def _obra(sesion_api, artista, *, titulo="Colibri") -> Obra:
    obra = Obra(
        id=uuid.uuid4(),
        artista_id=artista.id,
        titulo=titulo,
        estado=EstadoObra.EXHIBICION,
    )
    sesion_api.add(obra)
    await sesion_api.flush()
    return obra


async def _obra_con_imagen(sesion_api, almacen, artista, contenido: bytes) -> Obra:
    obra = await _obra(sesion_api, artista)
    await _medio(sesion_api, almacen, artista, contenido, obra_id=obra.id, orden=0)
    return obra


async def _reportes(sesion_api, objetivo_id) -> list[Reporte]:
    stmt = select(Reporte).where(Reporte.objetivo_id == objetivo_id)
    return list((await sesion_api.execute(stmt)).scalars())


async def _recargar(sesion_api, modelo, id_):
    return await sesion_api.get(modelo, id_, populate_existing=True)


async def _moderar(medio, sesiones_prueba, almacen, proveedor=None):
    await analisis.moderar_medio(
        medio.id,
        sesiones=sesiones_prueba,
        almacenamiento=almacen,
        proveedor=proveedor or ProveedorIAFalso(),
    )


async def _analizar(obra, sesiones_prueba, almacen, proveedor=None):
    await analisis.analizar_obra(
        obra.id,
        sesiones=sesiones_prueba,
        almacenamiento=almacen,
        proveedor=proveedor or ProveedorIAFalso(),
    )


def _vector(*valores: float) -> list[float]:
    """Un vector de 1536 valores con estos al inicio y ceros despues."""
    return [*valores, *([0.0] * (DIMENSIONES_VECTOR - len(valores)))]


# Imagen


async def test_01_la_imagen_se_reduce_y_el_hash_es_estable():
    grande = Image.new("RGB", (3000, 2000), "red")
    salida = BytesIO()
    grande.save(salida, format="PNG")

    reducido, hash_perceptual = await analisis.preparar_imagen(salida.getvalue())

    con_lado_mayor = Image.open(BytesIO(reducido))
    assert max(con_lado_mayor.size) == settings.IMAGEN_ANALISIS_LADO_MAXIMO
    assert con_lado_mayor.format == "JPEG"
    assert len(hash_perceptual) == 16
    int(hash_perceptual, 16)
    assert (await analisis.preparar_imagen(salida.getvalue()))[1] == hash_perceptual


# moderar_medio


@pytest.mark.usefixtures("marcas_en_bytes")
async def test_02_una_imagen_sensible_crea_un_reporte_y_el_job_no_lo_duplica(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    medio = await _medio(sesion_api, almacen, artista, b"x falso_sensible x")

    await _moderar(medio, sesiones_prueba, almacen)
    await _moderar(medio, sesiones_prueba, almacen)

    (reporte,) = await _reportes(sesion_api, medio.id)
    assert reporte.objetivo_tipo == "medio"
    assert reporte.reportante_id is None
    assert reporte.motivo.startswith("ia_contenido_sensible: ")
    assert (await _recargar(sesion_api, MediaAsset, medio.id)).estado == (
        EstadoMedia.PROCESADO
    )


@pytest.mark.usefixtures("marcas_en_bytes")
async def test_03_una_senal_de_ia_crea_el_reporte_de_posible_generada(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    medio = await _medio(sesion_api, almacen, artista, b"x falso_ia x")

    await _moderar(medio, sesiones_prueba, almacen)

    (reporte,) = await _reportes(sesion_api, medio.id)
    assert reporte.motivo.startswith("ia_posible_generada: ")


@pytest.mark.usefixtures("marcas_en_bytes")
async def test_04_una_imagen_bloqueada_por_el_proveedor_se_reporta_como_sensible(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    medio = await _medio(sesion_api, almacen, artista, b"x falso_bloqueado x")

    await _moderar(medio, sesiones_prueba, almacen)

    (reporte,) = await _reportes(sesion_api, medio.id)
    assert reporte.motivo.startswith("ia_contenido_sensible: ")


async def test_05_una_imagen_limpia_no_crea_reportes_y_queda_procesada(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    medio = await _medio(sesion_api, almacen, artista, _imagen())

    await _moderar(medio, sesiones_prueba, almacen)

    assert await _reportes(sesion_api, medio.id) == []
    assert (await _recargar(sesion_api, MediaAsset, medio.id)).estado == (
        EstadoMedia.PROCESADO
    )


async def test_06_un_medio_del_bucket_privado_ni_se_analiza_ni_se_encola(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    medio = await _medio(sesion_api, almacen, artista, _imagen(), bucket=BUCKET_PRIVADO)

    # No llega a la IA: si llegara, el proveedor levanta
    await _moderar(medio, sesiones_prueba, almacen, ProveedorQueNoDebeLlamarse())
    assert await _reportes(sesion_api, medio.id) == []
    assert (await _recargar(sesion_api, MediaAsset, medio.id)).estado == (
        EstadoMedia.PENDIENTE
    )

    # Tampoco se encola al confirmar la subida, ni siquiera la miniatura (DT27)
    privado, subida = await solicitar_subida(
        sesion_api,
        almacen,
        artista,
        WEBP,
        10,
        maximo_pendientes=20,
        bucket=BUCKET_PRIVADO,
    )
    almacen.simular_subida(BUCKET_PRIVADO, subida.ruta, b"contenido", WEBP)
    await confirmar_subida(
        sesion_api, almacen, artista.id, privado.id, maximo_bytes=10_000
    )
    publico, subida = await solicitar_subida(
        sesion_api, almacen, artista, WEBP, 10, maximo_pendientes=20, bucket=BUCKET
    )
    almacen.simular_subida(BUCKET, subida.ruta, b"contenido", WEBP)
    await confirmar_subida(
        sesion_api, almacen, artista.id, publico.id, maximo_bytes=10_000
    )

    stmt = select(Job.type, Job.payload["medio_id"].astext).where(
        Job.type.in_(("moderar_medio", "generate_thumbnail")),
        Job.payload["medio_id"].astext.in_((str(privado.id), str(publico.id))),
    )
    encolados = {tuple(fila) for fila in (await sesion_api.execute(stmt)).all()}
    assert encolados == {
        ("generate_thumbnail", str(publico.id)),
        ("moderar_medio", str(publico.id)),
    }


async def test_07_un_medio_borrado_o_inexistente_se_ignora(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    medio = await _medio(sesion_api, almacen, artista, _imagen())
    medio.deleted_at = datetime.now(UTC)
    await sesion_api.flush()

    await _moderar(medio, sesiones_prueba, almacen, ProveedorQueNoDebeLlamarse())
    await analisis.moderar_medio(
        uuid.uuid4(),
        sesiones=sesiones_prueba,
        almacenamiento=almacen,
        proveedor=ProveedorQueNoDebeLlamarse(),
    )

    assert await _reportes(sesion_api, medio.id) == []


async def test_08_si_la_ia_se_satura_el_error_sube_para_que_el_worker_reintente(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    medio = await _medio(sesion_api, almacen, artista, _imagen())

    with pytest.raises(ErrorIA) as excinfo:
        await _moderar(medio, sesiones_prueba, almacen, ProveedorSaturado())

    assert excinfo.value.reintentable is True
    assert (await _recargar(sesion_api, MediaAsset, medio.id)).estado == (
        EstadoMedia.PENDIENTE
    )


# analizar_obra


async def test_09_analizar_obra_guarda_el_hash_y_el_vector(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    obra = await _obra_con_imagen(sesion_api, almacen, artista, _imagen())

    await _analizar(obra, sesiones_prueba, almacen)

    obra = await _recargar(sesion_api, Obra, obra.id)
    assert len(obra.hash_imagen) == 16
    esperado = await ProveedorIAFalso().vectorizar(
        "Estilos: falso. Descripcion de estilo falsa"
    )
    guardado = list(obra.style_embedding)
    assert len(guardado) == DIMENSIONES_VECTOR
    assert guardado == pytest.approx(esperado, abs=1e-5)


async def test_10_una_obra_sin_medios_no_se_analiza(
    sesion_api, sesiones_prueba, almacen
):
    obra = await _obra(sesion_api, await _perfil(sesion_api))

    await _analizar(obra, sesiones_prueba, almacen, ProveedorQueNoDebeLlamarse())

    obra = await _recargar(sesion_api, Obra, obra.id)
    assert obra.hash_imagen is None
    assert obra.style_embedding is None


async def test_11_el_mismo_archivo_en_dos_artistas_crea_posible_duplicado(
    sesion_api, sesiones_prueba, almacen
):
    primera, segunda = await _perfil(sesion_api), await _perfil(sesion_api)
    contenido = _imagen(3)
    original = await _obra_con_imagen(sesion_api, almacen, primera, contenido)
    copia = await _obra_con_imagen(sesion_api, almacen, segunda, contenido)

    await _analizar(original, sesiones_prueba, almacen)
    assert await _reportes(sesion_api, original.id) == []
    await _analizar(copia, sesiones_prueba, almacen)
    await _analizar(copia, sesiones_prueba, almacen)

    (reporte,) = await _reportes(sesion_api, copia.id)
    assert reporte.objetivo_tipo == "obra"
    assert reporte.reportante_id is None
    assert reporte.motivo == f"posible_duplicado: obra {original.id}"


async def test_12_el_mismo_archivo_en_dos_obras_del_mismo_artista_no_es_duplicado(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    contenido = _imagen(4)
    una = await _obra_con_imagen(sesion_api, almacen, artista, contenido)
    otra = await _obra_con_imagen(sesion_api, almacen, artista, contenido)

    await _analizar(una, sesiones_prueba, almacen)
    await _analizar(otra, sesiones_prueba, almacen)

    assert await _reportes(sesion_api, una.id) == []
    assert await _reportes(sesion_api, otra.id) == []


async def test_13_una_obra_borrada_de_otro_artista_no_cuenta_como_original(
    sesion_api, sesiones_prueba, almacen
):
    primera, segunda = await _perfil(sesion_api), await _perfil(sesion_api)
    contenido = _imagen(5)
    borrada = await _obra_con_imagen(sesion_api, almacen, primera, contenido)
    copia = await _obra_con_imagen(sesion_api, almacen, segunda, contenido)
    await _analizar(borrada, sesiones_prueba, almacen)
    borrada = await _recargar(sesion_api, Obra, borrada.id)
    borrada.deleted_at = datetime.now(UTC)
    await sesion_api.flush()

    await _analizar(copia, sesiones_prueba, almacen)

    assert await _reportes(sesion_api, copia.id) == []


async def test_14_el_hash_se_guarda_aunque_la_ia_falle(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    obra = await _obra_con_imagen(sesion_api, almacen, artista, _imagen(6))

    with pytest.raises(ErrorIA):
        await _analizar(obra, sesiones_prueba, almacen, ProveedorSaturado())

    obra = await _recargar(sesion_api, Obra, obra.id)
    assert len(obra.hash_imagen) == 16
    assert obra.style_embedding is None


@pytest.mark.usefixtures("marcas_en_bytes")
async def test_15_ningun_analisis_cambia_el_estado_de_una_obra_ni_de_una_publicacion(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    obra = await _obra(sesion_api, artista)
    medio = await _medio(
        sesion_api,
        almacen,
        artista,
        b"falso_sensible falso_ia",
        obra_id=obra.id,
        orden=0,
    )
    publicacion = Publicacion(
        id=uuid.uuid4(), artista_id=artista.id, texto="Mi obra nueva", obra_id=obra.id
    )
    sesion_api.add(publicacion)
    await sesion_api.flush()

    await _moderar(medio, sesiones_prueba, almacen)
    await _analizar(obra, sesiones_prueba, almacen)

    obra = await _recargar(sesion_api, Obra, obra.id)
    publicacion = await _recargar(sesion_api, Publicacion, publicacion.id)
    assert obra.estado == EstadoObra.EXHIBICION
    assert obra.deleted_at is None
    assert publicacion.deleted_at is None
    assert publicacion.texto == "Mi obra nueva"
    assert (await _recargar(sesion_api, MediaAsset, medio.id)).deleted_at is None


async def test_16_crear_una_obra_encola_su_analisis(
    cliente, sesion_api, autenticar_como
):
    artista = await _perfil(sesion_api)
    autenticar_como(artista.id)
    almacen_api = AlmacenamientoFalso()
    medio = await _medio(sesion_api, almacen_api, artista, b"contenido")

    r = await cliente.post(
        f"{API}/obras", json={"titulo": "Colibri", "medios": [str(medio.id)]}
    )

    assert r.status_code == 201, r.text
    stmt = select(func.count(Job.id)).where(
        Job.type == "analizar_obra", Job.payload["obra_id"].astext == r.json()["id"]
    )
    assert (await sesion_api.execute(stmt)).scalar_one() == 1


# obras_similares


async def test_17_similares_ordena_por_cercania_y_excluye_la_propia_y_las_del_mismo_artista(
    cliente, sesion_api
):
    yo, otro = await _perfil(sesion_api), await _perfil(sesion_api)
    consultada = await _obra(sesion_api, yo, titulo="Consultada")
    propia = await _obra(sesion_api, yo, titulo="Del mismo artista")
    cercana = await _obra(sesion_api, otro, titulo="Cercana")
    lejana = await _obra(sesion_api, otro, titulo="Lejana")
    sin_vector = await _obra(sesion_api, otro, titulo="Sin vector")
    borrada = await _obra(sesion_api, otro, titulo="Borrada")
    consultada.style_embedding = _vector(1.0, 0.0)
    propia.style_embedding = _vector(1.0, 0.0)
    cercana.style_embedding = _vector(1.0, 0.1)
    lejana.style_embedding = _vector(0.2, 1.0)
    borrada.style_embedding = _vector(1.0, 0.0)
    borrada.deleted_at = datetime.now(UTC)
    await sesion_api.flush()

    r = await cliente.get(f"{API}/obras/{consultada.id}/similares")

    assert r.status_code == 200, r.text
    ids = [o["id"] for o in r.json()]
    assert ids == [str(cercana.id), str(lejana.id)]
    assert str(sin_vector.id) not in ids

    r = await cliente.get(f"{API}/obras/{consultada.id}/similares?limite=1")
    assert [o["id"] for o in r.json()] == [str(cercana.id)]


async def test_18_similares_de_una_obra_sin_vector_es_una_lista_vacia(
    cliente, sesion_api
):
    yo, otro = await _perfil(sesion_api), await _perfil(sesion_api)
    consultada = await _obra(sesion_api, yo)
    ajena = await _obra(sesion_api, otro)
    ajena.style_embedding = _vector(1.0)
    await sesion_api.flush()

    r = await cliente.get(f"{API}/obras/{consultada.id}/similares")

    assert r.status_code == 200
    assert r.json() == []


async def test_19_similares_valida_el_limite_y_responde_404_si_no_existe(
    cliente, sesion_api
):
    obra = await _obra(sesion_api, await _perfil(sesion_api))

    assert (
        await cliente.get(f"{API}/obras/{uuid.uuid4()}/similares")
    ).status_code == 404
    assert (
        await cliente.get(f"{API}/obras/{obra.id}/similares?limite=0")
    ).status_code == 422
    assert (
        await cliente.get(f"{API}/obras/{obra.id}/similares?limite=21")
    ).status_code == 422
    assert (
        await cliente.get(f"{API}/obras/{obra.id}/similares?limite=20")
    ).status_code == 200


# Copias parecidas (lote 18)


def _copia_achicada(contenido: bytes) -> bytes:
    """La misma imagen a la mitad y recomprimida en JPEG."""
    original = Image.open(BytesIO(contenido))
    chica = original.resize((original.width // 2, original.height // 2))
    salida = BytesIO()
    chica.save(salida, format="JPEG", quality=60)
    return salida.getvalue()


def _imagen_con_bloques(semilla: int) -> bytes:
    """Una imagen con estructura propia: el dHash de dos semillas distintas difiere."""
    generador = random.Random(semilla)  # noqa: S311  datos de prueba
    lienzo = Image.new("L", (36, 32))
    lienzo.putdata([generador.randrange(256) for _ in range(36 * 32)])
    grande = lienzo.resize((576, 512), Image.Resampling.BICUBIC).convert("RGB")
    salida = BytesIO()
    grande.save(salida, format="PNG")
    return salida.getvalue()


async def test_20_una_copia_achicada_y_recomprimida_es_posible_duplicado(
    sesion_api, sesiones_prueba, almacen
):
    primera, segunda = await _perfil(sesion_api), await _perfil(sesion_api)
    contenido = _imagen_con_bloques(7)
    original = await _obra_con_imagen(sesion_api, almacen, primera, contenido)
    copia = await _obra_con_imagen(
        sesion_api, almacen, segunda, _copia_achicada(contenido)
    )

    await _analizar(original, sesiones_prueba, almacen)
    await _analizar(copia, sesiones_prueba, almacen)

    original = await _recargar(sesion_api, Obra, original.id)
    copia = await _recargar(sesion_api, Obra, copia.id)
    # No son iguales, pero casi: antes de este lote la copia se escapaba
    distancia = bin(int(original.hash_imagen, 16) ^ int(copia.hash_imagen, 16)).count(
        "1"
    )
    assert 0 < distancia <= settings.UMBRAL_HASH_DUPLICADO
    (reporte,) = await _reportes(sesion_api, copia.id)
    assert reporte.motivo == f"posible_duplicado: obra {original.id}"


async def test_21_dos_imagenes_distintas_no_son_duplicado(
    sesion_api, sesiones_prueba, almacen
):
    primera, segunda = await _perfil(sesion_api), await _perfil(sesion_api)
    una = await _obra_con_imagen(sesion_api, almacen, primera, _imagen_con_bloques(7))
    otra = await _obra_con_imagen(sesion_api, almacen, segunda, _imagen_con_bloques(2))

    await _analizar(una, sesiones_prueba, almacen)
    await _analizar(otra, sesiones_prueba, almacen)

    assert await _reportes(sesion_api, otra.id) == []


async def test_22_la_copia_achicada_del_mismo_artista_no_es_duplicado(
    sesion_api, sesiones_prueba, almacen
):
    artista = await _perfil(sesion_api)
    contenido = _imagen_con_bloques(7)
    una = await _obra_con_imagen(sesion_api, almacen, artista, contenido)
    otra = await _obra_con_imagen(
        sesion_api, almacen, artista, _copia_achicada(contenido)
    )

    await _analizar(una, sesiones_prueba, almacen)
    await _analizar(otra, sesiones_prueba, almacen)

    assert await _reportes(sesion_api, otra.id) == []


async def test_23_entre_varias_copias_se_elige_la_mas_cercana(
    sesion_api, sesiones_prueba, almacen
):
    a = await _perfil(sesion_api)
    b = await _perfil(sesion_api)
    c = await _perfil(sesion_api)
    contenido = _imagen_con_bloques(7)
    lejana = await _obra_con_imagen(sesion_api, almacen, a, _copia_achicada(contenido))
    exacta = await _obra_con_imagen(sesion_api, almacen, b, contenido)
    nueva = await _obra_con_imagen(sesion_api, almacen, c, contenido)
    # La lejana es mas vieja, pero la exacta esta a distancia cero
    lejana.created_at = datetime(2020, 1, 1, tzinfo=UTC)
    await sesion_api.flush()

    await _analizar(lejana, sesiones_prueba, almacen)
    await _analizar(exacta, sesiones_prueba, almacen)
    await _analizar(nueva, sesiones_prueba, almacen)

    motivos = [r.motivo for r in await _reportes(sesion_api, nueva.id)]
    assert motivos == [f"posible_duplicado: obra {exacta.id}"]
