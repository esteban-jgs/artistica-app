"""Limpieza de subidas que nunca se confirmaron (DT19), contra una base migrada.

Cada prueba termina en rollback. El servicio abre sus propias transacciones con
`sesiones_prueba`, que comparten la conexion de la prueba. El almacenamiento es
el falso.
"""

import logging
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from src.core.config import settings
from src.core.exceptions import ReglaDeNegocioViolada
from src.domain.politicas import PoliticasPedido
from src.models import (
    Entregable,
    EstadoMedia,
    EstadoPedido,
    MediaAsset,
    RolPerfil,
    TipoEntregable,
)
from src.payments.falsa import PasarelaFalsa
from src.services import medios
from src.storage import ErrorAlmacenamiento
from src.tareas import barrido
from src.tareas.barrido import Conteo, barrer
from tests.test_eliminar_cuenta import _agregar, _pedido, _perfil

HORAS = settings.MEDIOS_PENDIENTES_HORAS
POLITICAS = PoliticasPedido.desde_config(settings)


@pytest.fixture
def ahora() -> datetime:
    return datetime.now(UTC)


async def _subida(
    sesion_api,
    almacenamiento,
    dueno,
    *,
    creada: datetime,
    confirmada: bool = False,
    con_archivo: bool = False,
    bucket: str | None = None,
) -> MediaAsset:
    bucket = bucket or settings.BUCKET_MEDIOS
    medio = await _agregar(
        sesion_api,
        MediaAsset(
            id=uuid.uuid4(),
            propietario_id=dueno.id,
            tipo="imagen",
            storage_path=f"{dueno.id}/{uuid.uuid4()}.webp",
            bucket=bucket,
            content_type="image/webp",
            tamano_bytes=10,
            estado=EstadoMedia.PENDIENTE,
            subido_en=creada if confirmada else None,
            created_at=creada,
        ),
    )
    if con_archivo:
        await almacenamiento.subir(bucket, medio.storage_path, b"x", "image/webp")
    return medio


async def _recargar(sesion_api, medio_id) -> MediaAsset:
    stmt = select(MediaAsset).where(MediaAsset.id == medio_id)
    return (
        await sesion_api.execute(stmt.execution_options(populate_existing=True))
    ).scalar_one()


async def _retirar(sesiones, almacenamiento, ahora) -> int:
    return await medios.retirar_subidas_vencidas(
        sesiones, almacenamiento, ahora=ahora, horas=HORAS
    )


async def test_01_una_pendiente_vieja_se_retira_y_su_archivo_se_borra(
    sesion_api, sesiones_prueba, almacenamiento_falso, ahora
):
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    vieja = await _subida(
        sesion_api,
        almacenamiento_falso,
        artista,
        creada=ahora - timedelta(hours=HORAS, seconds=1),
        con_archivo=True,
    )
    # Lo normal: nunca se subio el archivo. Tampoco es un error
    sin_archivo = await _subida(
        sesion_api,
        almacenamiento_falso,
        artista,
        creada=ahora - timedelta(hours=HORAS + 5),
    )

    assert await _retirar(sesiones_prueba, almacenamiento_falso, ahora) >= 2

    assert (await _recargar(sesion_api, vieja.id)).deleted_at == ahora
    assert (await _recargar(sesion_api, sin_archivo.id)).deleted_at == ahora
    assert not almacenamiento_falso.existe(vieja.bucket, vieja.storage_path)


async def test_02_reciente_confirmada_y_entregable_no_se_tocan(
    sesion_api, sesiones_prueba, almacenamiento_falso, ahora
):
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    cliente = await _perfil(sesion_api)
    vieja = ahora - timedelta(hours=HORAS + 1)
    reciente = await _subida(
        sesion_api,
        almacenamiento_falso,
        artista,
        creada=ahora - timedelta(hours=1),
        con_archivo=True,
    )
    # Confirmada pero sin procesar: sigue en estado pendiente
    confirmada = await _subida(
        sesion_api,
        almacenamiento_falso,
        artista,
        creada=vieja,
        confirmada=True,
        con_archivo=True,
    )
    # Un entregable se protege aunque su fila diga que nunca se confirmo
    final = await _subida(
        sesion_api,
        almacenamiento_falso,
        artista,
        creada=vieja,
        con_archivo=True,
        bucket=settings.BUCKET_ENTREGABLES,
    )
    pedido = await _pedido(sesion_api, cliente, artista, EstadoPedido.COMPLETADO)
    await _agregar(
        sesion_api,
        Entregable(
            pedido_id=pedido.id, media_asset_id=final.id, tipo=TipoEntregable.FINAL
        ),
    )

    await _retirar(sesiones_prueba, almacenamiento_falso, ahora)

    for medio in (reciente, confirmada, final):
        assert (await _recargar(sesion_api, medio.id)).deleted_at is None
        assert almacenamiento_falso.existe(medio.bucket, medio.storage_path)


async def test_03_la_pendiente_retirada_deja_de_contar_para_el_limite(
    sesion_api, sesiones_prueba, almacenamiento_falso, ahora
):
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    await _subida(
        sesion_api,
        almacenamiento_falso,
        artista,
        creada=ahora - timedelta(hours=HORAS + 1),
    )

    async def solicitar():
        return await medios.solicitar_subida(
            sesion_api,
            almacenamiento_falso,
            artista,
            "image/webp",
            10,
            maximo_pendientes=1,
            bucket=settings.BUCKET_MEDIOS,
        )

    with pytest.raises(ReglaDeNegocioViolada, match="demasiadas subidas"):
        await solicitar()

    await _retirar(sesiones_prueba, almacenamiento_falso, ahora)

    medio, _ = await solicitar()
    assert medio.subido_en is None


async def test_04_el_barrido_retira_y_una_falla_de_storage_no_lo_rompe(
    sesion_api, sesiones_prueba, almacenamiento_falso, ahora, caplog
):
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    vieja = await _subida(
        sesion_api,
        almacenamiento_falso,
        artista,
        creada=ahora - timedelta(hours=HORAS + 1),
        con_archivo=True,
    )
    almacenamiento_falso.programar_falla("borrar", ErrorAlmacenamiento("caido"))

    with caplog.at_level(logging.WARNING):
        resumen = await barrer(
            sesiones_prueba,
            PasarelaFalsa(),
            ahora=ahora,
            politicas=POLITICAS,
            almacenamiento=almacenamiento_falso,
        )

    # La fila se retira igual: el archivo queda huerfano y se loguea
    assert resumen.subidas_vencidas.hechos >= 1
    assert resumen.subidas_vencidas.fallidos == 0
    assert (await _recargar(sesion_api, vieja.id)).deleted_at == ahora
    assert almacenamiento_falso.existe(vieja.bucket, vieja.storage_path)
    assert "No se pudieron borrar los objetos" in caplog.text


async def test_05_si_la_limpieza_falla_el_barrido_sigue_y_lo_loguea(
    sesiones_prueba, almacenamiento_falso, ahora, caplog, monkeypatch
):
    async def falla(*_args, **_kwargs):
        raise RuntimeError("se cayo la base")

    monkeypatch.setattr(barrido.medios, "retirar_subidas_vencidas", falla)

    with caplog.at_level(logging.ERROR, logger="src.tareas.barrido"):
        resumen = await barrer(
            sesiones_prueba,
            PasarelaFalsa(),
            ahora=ahora,
            politicas=POLITICAS,
            almacenamiento=almacenamiento_falso,
        )

    assert resumen.subidas_vencidas == Conteo(fallidos=1)
    assert resumen.completados.fallidos == 0
    assert "fallo retirar_subidas_vencidas (RuntimeError)" in caplog.text
