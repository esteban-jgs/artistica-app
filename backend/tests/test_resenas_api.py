"""Resenas entre las partes de un pedido contra una base migrada. Cada prueba
termina en rollback, salvo la de la migracion, que corre alembic aparte."""

import os
import subprocess
import sys
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

from sqlalchemy import create_engine, inspect

from src.core.config import settings
from src.domain import resenas as dominio
from src.models import (
    Consulta,
    EstadoConsulta,
    EstadoPedido,
    Pedido,
    Profile,
    Resena,
    RolPerfil,
    TipoPedido,
)
from src.services import resenas as servicio

API = settings.API_V1_STR
RAIZ_BACKEND = Path(__file__).resolve().parents[1]


# Fabricas


async def _perfil(sesion_api, rol=RolPerfil.PUBLICO) -> Profile:
    perfil = Profile(
        id=uuid.uuid4(), handle=f"u{uuid.uuid4().hex[:12]}", nombre="Ana", rol=rol
    )
    sesion_api.add(perfil)
    await sesion_api.flush()
    return perfil


async def _pedido(
    sesion_api, estado=EstadoPedido.SALDO_PAGADO
) -> tuple[Pedido, Profile, Profile]:
    """Un pedido en el estado dado, con su cliente y su artista."""
    cliente = await _perfil(sesion_api)
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    consulta = Consulta(
        cliente_id=cliente.id, artista_id=artista.id, estado=EstadoConsulta.ABIERTA
    )
    sesion_api.add(consulta)
    await sesion_api.flush()
    pedido = Pedido(
        consulta_id=consulta.id,
        cliente_id=cliente.id,
        artista_id=artista.id,
        tipo=TipoPedido.ENCARGO,
        estado=estado,
        descripcion="Retrato",
        monto_total=Decimal("10000.00"),
        tarifa_porcentaje=Decimal("10"),
        anticipo_porcentaje=Decimal("50"),
    )
    sesion_api.add(pedido)
    await sesion_api.flush()
    return pedido, cliente, artista


async def _resena(
    sesion_api, destinatario, calificacion, minutos=0, texto=None
) -> Resena:
    """Una resena recibida por `destinatario`, de un pedido propio."""
    pedido, cliente, artista = await _pedido(sesion_api)
    autor = artista if destinatario.id == cliente.id else cliente
    resena = Resena(
        pedido_id=pedido.id,
        autor_id=autor.id,
        destinatario_id=destinatario.id,
        calificacion=calificacion,
        texto=texto,
        created_at=datetime(2026, 1, 1, tzinfo=UTC) + timedelta(minutes=minutos),
    )
    sesion_api.add(resena)
    await sesion_api.flush()
    return resena


def _ruta(pedido: Pedido) -> str:
    return f"{API}/pedidos/{pedido.id}/resenas"


def _resenar(cliente, pedido, calificacion=5, **extra):
    return cliente.post(_ruta(pedido), json={"calificacion": calificacion, **extra})


# Dominio


def test_01_destinatario_es_la_otra_parte():
    cliente, artista = uuid.uuid4(), uuid.uuid4()
    assert dominio.destinatario(cliente, artista, cliente) == artista
    assert dominio.destinatario(cliente, artista, artista) == cliente


def test_02_destinatario_exige_participar():
    try:
        dominio.destinatario(uuid.uuid4(), uuid.uuid4(), uuid.uuid4())
    except ValueError:
        return
    raise AssertionError("Un tercero no puede ser autor")


def test_03_estados_resenables():
    assert set(dominio.ESTADOS_RESENABLES) == {
        EstadoPedido.SALDO_PAGADO,
        EstadoPedido.COMPLETADO,
    }


# Crear


async def test_04_cada_parte_resena_a_la_otra(
    async_client, sesion_api, autenticar_como
):
    for estado in (EstadoPedido.SALDO_PAGADO, EstadoPedido.COMPLETADO):
        pedido, cliente, artista = await _pedido(sesion_api, estado)

        autenticar_como(cliente.id)
        r = await _resenar(async_client, pedido, 4, texto="  Muy lindo  ")
        assert r.status_code == 201, r.text
        cuerpo = r.json()
        assert cuerpo["calificacion"] == 4
        assert cuerpo["texto"] == "Muy lindo"
        assert cuerpo["pedido_id"] == str(pedido.id)
        assert cuerpo["tipo_pedido"] == "encargo"
        assert cuerpo["autor"]["handle"] == cliente.handle
        assert cuerpo["created_at"]
        guardada = await sesion_api.get(Resena, uuid.UUID(cuerpo["id"]))
        assert guardada.destinatario_id == artista.id

        autenticar_como(artista.id)
        r = await _resenar(async_client, pedido, 5)
        assert r.status_code == 201, r.text
        assert r.json()["texto"] is None
        guardada = await sesion_api.get(Resena, uuid.UUID(r.json()["id"]))
        assert guardada.destinatario_id == cliente.id


async def test_05_resenar_no_cambia_el_pedido(
    async_client, sesion_api, autenticar_como
):
    pedido, cliente, _ = await _pedido(sesion_api)
    autenticar_como(cliente.id)
    assert (await _resenar(async_client, pedido)).status_code == 201
    recargado = await sesion_api.get(Pedido, pedido.id, populate_existing=True)
    assert recargado.estado == EstadoPedido.SALDO_PAGADO


async def test_06_pedido_sin_terminar_da_409(async_client, sesion_api, autenticar_como):
    for estado in (
        EstadoPedido.EN_PROCESO,
        EstadoPedido.VISTA_PREVIA_ENTREGADA,
        EstadoPedido.EN_DISPUTA,
    ):
        pedido, cliente, _ = await _pedido(sesion_api, estado)
        autenticar_como(cliente.id)
        assert (await _resenar(async_client, pedido)).status_code == 409


async def test_07_segunda_resena_del_mismo_autor_da_409(
    async_client, sesion_api, autenticar_como
):
    pedido, cliente, artista = await _pedido(sesion_api)
    autenticar_como(cliente.id)
    assert (await _resenar(async_client, pedido)).status_code == 201
    assert (await _resenar(async_client, pedido, 1)).status_code == 409
    # La otra parte si puede
    autenticar_como(artista.id)
    assert (await _resenar(async_client, pedido)).status_code == 201


async def test_08_la_carrera_contra_la_unica_da_409(
    async_client, sesion_api, autenticar_como, monkeypatch
):
    """Salta la busqueda previa: el choque lo atrapa la restriccion unica."""
    pedido, cliente, _ = await _pedido(sesion_api)
    autenticar_como(cliente.id)
    assert (await _resenar(async_client, pedido)).status_code == 201

    async def _nadie(*_args, **_kwargs):
        return False

    monkeypatch.setattr(servicio, "_ya_reseno", _nadie)
    r = await _resenar(async_client, pedido)
    assert r.status_code == 409
    # La transaccion sigue sana: se puede leer
    assert (await async_client.get(_ruta(pedido))).status_code == 200


async def test_09_un_tercero_da_403(async_client, sesion_api, autenticar_como):
    pedido, _, _ = await _pedido(sesion_api)
    tercero = await _perfil(sesion_api)
    autenticar_como(tercero.id)
    assert (await _resenar(async_client, pedido)).status_code == 403
    assert (await async_client.get(_ruta(pedido))).status_code == 403


async def test_10_pedido_inexistente_da_404(async_client, sesion_api, autenticar_como):
    autenticar_como((await _perfil(sesion_api)).id)
    r = await async_client.post(
        f"{API}/pedidos/{uuid.uuid4()}/resenas", json={"calificacion": 5}
    )
    assert r.status_code == 404


async def test_11_sin_token_da_401(async_client, sesion_api):
    pedido, _, _ = await _pedido(sesion_api)
    assert (await _resenar(async_client, pedido)).status_code in (401, 403)


async def test_12_telefono_en_el_texto_da_422(
    async_client, sesion_api, autenticar_como
):
    pedido, cliente, _ = await _pedido(sesion_api)
    autenticar_como(cliente.id)
    r = await _resenar(async_client, pedido, texto="Escribime al 8888 8888")
    assert r.status_code == 422
    assert (await _resenar(async_client, pedido, texto="x" * 1001)).status_code == 422
    assert (await _resenar(async_client, pedido, texto="   ")).status_code == 422


async def test_13_calificacion_fuera_de_rango_da_422(
    async_client, sesion_api, autenticar_como
):
    pedido, cliente, _ = await _pedido(sesion_api)
    autenticar_como(cliente.id)
    for calificacion in (0, 6, -1):
        r = await _resenar(async_client, pedido, calificacion)
        assert r.status_code == 422
    r = await async_client.post(_ruta(pedido), json={"texto": "Sin nota"})
    assert r.status_code == 422


# Listados


async def test_14_resenas_del_pedido(async_client, sesion_api, autenticar_como):
    pedido, cliente, artista = await _pedido(sesion_api)
    autenticar_como(cliente.id)
    assert (await async_client.get(_ruta(pedido))).json() == []
    await _resenar(async_client, pedido, 3)
    autenticar_como(artista.id)
    await _resenar(async_client, pedido, 5)

    r = await async_client.get(_ruta(pedido))
    assert r.status_code == 200
    assert [x["autor"]["handle"] for x in r.json()] == [cliente.handle, artista.handle]


async def test_15_listado_publico_paginado_y_ordenado(async_client, sesion_api):
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    resenas = [await _resena(sesion_api, artista, 5, minutos=m) for m in range(5)]
    otra = await _perfil(sesion_api, RolPerfil.ARTISTA)
    await _resena(sesion_api, otra, 1)
    esperadas = [str(r.id) for r in reversed(resenas)]

    ruta = f"{API}/perfiles/{artista.handle}/resenas"
    r = await async_client.get(ruta, params={"tamano": 2})
    assert r.status_code == 200
    visto = [x["id"] for x in r.json()["items"]]
    cursor = r.json()["siguiente_cursor"]
    while cursor:
        r = await async_client.get(ruta, params={"tamano": 2, "cursor": cursor})
        visto += [x["id"] for x in r.json()["items"]]
        cursor = r.json()["siguiente_cursor"]
    assert visto == esperadas

    r = await async_client.get(f"{API}/perfiles/{uuid.uuid4().hex[:10]}/resenas")
    assert r.status_code == 404
    r = await async_client.get(ruta, params={"cursor": "no-es-un-cursor"})
    assert r.status_code == 422


async def test_16_resumen_con_total_y_promedio(async_client, sesion_api):
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    for calificacion in (5, 4, 4, 5):
        await _resena(sesion_api, artista, calificacion)

    r = await async_client.get(f"{API}/perfiles/{artista.handle}/resenas/resumen")
    assert r.status_code == 200
    assert r.json()["total"] == 4
    assert Decimal(r.json()["promedio"]) == Decimal("4.5")


async def test_17_resumen_sin_resenas_da_null(async_client, sesion_api):
    artista = await _perfil(sesion_api, RolPerfil.ARTISTA)
    r = await async_client.get(f"{API}/perfiles/{artista.handle}/resenas/resumen")
    assert r.json() == {"total": 0, "promedio": None}
    r = await async_client.get(
        f"{API}/perfiles/{uuid.uuid4().hex[:10]}/resenas/resumen"
    )
    assert r.status_code == 404


async def test_18_las_resenas_son_las_recibidas(async_client, sesion_api):
    """Quien resena no acumula las que escribio, solo las que recibio."""
    pedido, cliente, artista = await _pedido(sesion_api)
    sesion_api.add(
        Resena(
            pedido_id=pedido.id,
            autor_id=cliente.id,
            destinatario_id=artista.id,
            calificacion=2,
        )
    )
    await sesion_api.flush()

    r = await async_client.get(f"{API}/perfiles/{cliente.handle}/resenas/resumen")
    assert r.json()["total"] == 0
    r = await async_client.get(f"{API}/perfiles/{artista.handle}/resenas/resumen")
    assert r.json()["total"] == 1
    listado = await async_client.get(f"{API}/perfiles/{artista.handle}/resenas")
    assert listado.json()["items"][0]["autor"]["handle"] == cliente.handle


# Reportar y retirar una resena (lote 17)


async def test_20_reportar_y_retirar_una_resena_la_saca_de_todo(
    async_client, sesion_api, autenticar_como
):
    pedido, cliente, artista = await _pedido(sesion_api)
    autenticar_como(cliente.id)
    mala = (await _resenar(async_client, pedido, 1, texto="Pesimo")).json()
    autenticar_como(artista.id)
    await _resenar(async_client, pedido, 5)
    otra = await _resena(sesion_api, artista, 5, minutos=5)
    publico = f"{API}/perfiles/{artista.handle}/resenas"

    antes = await async_client.get(f"{publico}/resumen")
    assert antes.json()["total"] == 2
    assert Decimal(antes.json()["promedio"]) == Decimal("3.0")

    # Cualquier persona con perfil la puede reportar
    lector = await _perfil(sesion_api)
    autenticar_como(lector.id)
    r = await async_client.post(
        f"{API}/reportes",
        json={"objetivo_tipo": "resena", "objetivo_id": mala["id"], "motivo": "acoso"},
    )
    assert r.status_code == 201, r.text
    assert r.json()["objetivo_tipo"] == "resena"
    assert (
        await async_client.post(
            f"{API}/reportes",
            json={
                "objetivo_tipo": "resena",
                "objetivo_id": str(uuid.uuid4()),
                "motivo": "acoso",
            },
        )
    ).status_code == 404

    moderador = await _perfil(sesion_api, RolPerfil.ADMIN)
    autenticar_como(moderador.id)
    cola = await async_client.get(f"{API}/moderacion/reportes")
    visto = next(i for i in cola.json()["items"] if i["id"] == r.json()["id"])
    assert visto["contenido"]["calificacion"] == 1
    assert visto["contenido"]["texto"] == "Pesimo"
    assert visto["contenido"]["autor"]["handle"] == cliente.handle
    retirar = await async_client.post(
        f"{API}/moderacion/reportes/{r.json()['id']}/resolver",
        json={"decision": "retirar"},
    )
    assert retirar.status_code == 200, retirar.text

    # La fila sigue, con su fecha de retiro: nada se borra
    fila = await sesion_api.get(Resena, uuid.UUID(mala["id"]), populate_existing=True)
    assert fila.deleted_at is not None
    cola = await async_client.get(
        f"{API}/moderacion/reportes", params={"estado": "revisado"}
    )
    retirada = next(i for i in cola.json()["items"] if i["id"] == r.json()["id"])
    assert retirada["contenido"]["retirado"] is True

    # Ya no se ve ni cuenta
    ids = [x["id"] for x in (await async_client.get(publico)).json()["items"]]
    assert mala["id"] not in ids
    assert str(otra.id) in ids
    despues = await async_client.get(f"{publico}/resumen")
    assert despues.json()["total"] == 1
    assert Decimal(despues.json()["promedio"]) == Decimal("5.0")
    autenticar_como(cliente.id)
    del_pedido = [x["id"] for x in (await async_client.get(_ruta(pedido))).json()]
    assert mala["id"] not in del_pedido
    # Y ya no se puede reportar de nuevo
    autenticar_como(lector.id)
    again = await async_client.post(
        f"{API}/reportes",
        json={"objetivo_tipo": "resena", "objetivo_id": mala["id"], "motivo": "spam"},
    )
    assert again.status_code == 404


# Migracion


def test_19_la_migracion_sube_baja_y_vuelve_a_subir():
    """Corre alembic aparte: al final la base queda en la cabeza."""
    base = [sys.executable, "-m", "alembic"]

    def _correr(*args: str) -> None:
        resultado = subprocess.run(
            [*base, *args],
            cwd=RAIZ_BACKEND,
            env=os.environ.copy(),
            capture_output=True,
            text=True,
            check=False,  # el returncode se revisa en el assert de abajo
        )
        assert resultado.returncode == 0, resultado.stderr

    _correr("downgrade", "-1")
    _correr("upgrade", "head")
    _correr("check")


def test_21_la_migracion_del_lote_17_agrega_y_quita_sus_columnas():
    """Baja un paso, mira el esquema, y vuelve a la cabeza."""
    base = [sys.executable, "-m", "alembic"]
    columnas = (
        ("reportes", "original_perfil_id"),
        ("reportes", "original_obra_id"),
        ("resenas", "deleted_at"),
    )

    def _correr(*args: str) -> None:
        resultado = subprocess.run(
            [*base, *args],
            cwd=RAIZ_BACKEND,
            env=os.environ.copy(),
            capture_output=True,
            text=True,
            check=False,  # el returncode se revisa en el assert de abajo
        )
        assert resultado.returncode == 0, resultado.stderr

    def _presentes() -> set[tuple[str, str]]:
        motor = create_engine(os.environ["DATABASE_URL"])
        try:
            inspector = inspect(motor)
            return {
                (tabla, c["name"])
                for tabla, _ in columnas
                for c in inspector.get_columns(tabla)
                if (tabla, c["name"]) in columnas
            }
        finally:
            motor.dispose()

    assert _presentes() == set(columnas)
    _correr("downgrade", "a6b7c8d9e0f1-1")
    try:
        assert _presentes() == set()
    finally:
        _correr("upgrade", "head")
    assert _presentes() == set(columnas)
    _correr("check")
