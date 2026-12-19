"""Borra de una base las cuentas de prueba (`prueba_*`) con todo lo suyo.

Uso, desde backend/ y con las variables de entorno de la base a limpiar:

    python -m scripts.limpiar_cuentas_prueba [--confirmar] [--sin-auth]

Sin `--confirmar` solo imprime lo que borraria. Con `--confirmar` borra todo en
una transaccion y, despues del commit, quita los archivos de Storage y, salvo
`--sin-auth`, los usuarios de Supabase Auth.

Selecciona unicamente perfiles cuyo handle empieza con `prueba_`. Todo borrado
filtra por los ids que se calculan antes, nunca por una tabla entera. Si una
consulta, un pedido o una resena une una cuenta de prueba con una que no lo
es, se detiene y lista el cruce sin borrar nada. Se niega a correr en
produccion.
"""

import argparse
import asyncio
import logging
import sys
import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field

import httpx
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from src.core.config import ENTORNOS_PRODUCCION, settings
from src.models import (
    AccionModeracion,
    Cobro,
    Comentario,
    Consulta,
    Disputa,
    Entregable,
    Follow,
    Job,
    LedgerEntry,
    MediaAsset,
    MeGustaComentario,
    Mensaje,
    Obra,
    Pedido,
    PostView,
    Profile,
    Publicacion,
    Reaccion,
    Reporte,
    Resena,
    Servicio,
)
from src.storage import Almacenamiento, ErrorAlmacenamiento, obtener_almacenamiento

logger = logging.getLogger(__name__)

PREFIJO_HANDLE = "prueba_"
TAMANO_LOTE = 1000
ARCHIVOS_POR_LLAMADA = 100
TIEMPO_AUTH_SEGUNDOS = 15

# Tablas en el orden en que se borran: de lo que cuelga a lo que es colgado
TABLAS: dict[str, type] = {
    "jobs": Job,
    "reportes": Reporte,
    "acciones_moderacion": AccionModeracion,
    "me_gusta_comentarios": MeGustaComentario,
    "comentarios": Comentario,
    "reacciones": Reaccion,
    "post_views": PostView,
    "resenas": Resena,
    "disputas": Disputa,
    "entregables": Entregable,
    "ledger_entries": LedgerEntry,
    "cobros": Cobro,
    "pedidos": Pedido,
    "mensajes": Mensaje,
    "consultas": Consulta,
    "follows": Follow,
    "media_assets": MediaAsset,
    "publicaciones": Publicacion,
    "obras": Obra,
    "servicios": Servicio,
    "profiles": Profile,
}


class CruceConCuentaNormal(Exception):
    """Algo une una cuenta de prueba con una que no lo es."""

    def __init__(self, cruces: Sequence[str]) -> None:
        super().__init__(f"{len(cruces)} cruces con cuentas que no son de prueba")
        self.cruces = list(cruces)


@dataclass
class Plan:
    """Lo que se borraria: ids por tabla, handles y archivos de Storage."""

    handles: dict[uuid.UUID, str] = field(default_factory=dict)
    ids: dict[str, list[uuid.UUID]] = field(
        default_factory=lambda: {tabla: [] for tabla in TABLAS}
    )
    archivos: list[tuple[str, str]] = field(default_factory=list)
    cruces: list[str] = field(default_factory=list)

    def conteos(self) -> dict[str, int]:
        return {tabla: len(ids) for tabla, ids in self.ids.items()}


@dataclass
class Resumen:
    borradas: dict[str, int] = field(default_factory=dict)
    archivos: int = 0
    usuarios_auth: int = 0
    fallos_auth: list[uuid.UUID] = field(default_factory=list)


def _en_lotes[T](valores: Sequence[T], tamano: int = TAMANO_LOTE) -> list[Sequence[T]]:
    return [valores[d : d + tamano] for d in range(0, len(valores), tamano)]


async def _ids(session: AsyncSession, columna, condicion) -> list[uuid.UUID]:
    """Los ids de una consulta, sin repetir y en orden estable."""
    filas = await session.execute(select(columna).where(condicion))
    return sorted(set(filas.scalars()))


def verificar_entorno() -> None:
    entorno = settings.ENVIRONMENT.strip().lower()
    if entorno in ENTORNOS_PRODUCCION:
        raise ValueError(
            f"Este script no corre con ENVIRONMENT={entorno}: borra cuentas enteras"
        )


# Plan


async def planear(session: AsyncSession) -> Plan:
    """Calcula todo lo que colgaria de las cuentas de prueba. No borra nada."""
    plan = Plan()
    filas = await session.execute(
        select(Profile.id, Profile.handle)
        .where(Profile.handle.startswith(PREFIJO_HANDLE, autoescape=True))
        .order_by(Profile.handle)
    )
    plan.handles = {fila.id: fila.handle for fila in filas}
    perfiles = list(plan.handles)
    if not perfiles:
        return plan
    ids = plan.ids
    ids["profiles"] = perfiles

    ids["servicios"] = await _ids(
        session, Servicio.id, Servicio.artista_id.in_(perfiles)
    )
    ids["obras"] = await _ids(session, Obra.id, Obra.artista_id.in_(perfiles))
    ids["publicaciones"] = await _ids(
        session, Publicacion.id, Publicacion.artista_id.in_(perfiles)
    )
    ids["follows"] = await _ids(
        session,
        Follow.id,
        or_(Follow.seguidor_id.in_(perfiles), Follow.seguido_id.in_(perfiles)),
    )

    # Medios: los de sus cuentas, obras y publicaciones
    medios = await session.execute(
        select(
            MediaAsset.id,
            MediaAsset.bucket,
            MediaAsset.storage_path,
            MediaAsset.thumbnail_path,
        ).where(
            or_(
                MediaAsset.propietario_id.in_(perfiles),
                MediaAsset.obra_id.in_(ids["obras"]),
                MediaAsset.publicacion_id.in_(ids["publicaciones"]),
            )
        )
    )
    for medio_id, bucket, ruta, miniatura in medios:
        ids["media_assets"].append(medio_id)
        plan.archivos.append((bucket, ruta))
        if miniatura:
            plan.archivos.append((bucket, miniatura))
    ids["media_assets"].sort()

    # Comentarios y reacciones: los que hicieron y los que recibe su contenido
    ids["comentarios"] = await _ids(
        session,
        Comentario.id,
        or_(
            Comentario.profile_id.in_(perfiles),
            Comentario.publicacion_id.in_(ids["publicaciones"]),
        ),
    )
    # Las respuestas cuelgan en cascada de su comentario: se cuentan tambien
    respuestas = await _ids(
        session,
        Comentario.id,
        Comentario.respuesta_a_id.in_(ids["comentarios"]),
    )
    ids["comentarios"] = sorted({*ids["comentarios"], *respuestas})
    ids["me_gusta_comentarios"] = await _ids(
        session,
        MeGustaComentario.id,
        or_(
            MeGustaComentario.profile_id.in_(perfiles),
            MeGustaComentario.comentario_id.in_(ids["comentarios"]),
        ),
    )
    ids["reacciones"] = await _ids(
        session,
        Reaccion.id,
        or_(
            Reaccion.profile_id.in_(perfiles),
            Reaccion.publicacion_id.in_(ids["publicaciones"]),
        ),
    )
    ids["post_views"] = await _ids(
        session,
        PostView.id,
        or_(
            PostView.profile_id.in_(perfiles),
            PostView.publicacion_id.in_(ids["publicaciones"]),
        ),
    )

    await _planear_operaciones(session, plan)
    await _planear_cruces(session, plan)
    return plan


async def _planear_operaciones(session: AsyncSession, plan: Plan) -> None:
    """Consultas, pedidos y lo que cuelga de ellos, y lo de moderacion."""
    ids, perfiles = plan.ids, list(plan.handles)
    ids["consultas"] = await _ids(
        session,
        Consulta.id,
        or_(
            Consulta.cliente_id.in_(perfiles),
            Consulta.artista_id.in_(perfiles),
            Consulta.obra_id.in_(ids["obras"]),
            Consulta.servicio_id.in_(ids["servicios"]),
        ),
    )
    ids["mensajes"] = await _ids(
        session,
        Mensaje.id,
        or_(
            Mensaje.consulta_id.in_(ids["consultas"]),
            Mensaje.remitente_id.in_(perfiles),
        ),
    )
    ids["pedidos"] = await _ids(
        session,
        Pedido.id,
        or_(
            Pedido.cliente_id.in_(perfiles),
            Pedido.artista_id.in_(perfiles),
            Pedido.consulta_id.in_(ids["consultas"]),
            Pedido.obra_id.in_(ids["obras"]),
        ),
    )
    ids["cobros"] = await _ids(session, Cobro.id, Cobro.pedido_id.in_(ids["pedidos"]))
    ids["ledger_entries"] = await _ids(
        session,
        LedgerEntry.id,
        or_(
            LedgerEntry.pedido_id.in_(ids["pedidos"]),
            LedgerEntry.cobro_id.in_(ids["cobros"]),
            LedgerEntry.profile_id.in_(perfiles),
        ),
    )
    ids["entregables"] = await _ids(
        session,
        Entregable.id,
        or_(
            Entregable.pedido_id.in_(ids["pedidos"]),
            Entregable.media_asset_id.in_(ids["media_assets"]),
        ),
    )
    ids["disputas"] = await _ids(
        session,
        Disputa.id,
        or_(
            Disputa.pedido_id.in_(ids["pedidos"]),
            Disputa.abierta_por_id.in_(perfiles),
            Disputa.resuelta_por_id.in_(perfiles),
        ),
    )
    ids["resenas"] = await _ids(
        session,
        Resena.id,
        or_(
            Resena.pedido_id.in_(ids["pedidos"]),
            Resena.autor_id.in_(perfiles),
            Resena.destinatario_id.in_(perfiles),
        ),
    )

    # Los trabajos de sus medios y obras
    medio_txt = [str(i) for i in ids["media_assets"]]
    obra_txt = [str(i) for i in ids["obras"]]
    ids["jobs"] = await _ids(
        session,
        Job.id,
        or_(
            Job.payload["medio_id"].astext.in_(medio_txt),
            Job.payload["obra_id"].astext.in_(obra_txt),
        ),
    )

    # Reportes que hicieron o que apuntan a su contenido, y lo que moderacion
    # anoto sobre ese contenido
    objetivos = [
        *plan.handles,
        *ids["obras"],
        *ids["publicaciones"],
        *ids["media_assets"],
        *ids["comentarios"],
        *ids["servicios"],
    ]
    ids["reportes"] = await _ids(
        session,
        Reporte.id,
        or_(Reporte.reportante_id.in_(perfiles), Reporte.objetivo_id.in_(objetivos)),
    )
    ids["acciones_moderacion"] = await _ids(
        session, AccionModeracion.id, AccionModeracion.objetivo_id.in_(objetivos)
    )


async def _planear_cruces(session: AsyncSession, plan: Plan) -> None:
    """Lo que une una cuenta de prueba con otra que no lo es."""
    perfiles = set(plan.handles)
    ids = plan.ids
    propios = {tabla: set(valores) for tabla, valores in ids.items()}

    def cruce(descripcion: str, *extremos: uuid.UUID | None) -> None:
        # Un extremo ausente (obra o servicio sin definir) no cuenta como cuenta
        presentes = [e for e in extremos if e is not None]
        if not all(e in perfiles for e in presentes):
            plan.cruces.append(descripcion)

    consultas = await session.execute(
        select(Consulta.id, Consulta.cliente_id, Consulta.artista_id).where(
            Consulta.id.in_(ids["consultas"])
        )
    )
    for consulta_id, cliente_id, artista_id in consultas:
        cruce(f"consulta {consulta_id}", cliente_id, artista_id)

    pedidos = await session.execute(
        select(
            Pedido.id, Pedido.cliente_id, Pedido.artista_id, Pedido.consulta_id
        ).where(Pedido.id.in_(ids["pedidos"]))
    )
    for pedido_id, cliente_id, artista_id, consulta_id in pedidos:
        cruce(f"pedido {pedido_id}", cliente_id, artista_id)
        if consulta_id not in propios["consultas"]:
            plan.cruces.append(f"pedido {pedido_id} con una consulta ajena")

    resenas = await session.execute(
        select(Resena.id, Resena.autor_id, Resena.destinatario_id).where(
            Resena.id.in_(ids["resenas"])
        )
    )
    for resena_id, autor_id, destinatario_id in resenas:
        cruce(f"resena {resena_id}", autor_id, destinatario_id)

    # Piezas sueltas de otra cuenta metidas en algo que se borra
    mensajes = await session.execute(
        select(Mensaje.id, Mensaje.remitente_id).where(Mensaje.id.in_(ids["mensajes"]))
    )
    for mensaje_id, remitente_id in mensajes:
        cruce(f"mensaje {mensaje_id}", remitente_id)
    disputas = await session.execute(
        select(Disputa.id, Disputa.abierta_por_id, Disputa.resuelta_por_id).where(
            Disputa.id.in_(ids["disputas"])
        )
    )
    for disputa_id, abierta_por_id, resuelta_por_id in disputas:
        cruce(f"disputa {disputa_id}", abierta_por_id, resuelta_por_id)
    asientos = await session.execute(
        select(LedgerEntry.id, LedgerEntry.profile_id, LedgerEntry.pedido_id).where(
            LedgerEntry.id.in_(ids["ledger_entries"])
        )
    )
    for asiento_id, profile_id, pedido_id in asientos:
        cruce(f"asiento {asiento_id}", profile_id)
        if pedido_id is not None and pedido_id not in propios["pedidos"]:
            plan.cruces.append(f"asiento {asiento_id} con un pedido ajeno")
    entregables = await session.execute(
        select(Entregable.id, Entregable.pedido_id, Entregable.media_asset_id).where(
            Entregable.id.in_(ids["entregables"])
        )
    )
    for entregable_id, pedido_id, medio_id in entregables:
        if (
            pedido_id not in propios["pedidos"]
            or medio_id not in propios["media_assets"]
        ):
            plan.cruces.append(f"entregable {entregable_id}")
    plan.cruces.sort()


# Borrado


async def borrar(session: AsyncSession, plan: Plan) -> dict[str, int]:
    """Borra todo lo del plan, en el orden de `TABLAS`. No hace commit."""
    if plan.cruces:
        raise CruceConCuentaNormal(plan.cruces)
    borradas: dict[str, int] = {}
    for tabla, modelo in TABLAS.items():
        total = 0
        for lote in _en_lotes(plan.ids[tabla]):
            resultado = await session.execute(
                delete(modelo).where(modelo.id.in_(lote)).returning(modelo.id)
            )
            total += len(resultado.all())
        borradas[tabla] = total
    return borradas


async def correr(session: AsyncSession, *, confirmar: bool) -> tuple[Plan, Resumen]:
    """Planea y, con `confirmar`, borra. Sin commit: lo cierra quien llama."""
    plan = await planear(session)
    resumen = Resumen()
    if plan.cruces:
        raise CruceConCuentaNormal(plan.cruces)
    if confirmar:
        resumen.borradas = await borrar(session, plan)
    return plan, resumen


# Despues del commit


async def borrar_archivos(
    almacenamiento: Almacenamiento, archivos: Sequence[tuple[str, str]]
) -> int:
    """Quita los archivos de Storage. Una falla no detiene lo demas."""
    por_bucket: dict[str, list[str]] = {}
    for bucket, ruta in archivos:
        por_bucket.setdefault(bucket, []).append(ruta)
    borrados = 0
    for bucket, rutas in por_bucket.items():
        for lote in _en_lotes(rutas, ARCHIVOS_POR_LLAMADA):
            try:
                await almacenamiento.borrar(bucket, lote)
            except ErrorAlmacenamiento as exc:
                logger.warning(
                    "No se pudieron borrar archivos de %s: %s",
                    bucket,
                    type(exc).__name__,
                )
            else:
                borrados += len(lote)
    return borrados


async def borrar_usuarios_auth(
    usuarios: Sequence[uuid.UUID],
    *,
    transporte: httpx.AsyncBaseTransport | None = None,
) -> tuple[int, list[uuid.UUID]]:
    """Borra cada usuario en Supabase Auth. El 404 cuenta como exito."""
    clave = settings.SUPABASE_SERVICE_KEY
    if not clave:
        raise ValueError("Falta SUPABASE_SERVICE_KEY para borrar en Supabase Auth")
    base = str(settings.SUPABASE_URL).rstrip("/")
    encabezados = {"apikey": clave, "Authorization": f"Bearer {clave}"}
    borrados, fallidos = 0, []
    async with httpx.AsyncClient(
        headers=encabezados, timeout=TIEMPO_AUTH_SEGUNDOS, transport=transporte
    ) as cliente:
        for usuario in usuarios:
            try:
                r = await cliente.delete(f"{base}/auth/v1/admin/users/{usuario}")
            except httpx.HTTPError as exc:
                logger.warning("Auth no respondio: %s", type(exc).__name__)
                fallidos.append(usuario)
                continue
            if r.is_success or r.status_code == httpx.codes.NOT_FOUND:
                borrados += 1
            else:
                logger.warning("Auth rechazo el borrado: HTTP %s", r.status_code)
                fallidos.append(usuario)
    return borrados, fallidos


# Linea de comandos


def salida(texto: str = "") -> None:
    sys.stdout.write(texto + "\n")


def mostrar_plan(plan: Plan, *, confirmado: bool) -> None:
    salida(f"Cuentas de prueba: {len(plan.handles)}")
    for handle in plan.handles.values():
        salida(f"  {handle}")
    salida("Se borra:" if confirmado else "Se borraria (falta --confirmar):")
    for tabla, cantidad in plan.conteos().items():
        if cantidad:
            salida(f"  {tabla:<22}{cantidad:>6}")
    salida(f"  archivos en Storage   {len(plan.archivos):>6}")


def mostrar_resumen(resumen: Resumen, *, con_auth: bool) -> None:
    salida("Resumen:")
    salida(f"  filas borradas        {sum(resumen.borradas.values()):>6}")
    salida(f"  archivos en Storage   {resumen.archivos:>6}")
    if con_auth:
        salida(f"  usuarios en Auth      {resumen.usuarios_auth:>6}")
        for usuario in resumen.fallos_auth:
            salida(f"  Auth fallo con {usuario}")
    else:
        salida("  usuarios en Auth      omitidos (--sin-auth)")


def leer_argumentos(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="python -m scripts.limpiar_cuentas_prueba",
        description="Borra las cuentas prueba_* con todo lo suyo.",
    )
    parser.add_argument("--confirmar", action="store_true")
    parser.add_argument("--sin-auth", action="store_true")
    return parser.parse_args(argv)


async def principal(
    args: argparse.Namespace,
    *,
    almacenamiento: Callable[[], Almacenamiento] = obtener_almacenamiento,
) -> int:
    """Devuelve el codigo de salida: 0 bien, 1 con cruces o fallas en Auth."""
    verificar_entorno()
    if args.confirmar and not args.sin_auth and not settings.SUPABASE_SERVICE_KEY:
        raise ValueError("Falta SUPABASE_SERVICE_KEY: usa --sin-auth o definila")
    engine = create_async_engine(
        str(settings.DATABASE_URL), connect_args={"prepare_threshold": None}
    )
    try:
        async with AsyncSession(engine, expire_on_commit=False) as session:
            try:
                plan, resumen = await correr(session, confirmar=args.confirmar)
            except CruceConCuentaNormal as exc:
                salida("Se detiene sin borrar nada: hay cruces con cuentas normales.")
                for cruce in exc.cruces:
                    salida(f"  {cruce}")
                return 1
            mostrar_plan(plan, confirmado=args.confirmar)
            if not args.confirmar:
                return 0
            await session.commit()
    finally:
        await engine.dispose()

    resumen.archivos = await borrar_archivos(almacenamiento(), plan.archivos)
    if not args.sin_auth:
        resumen.usuarios_auth, resumen.fallos_auth = await borrar_usuarios_auth(
            list(plan.handles)
        )
    mostrar_resumen(resumen, con_auth=not args.sin_auth)
    return 1 if resumen.fallos_auth else 0


def main(argv: Sequence[str] | None = None) -> None:
    args = leer_argumentos(argv)
    # psycopg asincrono no funciona con el loop Proactor de Windows
    try:
        codigo = asyncio.run(principal(args), loop_factory=asyncio.SelectorEventLoop)
    except ValueError as exc:
        sys.exit(f"Error: {exc}")
    sys.exit(codigo)


if __name__ == "__main__":
    main()
