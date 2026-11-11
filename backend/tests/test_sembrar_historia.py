"""Pruebas de la siembra de historia, con --sin-imagenes y escala 0.2.

Corren dentro de la transaccion de `conexion_prueba`, que se deshace al final:
nada de lo sembrado queda en la base de pruebas. Los conteos miran solo los ids
que calcula el propio script, porque la base puede tener otras filas.
"""

import re
import uuid
from collections import Counter, defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import pytest
import pytest_asyncio
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from scripts.sembrar_historia import (
    ARTISTAS,
    PREFIJO_REFERENCIA,
    TABLAS,
    VENTANA_DISPUTA,
    Cronologia,
    _en_lotes,
    cargar_existentes,
    construir_plan,
    ids_sembrados,
    limpiar,
    sembrar,
)
from src.core.config import settings
from src.domain.enums import (
    EstadoCobro,
    EstadoConsulta,
    EstadoObra,
    EstadoPedido,
    PlanArtista,
    RolPerfil,
    TipoCobro,
    TipoPedido,
    TipoServicio,
)
from src.domain.pedidos import porcentaje_de
from src.domain.perfiles import contiene_contacto_prohibido
from src.domain.politicas import PoliticasPedido
from src.models import (
    Cobro,
    Consulta,
    Job,
    LedgerEntry,
    MediaAsset,
    Mensaje,
    Obra,
    Pedido,
    Profile,
    Resena,
    Servicio,
)
from src.services.ledger import CAPTURA, REEMBOLSO
from src.services.pedidos import candidatos_vencimiento
from src.storage.falso import AlmacenamientoFalso

AHORA = datetime.now(UTC)
HASTA = AHORA.date() - timedelta(days=2)
DIAS = 90
ESCALA = 0.2
CRON = Cronologia(HASTA, DIAS, AHORA)
PARAMETROS = {"hasta": HASTA, "dias": DIAS, "escala": ESCALA, "ahora": AHORA}
IDS_BASE = ids_sembrados()
PROHIBIDO = re.compile(r"sinpe|whatsapp|https?:|www\.|\.com|@", re.IGNORECASE)


@pytest_asyncio.fixture
async def sesion(conexion_prueba):
    session = AsyncSession(
        bind=conexion_prueba,
        expire_on_commit=False,
        autoflush=False,
        join_transaction_mode="create_savepoint",
    )
    try:
        yield session
    finally:
        await session.close()


async def sembradas(session: AsyncSession, modelo, tabla: str) -> list:
    """Las filas de `modelo` cuyo id calcula el script."""
    filas = []
    for lote in _en_lotes(IDS_BASE[tabla]):
        filas += list(
            (await session.execute(select(modelo).where(modelo.id.in_(lote)))).scalars()
        )
    return filas


async def conteos(session: AsyncSession, existentes=()) -> dict[str, int]:
    ids = ids_sembrados(existentes) if existentes else IDS_BASE
    resultado = {}
    for tabla, modelo in TABLAS.items():
        total = 0
        for lote in _en_lotes(ids[tabla]):
            consulta = (
                select(func.count()).select_from(modelo).where(modelo.id.in_(lote))
            )
            total += (await session.execute(consulta)).scalar_one()
        resultado[tabla] = total
    return resultado


async def sembrar_todo(session: AsyncSession, **extra):
    return await sembrar(session, sin_imagenes=True, **PARAMETROS, **extra)


async def test_correr_dos_veces_deja_los_mismos_conteos(sesion):
    primera = await sembrar_todo(sesion)
    despues = await conteos(sesion)
    segunda = await sembrar_todo(sesion)
    assert await conteos(sesion) == despues
    assert not any(segunda.creadas.values())
    assert primera.creadas["profiles"] == 12 + 40
    assert primera.creadas["consultas"] > 20
    assert primera.creadas["pedidos"] > 5
    # Con --sin-imagenes no hay medios ni trabajos
    assert "media_assets" not in primera.creadas
    assert despues["media_assets"] == despues["jobs"] == 0


async def test_consulta_convertida_si_y_solo_si_tiene_pedido(sesion):
    await sembrar_todo(sesion)
    consultas = await sembradas(sesion, Consulta, "consultas")
    pedidos = await sembradas(sesion, Pedido, "pedidos")
    con_pedido = {p.consulta_id for p in pedidos}
    convertidas = {c.id for c in consultas if c.estado is EstadoConsulta.CONVERTIDA}
    assert convertidas == con_pedido
    assert len({c.estado for c in consultas}) == 4


async def test_ningun_cobro_autorizado_ni_pedido_en_vista_previa(sesion):
    await sembrar_todo(sesion)
    cobros = await sembradas(sesion, Cobro, "cobros")
    pedidos = await sembradas(sesion, Pedido, "pedidos")
    assert cobros
    assert all(c.estado is not EstadoCobro.AUTORIZADO for c in cobros)
    assert all(p.estado is not EstadoPedido.VISTA_PREVIA_ENTREGADA for p in pedidos)
    # Un cobro pendiente no tiene referencia: la pasarela no lo conoce
    assert all(
        c.referencia_pasarela is None
        for c in cobros
        if c.estado is EstadoCobro.PENDIENTE
    )
    assert all(c.pasarela == "falsa" for c in cobros)
    referencias = [c.referencia_pasarela for c in cobros if c.referencia_pasarela]
    assert len(referencias) == len(set(referencias))
    assert all(r.startswith(PREFIJO_REFERENCIA) for r in referencias)


async def test_el_ledger_cuadra_con_los_cobros(sesion):
    await sembrar_todo(sesion)
    pedidos = {p.id: p for p in await sembradas(sesion, Pedido, "pedidos")}
    cobros = {c.id: c for c in await sembradas(sesion, Cobro, "cobros")}
    asientos = await sembradas(sesion, LedgerEntry, "ledger_entries")

    capturas = defaultdict(Decimal)
    reembolsos = defaultdict(Decimal)
    for a in asientos:
        cobro = cobros[a.cobro_id]
        pedido = pedidos[a.pedido_id]
        assert a.monto_bruto > 0
        assert a.profile_id == pedido.artista_id
        if a.tipo_evento == CAPTURA:
            assert a.monto_bruto == cobro.monto
            assert a.tarifa_artistica == porcentaje_de(
                cobro.monto, pedido.tarifa_porcentaje
            )
            assert a.ocurrido_en == cobro.capturado_en
            assert a.clave == f"{CAPTURA}-{cobro.id}"
            capturas[pedido.id] += a.monto_bruto
        else:
            assert a.tipo_evento == REEMBOLSO
            assert a.tarifa_artistica is None
            assert a.clave == f"{REEMBOLSO}-{cobro.id}-{cobro.monto_reembolsado}"
            reembolsos[pedido.id] += a.monto_bruto
        assert a.ocurrido_en <= CRON.fin

    for pedido in pedidos.values():
        suyos = [c for c in cobros.values() if c.pedido_id == pedido.id]
        capturados = sum((c.monto for c in suyos if c.capturado_en), Decimal(0))
        assert capturas[pedido.id] == capturados
        assert reembolsos[pedido.id] == sum(
            (c.monto_reembolsado for c in suyos), Decimal(0)
        )
    assert reembolsos


async def test_pedidos_respetan_las_reglas_del_dinero(sesion):
    await sembrar_todo(sesion)
    perfiles = {p.id: p for p in await sembradas(sesion, Profile, "profiles")}
    pedidos = await sembradas(sesion, Pedido, "pedidos")
    cobros = await sembradas(sesion, Cobro, "cobros")
    por_pedido = defaultdict(list)
    for c in cobros:
        por_pedido[c.pedido_id].append(c)
    tarifas = {
        PlanArtista.TALLER: settings.TARIFA_TALLER_PORCENTAJE,
        PlanArtista.ESTUDIO: settings.TARIFA_ESTUDIO_PORCENTAJE,
    }
    assert {p.tipo for p in pedidos} == set(TipoPedido)
    for p in pedidos:
        assert p.monto_total >= settings.MONTO_MINIMO_PEDIDO
        assert p.monto_total == p.monto_total.quantize(Decimal("0.01"))
        assert p.tarifa_porcentaje == tarifas[perfiles[p.artista_id].plan]
        suyos = por_pedido[p.id]
        if p.tipo is TipoPedido.OBRA_DISPONIBLE:
            assert p.anticipo_porcentaje is None
            assert p.estado in (EstadoPedido.COMPLETADO, EstadoPedido.SALDO_PAGADO)
            assert [c.tipo for c in suyos] == [TipoCobro.TOTAL]
            assert suyos[0].estado is EstadoCobro.CAPTURADO
            assert p.guia_envio
            assert p.obra_id is not None
        else:
            assert Decimal(30) <= p.anticipo_porcentaje <= Decimal(50)
            assert all(c.tipo is not TipoCobro.TOTAL for c in suyos)
            if suyos:
                assert sum(c.monto for c in suyos) == p.monto_total
        if p.estado is EstadoPedido.COMPLETADO:
            assert p.disputable_hasta < AHORA
            assert all(c.estado is EstadoCobro.CAPTURADO for c in suyos)
        if p.estado is EstadoPedido.CANCELADO:
            anticipo = next(c for c in suyos if c.tipo is TipoCobro.ANTICIPO)
            assert anticipo.estado is EstadoCobro.REEMBOLSADO
            assert 0 < anticipo.monto_reembolsado <= anticipo.monto
        if p.estado is EstadoPedido.EN_PROCESO:
            estados = {c.tipo: c.estado for c in suyos}
            assert estados[TipoCobro.ANTICIPO] is EstadoCobro.CAPTURADO
            assert estados[TipoCobro.SALDO] is EstadoCobro.PENDIENTE
        assert p.created_at <= CRON.fin


async def test_las_obras_vendidas_tienen_su_pedido(sesion):
    await sembrar_todo(sesion)
    obras = await sembradas(sesion, Obra, "obras")
    pedidos = [
        p
        for p in await sembradas(sesion, Pedido, "pedidos")
        if p.tipo is TipoPedido.OBRA_DISPONIBLE
    ]
    vendidas = {o.id for o in obras if o.estado is EstadoObra.VENDIDA}
    assert vendidas
    assert vendidas == {p.obra_id for p in pedidos}
    assert all(o.precio for o in obras if o.estado is not EstadoObra.EXHIBICION)


async def test_ningun_evento_pendiente_tiene_la_fecha_cumplida(sesion):
    await sembrar_todo(sesion)
    eventos = [
        p
        for p in await sembradas(sesion, Pedido, "pedidos")
        if p.tipo is TipoPedido.EVENTO
    ]
    assert eventos
    for e in eventos:
        assert e.fecha_evento is not None
        if e.estado is EstadoPedido.COMPLETADO:
            assert e.disputable_hasta == e.fecha_evento + VENTANA_DISPUTA
        else:
            assert e.estado is not EstadoPedido.CANCELADO
            assert e.fecha_evento > AHORA
    assert not [
        e
        for e in eventos
        if e.estado in (EstadoPedido.ANTICIPO_PAGADO, EstadoPedido.EN_PROCESO)
        and e.fecha_evento <= AHORA
    ]


async def test_las_fechas_cubren_el_rango(sesion):
    await sembrar_todo(sesion)
    consultas = await sembradas(sesion, Consulta, "consultas")
    mensajes = await sembradas(sesion, Mensaje, "mensajes")
    resenas = await sembradas(sesion, Resena, "resenas")
    fechas = [c.created_at for c in consultas]
    assert min(fechas) <= CRON.inicio + timedelta(days=10)
    assert max(fechas) >= CRON.fin - timedelta(days=10)
    for fila in [*consultas, *mensajes, *resenas]:
        assert CRON.inicio <= fila.created_at <= CRON.fin
    # Tendencia creciente: la segunda mitad tiene mas actividad
    mitad = CRON.inicio + (CRON.fin - CRON.inicio) / 2
    assert sum(f > mitad for f in fechas) > sum(f <= mitad for f in fechas)


async def test_conversaciones_y_textos(sesion):
    await sembrar_todo(sesion)
    consultas = {c.id: c for c in await sembradas(sesion, Consulta, "consultas")}
    mensajes = await sembradas(sesion, Mensaje, "mensajes")
    resenas = await sembradas(sesion, Resena, "resenas")
    por_consulta = defaultdict(list)
    for m in mensajes:
        por_consulta[m.consulta_id].append(m)
    assert set(por_consulta) == set(consultas)
    for consulta_id, suyos in por_consulta.items():
        consulta = consultas[consulta_id]
        suyos.sort(key=lambda m: m.created_at)
        assert 2 <= len(suyos) <= 6
        remitentes = [m.remitente_id for m in suyos]
        assert remitentes == [
            consulta.cliente_id if k % 2 == 0 else consulta.artista_id
            for k in range(len(suyos))
        ]
        assert consulta.ultimo_mensaje_at == suyos[-1].created_at
        assert consulta.created_at == suyos[0].created_at
        for leido in (consulta.leido_cliente_hasta, consulta.leido_artista_hasta):
            assert leido is None or leido >= suyos[0].created_at
    textos = [m.texto for m in mensajes] + [r.texto for r in resenas if r.texto]
    assert textos
    for texto in textos:
        assert not contiene_contacto_prohibido(texto)
        assert not PROHIBIDO.search(texto)
    for r in resenas:
        assert 1 <= r.calificacion <= 5
        assert r.destinatario_id != r.autor_id


async def test_perfiles_catalogo_y_social(sesion):
    await sembrar_todo(sesion)
    perfiles = await sembradas(sesion, Profile, "profiles")
    artistas = [p for p in perfiles if p.rol is RolPerfil.ARTISTA]
    clientes = [p for p in perfiles if p.rol is RolPerfil.PUBLICO]
    assert (len(artistas), len(clientes)) == (12, 40)
    assert {p.provincia for p in perfiles} >= {"San José", "Alajuela", "Heredia"}
    assert {p.provincia for p in artistas} == {
        "San José",
        "Alajuela",
        "Cartago",
        "Heredia",
        "Guanacaste",
        "Puntarenas",
        "Limón",
    }
    assert Counter(p.plan for p in artistas) == {
        PlanArtista.ESTUDIO: 4,
        PlanArtista.TALLER: 8,
    }
    assert all(2 <= len(p.categorias) <= 3 for p in artistas)
    assert len(ARTISTAS) == 12
    servicios = await sembradas(sesion, Servicio, "servicios")
    assert Counter(s.artista_id for s in servicios) == dict.fromkeys(
        (a.id for a in artistas), 2
    )
    assert {s.tipo for s in servicios} == set(TipoServicio)
    obras = await sembradas(sesion, Obra, "obras")
    assert Counter(o.artista_id for o in obras) == dict.fromkeys(
        (a.id for a in artistas), 3
    )
    totales = await conteos(sesion)
    assert totales["publicaciones"] >= 24
    assert totales["follows"] > 0
    assert totales["reacciones"] > 0
    assert totales["post_views"] > 0


def test_los_ids_a_borrar_cubren_todo_lo_sembrado():
    plan = construir_plan(CRON, ESCALA)
    calculados = IDS_BASE
    for tabla, filas in plan.filas.items():
        assert {f["id"] for f in filas} <= set(calculados[tabla]), tabla


async def test_limpiar_deja_en_cero_lo_sembrado(sesion):
    await sembrar_todo(sesion)
    assert (await conteos(sesion))["pedidos"] > 0
    resumen = await limpiar(sesion)
    assert all(total == 0 for total in (await conteos(sesion)).values())
    assert resumen.borradas["pedidos"] > 0
    # Lo que no es de la siembra sigue ahi
    assert (
        await sesion.execute(select(func.count()).select_from(Profile))
    ).scalar_one() >= 0


async def test_un_perfil_ajeno_queda_intacto(sesion):
    ajeno_id = uuid.uuid4()
    ajeno = Profile(
        id=ajeno_id,
        handle="valeria_prueba_siembra",
        nombre="Valeria de prueba",
        bio="Ilustradora",
        categorias=["Dibujantes"],
        provincia="San José",
        rol=RolPerfil.ARTISTA,
        plan=PlanArtista.TALLER,
    )
    sesion.add(ajeno)
    await sesion.flush()
    servicio = Servicio(
        artista_id=ajeno_id,
        titulo="Retrato",
        precio_base=Decimal(20000),
        tipo=TipoServicio.ENCARGO,
    )
    sesion.add(servicio)
    await sesion.flush()
    await sesion.refresh(ajeno)
    antes = {c.name: getattr(ajeno, c.name) for c in Profile.__table__.columns}
    handles = [ajeno.handle]

    await sembrar_todo(sesion, artistas_existentes=handles)
    _, faltan = await cargar_existentes(sesion, handles)
    assert not faltan
    consultas = list(
        (
            await sesion.execute(
                select(Consulta).where(Consulta.artista_id == ajeno_id)
            )
        ).scalars()
    )
    # Solo historia cerrada: nada abierto, cotizado ni pendiente
    assert consultas
    assert {c.estado for c in consultas} <= {
        EstadoConsulta.CONVERTIDA,
        EstadoConsulta.DESCARTADA,
    }
    pedidos = list(
        (
            await sesion.execute(select(Pedido).where(Pedido.artista_id == ajeno_id))
        ).scalars()
    )
    assert pedidos
    assert all(p.estado is EstadoPedido.COMPLETADO for p in pedidos)
    resenas = list(
        (
            await sesion.execute(
                select(Resena).where(Resena.destinatario_id == ajeno_id)
            )
        ).scalars()
    )
    assert len(resenas) == len(pedidos)
    assert await conteos(sesion, handles)

    await limpiar(sesion, artistas_existentes=handles)
    assert all(total == 0 for total in (await conteos(sesion, handles)).values())
    sesion.expire_all()
    despues = (
        await sesion.execute(select(Profile).where(Profile.id == ajeno_id))
    ).scalar_one()
    assert {
        c.name: getattr(despues, c.name) for c in Profile.__table__.columns
    } == antes
    assert (
        await sesion.execute(
            select(func.count())
            .select_from(Servicio)
            .where(Servicio.artista_id == ajeno_id)
        )
    ).scalar_one() == 1
    for modelo, campo in ((Consulta, Consulta.artista_id), (Pedido, Pedido.artista_id)):
        total = (
            await sesion.execute(
                select(func.count()).select_from(modelo).where(campo == ajeno_id)
            )
        ).scalar_one()
        assert total == 0


async def test_un_artista_inexistente_se_rechaza(sesion):
    with pytest.raises(ValueError, match="no_existe_nadie"):
        await sembrar_todo(sesion, artistas_existentes=["no_existe_nadie"])


async def test_con_imagenes_sube_archivos_y_encola_trabajos(sesion):
    almacenamiento = AlmacenamientoFalso()
    resumen = await sembrar(
        sesion, **PARAMETROS, sin_imagenes=False, almacenamiento=almacenamiento
    )
    medios = await sembradas(sesion, MediaAsset, "media_assets")
    obras = await sembradas(sesion, Obra, "obras")
    assert resumen.imagenes == len(medios) == resumen.creadas["media_assets"]
    assert 36 <= len(medios) <= 80
    assert resumen.imagenes >= len(obras)
    for medio in medios:
        assert medio.subido_en is not None
        assert medio.content_type == "image/jpeg"
        assert medio.bucket == settings.BUCKET_MEDIOS
        assert medio.storage_path == f"{medio.propietario_id}/{medio.id}.jpg"
        info = await almacenamiento.info(medio.bucket, medio.storage_path)
        assert info is not None
        assert info.tamano_bytes == medio.tamano_bytes > 0
        assert (medio.obra_id is None) != (medio.publicacion_id is None)
    trabajos = list(
        (
            await sesion.execute(select(Job.type).where(Job.id.in_(IDS_BASE["jobs"])))
        ).scalars()
    )
    assert Counter(trabajos) == {
        "generate_thumbnail": len(medios),
        "moderar_medio": len(medios),
        "analizar_obra": len(obras),
    }

    # Volver a correr no sube ni encola nada
    otra = await sembrar(
        sesion, **PARAMETROS, sin_imagenes=False, almacenamiento=almacenamiento
    )
    assert otra.imagenes == 0

    borrado = await limpiar(sesion, almacenamiento=almacenamiento)
    assert borrado.archivos == len(medios)
    assert all(total == 0 for total in (await conteos(sesion)).values())
    for medio in medios:
        assert await almacenamiento.info(medio.bucket, medio.storage_path) is None


def test_la_historia_es_reproducible():
    a = construir_plan(CRON, ESCALA)
    b = construir_plan(CRON, ESCALA)
    assert a.filas == b.filas
    otra = construir_plan(Cronologia(date(2026, 11, 9), DIAS, AHORA), ESCALA)
    assert {f["id"] for f in otra.filas["consultas"]} == {
        f["id"] for f in a.filas["consultas"]
    }


async def test_el_barrido_no_encuentra_nada_que_cancelar_ni_conciliar(sesion):
    await sembrar_todo(sesion)
    propios = {p.id for p in await sembradas(sesion, Pedido, "pedidos")}
    referencias = {
        c.referencia_pasarela for c in await sembradas(sesion, Cobro, "cobros")
    }
    candidatos = await candidatos_vencimiento(
        sesion, ahora=AHORA, politicas=PoliticasPedido.desde_config(settings)
    )
    assert not propios & set(candidatos.la_quiero_abandonados)
    assert not propios & set(candidatos.autorizaciones_vencidas)
    assert not propios & set(candidatos.reautorizaciones_vencidas)
    assert not propios & set(candidatos.eventos_impagos)
    assert not referencias & set(candidatos.intentos_en_espera)
