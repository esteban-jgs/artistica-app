"""Siembra unos 90 dias de historia creible para el analisis de datos.

Uso, desde backend/ y con las variables de entorno de la base que se quiere
sembrar:

    python -m scripts.sembrar_historia [--hasta 2026-11-09] [--dias 90]
        [--escala 1.0] [--limpiar] [--sin-imagenes]
        [--artistas-existentes handle1,handle2]

Es reproducible: todo sale de un generador con semilla fija y todo id es un
uuid5 con un namespace fijo, asi que correrlo dos veces no duplica nada. Nunca
toca una fila que no creo: los perfiles existentes solo reciben historia
cerrada, y `--limpiar` borra unicamente los ids que este script calcula.

La gente (12 artistas y 40 clientes) no depende de `--escala`: la escala
multiplica la actividad. Asi los ids a borrar no dependen de los parametros.

El dinero respeta las invariantes del dominio. Ningun cobro queda autorizado ni
ningun pedido en vista previa, porque el barrido de vencimientos le preguntaria
a la pasarela simulada por una referencia que no conoce, y ningun evento queda
con la fecha cumplida y el saldo sin pagar, porque el barrido lo cancelaria.
"""

import argparse
import asyncio
import colorsys
import io
import logging
import random
import sys
import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

from PIL import Image, ImageDraw, ImageFilter, ImageOps
from sqlalchemy import delete, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from src.core.config import settings
from src.domain.enums import (
    EstadoCobro,
    EstadoConsulta,
    EstadoMedia,
    EstadoObra,
    EstadoOnboarding,
    EstadoPedido,
    PlanArtista,
    RolPerfil,
    TipoCobro,
    TipoPedido,
    TipoReaccion,
    TipoServicio,
)
from src.domain.metricas import dia_local
from src.domain.pedidos import dividir_monto, porcentaje_de
from src.models import (
    AccionModeracion,
    Cobro,
    Consulta,
    Follow,
    Job,
    LedgerEntry,
    MediaAsset,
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
from src.services.catalogo import TRABAJO_ANALIZAR_OBRA
from src.services.ledger import CAPTURA, REEMBOLSO
from src.services.medios import TRABAJO_MINIATURA, TRABAJO_MODERAR_MEDIO
from src.storage import Almacenamiento, ErrorAlmacenamiento, obtener_almacenamiento

logger = logging.getLogger(__name__)

NAMESPACE_SEMILLA = uuid.UUID("7d1f3c52-9a4e-5b86-8c21-4f0e6a9d3b17")
SEMILLA_ALEATORIA = "artistica-historia-v1"
HASTA_POR_DEFECTO = date(2026, 11, 9)
DIAS_POR_DEFECTO = 90

# Costa Rica no tiene horario de verano: es siempre UTC-6
DESFASE_CR = timedelta(hours=6)
VENTANA_DISPUTA = timedelta(days=settings.DIAS_VENTANA_DISPUTA)
PREFIJO_REFERENCIA = "semilla_"
PASARELA = "falsa"
CENTAVOS = Decimal("0.01")
CERO = Decimal(0)

# Volumen con escala 1
N_ARTISTAS = 12
N_CLIENTES = 40
CONSULTAS_BASE = 140
CONSULTAS_EXISTENTE_BASE = 6
PROBABILIDAD_CONVERSION = 0.38
PROBABILIDAD_VENTA_OBRA = 0.30
PROBABILIDAD_RESENA = 0.85

# Techos para calcular los ids de `--limpiar` sin depender de los parametros
TOPE_CONSULTAS = 3000
TOPE_CONSULTAS_EXISTENTE = 200
TOPE_MENSAJES = 6
SERVICIOS_POR_ARTISTA = 2
OBRAS_POR_ARTISTA = 3
PUBLICACIONES_POR_ARTISTA = 4
VISTAS_POR_PAR = 2

TABLAS: dict[str, type] = {
    "profiles": Profile,
    "servicios": Servicio,
    "obras": Obra,
    "publicaciones": Publicacion,
    "media_assets": MediaAsset,
    "follows": Follow,
    "reacciones": Reaccion,
    "post_views": PostView,
    "consultas": Consulta,
    "mensajes": Mensaje,
    "pedidos": Pedido,
    "cobros": Cobro,
    "ledger_entries": LedgerEntry,
    "resenas": Resena,
    "jobs": Job,
}
TABLAS_DE_IMAGENES = frozenset({"media_assets", "jobs"})
TAMANO_LOTE = 800

TARIFAS = {
    PlanArtista.TALLER: settings.TARIFA_TALLER_PORCENTAJE,
    PlanArtista.ESTUDIO: settings.TARIFA_ESTUDIO_PORCENTAJE,
}

# Datos de la gente

ARTISTAS = (
    ("maria_trazos", "María Fernanda Quesada", ("Dibujantes", "Pintores"), "San José"),
    ("andres_barro", "Andrés Mora Rojas", ("Artesanos", "Escultores"), "Cartago"),
    ("lucia_lente", "Lucía Solano", ("Fotógrafos", "Dibujantes"), "Heredia"),
    ("kevin_acuarela", "Kevin Araya", ("Pintores", "Dibujantes"), "Alajuela"),
    (
        "paula_ceramica",
        "Paula Chaves Brenes",
        ("Artesanos", "Escultores", "Pintores"),
        "Guanacaste",
    ),
    ("jose_pentagrama", "José Pablo Vargas", ("Músicos", "Artesanos"), "Limón"),
    (
        "daniela_retrato",
        "Daniela Campos",
        ("Dibujantes", "Pintores", "Fotógrafos"),
        "Puntarenas",
    ),
    ("marco_madera", "Marco Jiménez", ("Escultores", "Artesanos"), "San José"),
    ("sofia_murales", "Sofía Alvarado", ("Pintores", "Artesanos"), "Alajuela"),
    ("ricardo_cuerdas", "Ricardo Salazar", ("Músicos", "Fotógrafos"), "Heredia"),
    ("fabiola_tinta", "Fabiola Cordero", ("Dibujantes", "Artesanos"), "Cartago"),
    ("gabriel_oleo", "Gabriel Murillo", ("Pintores", "Escultores"), "Limón"),
)

BIOS = (
    "Hago arte a mano desde hace años y cada pieza sale de mi taller con mucho "
    "cariño. Escribime si tenés una idea.",
    "Me inspiran la naturaleza y la gente de mi comunidad. Trabajo por encargo "
    "y también tengo obras listas.",
    "Autodidacta, con ganas de que más personas tengan arte hecho a mano en su "
    "casa. Pura vida.",
    "Mi trabajo mezcla lo tradicional con lo moderno. Acepto encargos pequeños "
    "y proyectos grandes.",
)

NOMBRES = (
    "Carlos",
    "Ana",
    "Luis",
    "Karla",
    "Diego",
    "Valeria",
    "Mario",
    "Gabriela",
    "Jorge",
    "Natalia",
    "Esteban",
    "Mónica",
    "Pablo",
    "Silvia",
    "Alonso",
    "Priscilla",
    "Randall",
    "Tatiana",
    "Óscar",
    "Melissa",
)
APELLIDOS = (
    "Vega",
    "Rodríguez",
    "Monge",
    "Hernández",
    "Soto",
    "Ulate",
    "Zúñiga",
    "Picado",
    "Bolaños",
    "Arce",
    "Segura",
    "Castro",
    "Barrantes",
    "Cubero",
    "Mata",
    "Villalobos",
    "Esquivel",
    "Fonseca",
    "Rojas",
    "Navarro",
)
PROVINCIAS_CLIENTES = (
    ("San José", 30),
    ("Alajuela", 18),
    ("Heredia", 16),
    ("Cartago", 12),
    ("Guanacaste", 8),
    ("Puntarenas", 8),
    ("Limón", 8),
)
SIN_TILDE = str.maketrans("áéíóúüñÁÉÍÓÚÜÑ", "aeiouunAEIOUUN")

# Catalogo por categoria: servicios (dos encargos y un evento), obras y
# publicaciones. Los textos son del estilo de cada categoria.

CATALOGO = {
    "Dibujantes": {
        "encargos": (
            (
                "Retrato a lápiz",
                "Retrato realista a partir de tus fotos de referencia, en papel "
                "de buena calidad.",
                (15000, 45000),
            ),
            (
                "Ilustración para tu marca",
                "Ilustración digital para emprendimientos, con tres propuestas "
                "de color.",
                (25000, 90000),
            ),
        ),
        "evento": (
            "Caricaturas en vivo",
            "Caricaturas en el momento para tu fiesta o actividad de empresa.",
            (60000, 180000),
        ),
        "obras": (
            ("Mercado de Heredia", "Tinta y acuarela sobre papel, serie de mercados."),
            ("Pareja bajo la lluvia", "Dibujo a lápiz de grafito, formato mediano."),
            ("Guarias en la ventana", "Ilustración con tinta china y toques de color."),
            ("Cerro de la Muerte", "Paisaje a carboncillo sobre papel texturizado."),
        ),
        "publicaciones": (
            "Terminé este retrato después de varias sesiones. Gracias por la "
            "confianza.",
            "Proceso de una ilustración nueva, del boceto a la tinta final.",
            "Esta semana abro espacio para dos encargos. Escribime por acá.",
            "Probando una paleta nueva en el cuaderno de bocetos.",
        ),
    },
    "Pintores": {
        "encargos": (
            (
                "Pintura al óleo a medida",
                "Cuadro al óleo sobre lienzo con el tema y los colores que elijás.",
                (45000, 160000),
            ),
            (
                "Acuarela de tu lugar favorito",
                "Acuarela de un paisaje o una casa que quiera recordar tu familia.",
                (20000, 70000),
            ),
        ),
        "evento": (
            "Pintura en vivo para tu boda",
            "Pinto la ceremonia en vivo y se la llevan en un cuadro terminado.",
            (120000, 350000),
        ),
        "obras": (
            ("Atardecer en Tamarindo", "Óleo sobre lienzo, luz de la tarde."),
            ("Mujer con sombrero", "Acrílico sobre tela, colores cálidos."),
            ("Bosque nuboso", "Acuarela con capas de verde y azul."),
            ("Volcán Arenal", "Óleo con espátula, textura marcada."),
        ),
        "publicaciones": (
            "Un cuadro más que sale del taller. Ya está listo para su casa nueva.",
            "Los colores de la tarde en Guanacaste no se pueden ignorar.",
            "Ando preparando una serie de paisajes para las próximas semanas.",
            "Gracias a quienes pasaron por la exposición del fin de semana.",
        ),
    },
    "Artesanos": {
        "encargos": (
            (
                "Cerámica utilitaria personalizada",
                "Juego de tazas o platos hechos a mano con el esmalte que prefirás.",
                (18000, 75000),
            ),
            (
                "Pieza de madera tallada",
                "Objeto decorativo o funcional tallado a mano en madera nacional.",
                (22000, 95000),
            ),
        ),
        "evento": (
            "Taller de cerámica para grupos",
            "Taller práctico para grupos pequeños, con materiales incluidos.",
            (80000, 220000),
        ),
        "obras": (
            ("Jarrón de barro cocido", "Hecho en torno y cocido a leña."),
            ("Tabla de madera de guanacaste", "Pieza única, acabado con aceite."),
            ("Móvil de cerámica", "Piezas pequeñas pintadas a mano."),
            ("Cesta de fibras naturales", "Tejida a mano con fibras de la zona."),
        ),
        "publicaciones": (
            "Salió la horneada de esta semana. Cada pieza queda distinta.",
            "Así se ve el torno antes de arrancar el día.",
            "Nuevos esmaltes en el taller, ya me cuentan cuál les gusta más.",
            "Gracias por el cariño en el último pedido, me alegra el día.",
        ),
    },
    "Escultores": {
        "encargos": (
            (
                "Escultura en arcilla",
                "Figura modelada a mano, cocida y lista para exhibir.",
                (35000, 140000),
            ),
            (
                "Figura en madera",
                "Escultura tallada con el motivo que me propongás.",
                (40000, 180000),
            ),
        ),
        "evento": (
            "Demostración de escultura en vivo",
            "Modelo una pieza durante tu evento para que la vean nacer.",
            (90000, 260000),
        ),
        "obras": (
            ("Tortuga baula", "Escultura en madera de cedro pulida a mano."),
            ("Abrazo", "Figura de arcilla con engobe, pieza única."),
            ("Quetzal en vuelo", "Talla en madera con detalles pintados."),
            ("Raíces", "Escultura abstracta en piedra de río."),
        ),
        "publicaciones": (
            "Un día más puliendo madera. Esta pieza ya casi está lista.",
            "Detalle de la última escultura, antes del acabado final.",
            "Me preguntan mucho cómo se hace. Aquí va un poco del proceso.",
            "Gracias a todos los que vinieron a la feria de arte.",
        ),
    },
    "Fotógrafos": {
        "encargos": (
            (
                "Sesión de retratos",
                "Sesión en exteriores, con veinte fotos editadas a color.",
                (30000, 90000),
            ),
            (
                "Fotografía de producto",
                "Fotos limpias para tu emprendimiento, listas para redes.",
                (25000, 80000),
            ),
        ),
        "evento": (
            "Cobertura fotográfica de eventos",
            "Cobertura completa de tu actividad, con galería digital.",
            (100000, 300000),
        ),
        "obras": (
            ("Neblina en Monteverde", "Impresión fine art sobre papel de algodón."),
            ("Pescador al amanecer", "Fotografía en blanco y negro, edición limitada."),
            ("Ciudad en movimiento", "Larga exposición nocturna en San José."),
            ("Colibrí", "Macro de un colibrí en pleno vuelo."),
        ),
        "publicaciones": (
            "Una luz así no se repite, por eso madrugué hoy.",
            "Mirada rápida a la sesión de ayer. Pronto más fotos.",
            "Compartiendo una de mis favoritas del año.",
            "Abro fechas para sesiones de fin de año.",
        ),
    },
    "Músicos": {
        "encargos": (
            (
                "Canción personalizada",
                "Canción original con letra sobre tu historia, grabada en "
                "estudio casero.",
                (60000, 200000),
            ),
            (
                "Arreglo musical",
                "Arreglo para voz y guitarra de la canción que me indiqués.",
                (25000, 90000),
            ),
        ),
        "evento": (
            "Música en vivo para tu evento",
            "Dos sets acústicos para bodas, cumpleaños y actividades.",
            (90000, 280000),
        ),
        "obras": (
            ("Marimba de bolsillo", "Instrumento pequeño hecho a mano."),
            ("Partitura ilustrada", "Partitura con ilustración, impresión limitada."),
            ("Ocarina de barro", "Ocarina afinada y decorada a mano."),
            ("Tambor de cuero", "Percusión artesanal, sonido cálido."),
        ),
        "publicaciones": (
            "Ensayando para el concierto del sábado. Los espero.",
            "Una idea que salió esta mañana, ahora a darle forma.",
            "Gracias por escuchar y por escribirme tantos mensajes lindos.",
            "Abro cupo para composiciones por encargo este mes.",
        ),
    },
}

LUGARES = (
    "Salón comunal de la zona",
    "Finca familiar a las afueras",
    "Casa de la familia",
    "Hotel boutique del centro",
    "Salón de eventos del pueblo",
)

# Textos de las conversaciones y reseñas. Sin teléfonos, contacto externo ni
# enlaces: la plataforma los avisa y la demo no debe mostrar ninguno.

ABRE_CLIENTE = (
    "Hola, qué bella tu obra. Me interesa {tema}, ¿tenés espacio este mes?",
    "Buenas, ando buscando {tema} y me encantó tu estilo. ¿Cómo se podría trabajar?",
    "Hola, ¿cómo estás? Quisiera consultarte por {tema}, es para un regalo.",
    "Pura vida, vi tus publicaciones y quisiera preguntarte por {tema}.",
)
RESPUESTA_ARTISTA = (
    "¡Hola! Muchas gracias por escribirme. Sí tengo espacio, ¿me contás más de "
    "la idea?",
    "Pura vida, gracias por el cariño. Para darte un precio justo necesito saber "
    "tamaño y fecha deseada.",
    "Hola, con mucho gusto. ¿Tenés alguna referencia o foto que me puedas mostrar?",
)
DETALLE_CLIENTE = (
    "Lo quiero para el mes que viene y de tamaño mediano. Es para el cumpleaños "
    "de mi mamá.",
    "Tengo unas fotos de referencia y me gustaría algo parecido a lo que "
    "subiste la semana pasada.",
    "Mi presupuesto anda cerca de lo que muestra tu servicio, pero puedo "
    "ajustarme si hace falta.",
)
PRECIO_ARTISTA = (
    "Perfecto, con eso ya puedo cotizarte. Te dejo la propuesta lista y si te "
    "parece la aceptás en la app.",
    "Dale, queda claro. Te preparo la cotización con el anticipo y vemos fechas.",
    "Gracias por los detalles. Te dejo la cotización; el pago queda protegido "
    "en la plataforma.",
)
CIERRE_CLIENTE = (
    "Muchas gracias, lo reviso con calma y te confirmo.",
    "Genial, me parece muy bien. Quedo pendiente de la cotización.",
    "Qué bueno, déjame consultarlo y te escribo.",
)
CIERRE_ARTISTA = (
    "Con gusto, cualquier duda me escribís.",
    "Perfecto, quedo pendiente. ¡Pura vida!",
)
BANCO_MENSAJES = (
    RESPUESTA_ARTISTA,
    DETALLE_CLIENTE,
    PRECIO_ARTISTA,
    CIERRE_CLIENTE,
    CIERRE_ARTISTA,
)

RESENAS_BUENAS = (
    "Quedó hermoso, tal como lo imaginaba. Muy buena comunicación en todo el proceso.",
    "Superó mis expectativas. Súper recomendada la persona, volvería a pedir.",
    "El trabajo llegó a tiempo y con muchísimo detalle. Gracias por el cuidado.",
    "Una experiencia muy bonita. Me fueron mostrando los avances y todo claro.",
    "Pieza única y de excelente calidad. Mi familia quedó fascinada.",
    "Muy profesional y amable. El pago protegido me dio mucha tranquilidad.",
)
RESENAS_NEUTRAS = (
    "El resultado está bien, aunque se atrasó un poco la entrega.",
    "Buen trabajo en general. Hubo un par de detalles que tuvimos que ajustar.",
)
RESENAS_MALAS = (
    "No era lo que esperaba y tardó más de lo acordado. Sí fue respetuoso el trato.",
    "El resultado se quedó corto frente a las referencias que mandé.",
)

DESCRIPCIONES_PEDIDO = (
    "Con las medidas y los colores que conversamos por el chat.",
    "Según las referencias que mandé, con un toque personal.",
    "Para regalar, con entrega antes de la fecha acordada.",
    "Adaptado al espacio de mi casa, como lo hablamos.",
)

# Distribucion de la actividad en la hora de Costa Rica (de 0 a 23)
PESOS_HORA = (
    1,
    0.5,
    0.3,
    0.2,
    0.2,
    0.4,
    1,
    1.8,
    2.4,
    2.8,
    3,
    3,
    3.2,
    3.2,
    3.4,
    3.8,
    4.5,
    5.5,
    6.5,
    7,
    7,
    6,
    4,
    2,
)

PESOS_ESTADO_ENCARGO = (
    (EstadoPedido.COMPLETADO, 66),
    (EstadoPedido.CANCELADO, 12),
    (EstadoPedido.RECHAZADO, 9),
    (EstadoPedido.COTIZADO, 5),
    (EstadoPedido.EN_PROCESO, 8),
)
PESOS_ESTADO_EVENTO = (
    (EstadoPedido.COMPLETADO, 55),
    (EstadoPedido.ANTICIPO_PAGADO, 25),
    (EstadoPedido.RECHAZADO, 10),
    (EstadoPedido.COTIZADO, 10),
)


# Identidad y azar


def uid(tipo: str, clave: str) -> uuid.UUID:
    return uuid.uuid5(NAMESPACE_SEMILLA, f"{tipo}:{clave}")


def azar(clave: str) -> random.Random:
    """Un generador por entidad: lo que se siembra de una no depende de las demas."""
    return random.Random(f"{SEMILLA_ALEATORIA}:{clave}")


def sin_tilde(texto: str) -> str:
    return texto.translate(SIN_TILDE)


def monto_redondo(rng: random.Random, minimo: int, maximo: int) -> Decimal:
    """Entre `minimo` y `maximo` colones, en pasos de quinientos."""
    pasos = rng.randint(minimo // 500, maximo // 500)
    return Decimal(pasos * 500).quantize(CENTAVOS)


def minutos(rng: random.Random, desde: int, hasta: int) -> timedelta:
    return timedelta(minutes=rng.randint(desde, hasta))


def dias_de(rng: random.Random, desde: int, hasta: int) -> timedelta:
    return timedelta(days=rng.uniform(desde, hasta))


def sortear[T](rng: random.Random, pesos: Sequence[tuple[T, int]]) -> T:
    return rng.choices([p[0] for p in pesos], weights=[p[1] for p in pesos])[0]


# Cronologia


class Cronologia:
    """Reparte instantes en la ventana: mas actividad al final, de tarde y de
    noche y en los fines de semana, siempre en UTC y pensando en Costa Rica."""

    def __init__(self, hasta: date, dias: int, ahora: datetime) -> None:
        if dias < 1:
            raise ValueError("--dias tiene que ser al menos 1")
        self.dias = dias
        self.ahora = ahora
        primer_dia = hasta - timedelta(days=dias - 1)
        # La medianoche de Costa Rica, vista en UTC
        self.inicio = datetime.combine(primer_dia, time.min, tzinfo=UTC) + DESFASE_CR
        self.fin = datetime.combine(hasta, time(23, 59, 59), tzinfo=UTC)
        self.tope = self.fin - timedelta(hours=1)
        self.primer_instante = min(self.inicio + timedelta(hours=12), self.tope)
        self.pesos_dia = [
            (1 + 1.6 * d / max(dias - 1, 1))
            * (1.45 if (primer_dia + timedelta(days=d)).weekday() in (4, 5, 6) else 1)
            for d in range(dias)
        ]

    def instante(self, rng: random.Random) -> datetime:
        dia = rng.choices(range(self.dias), weights=self.pesos_dia)[0]
        hora = rng.choices(range(24), weights=PESOS_HORA)[0]
        valor = self.inicio + timedelta(
            days=dia, hours=hora, minutes=rng.randrange(60), seconds=rng.randrange(60)
        )
        # Una hora tarde del ultimo dia cae ya en el dia UTC siguiente
        if valor > self.tope:
            valor -= timedelta(days=1)
        return max(valor, self.primer_instante)

    def instante_tras(self, rng: random.Random, minimo: datetime) -> datetime:
        for _ in range(12):
            valor = self.instante(rng)
            if valor >= minimo:
                return valor
        if minimo >= self.tope:
            return self.tope
        return minimo + (self.tope - minimo) * rng.random()

    def acotar(self, valor: datetime) -> datetime:
        return min(valor, self.fin)


# Plan: lo que se va a insertar, tabla por tabla


@dataclass
class ImagenPlan:
    medio_id: uuid.UUID
    clave: str
    estilo: int
    tono: float


@dataclass
class Plan:
    filas: dict[str, list[dict]] = field(
        default_factory=lambda: {tabla: [] for tabla in TABLAS}
    )
    imagenes: list[ImagenPlan] = field(default_factory=list)

    def agregar(self, tabla: str, fila: dict) -> None:
        self.filas[tabla].append(fila)

    def ids(self, tabla: str) -> list[uuid.UUID]:
        return [fila["id"] for fila in self.filas[tabla]]


@dataclass(frozen=True)
class Persona:
    clave: str
    id: uuid.UUID
    nombre: str
    creado: datetime
    plan: PlanArtista = PlanArtista.TALLER
    popularidad: float = 1.0
    existente: bool = False
    indice: int = 0


@dataclass(frozen=True)
class ServicioPlan:
    id: uuid.UUID
    artista: Persona
    tipo: TipoServicio
    titulo: str
    precio_base: Decimal
    creado: datetime


@dataclass
class ObraPlan:
    id: uuid.UUID
    clave: str
    artista: Persona
    titulo: str
    precio: Decimal | None
    creado: datetime
    estado: EstadoObra


@dataclass(frozen=True)
class PublicacionPlan:
    id: uuid.UUID
    clave: str
    artista: Persona
    creado: datetime


@dataclass(frozen=True)
class Existente:
    """Un perfil que ya estaba en la base. Solo se lee; nunca se modifica."""

    persona: Persona
    publicaciones: tuple[tuple[uuid.UUID, datetime], ...]


# Gente


def crear_artistas(plan: Plan, cron: Cronologia) -> list[Persona]:
    artistas = []
    for i, (handle, nombre, categorias, provincia) in enumerate(ARTISTAS):
        rng = azar(f"artista:{handle}")
        if i < 4:
            creado = cron.inicio + timedelta(hours=rng.uniform(0, 8) + 24 * i)
        else:
            creado = cron.inicio + dias_de(rng, 0, max(int(cron.dias * 0.4), 1))
        persona = Persona(
            clave=handle,
            id=uid("perfil", handle),
            nombre=nombre,
            creado=min(creado, cron.tope),
            plan=PlanArtista.ESTUDIO if i % 3 == 1 else PlanArtista.TALLER,
            popularidad=rng.uniform(0.6, 3.0),
            indice=i,
        )
        artistas.append(persona)
        plan.agregar(
            "profiles",
            {
                "id": persona.id,
                "handle": handle,
                "nombre": nombre,
                "bio": BIOS[i % len(BIOS)],
                "categorias": list(categorias),
                "provincia": provincia,
                "rol": RolPerfil.ARTISTA,
                "plan": persona.plan,
                "is_verified": i % 4 == 0,
                "pasarela_cuenta_id": f"{PREFIJO_REFERENCIA}cuenta_{handle}",
                "pasarela_onboarding": EstadoOnboarding.COMPLETADO,
                "created_at": persona.creado,
                "updated_at": persona.creado,
            },
        )
    return artistas


def crear_clientes(plan: Plan, cron: Cronologia) -> list[Persona]:
    clientes = []
    for i in range(N_CLIENTES):
        nombre = NOMBRES[i % len(NOMBRES)]
        apellido = APELLIDOS[(i * 3 + i // len(NOMBRES)) % len(APELLIDOS)]
        handle = sin_tilde(f"{nombre}_{apellido}").lower()
        rng = azar(f"cliente:{handle}")
        if i < 8:
            creado = cron.inicio + timedelta(hours=rng.uniform(0, 8) + 6 * i)
        else:
            creado = cron.instante(rng)
        creado = min(creado, cron.tope)
        provincia = sortear(rng, PROVINCIAS_CLIENTES)
        persona = Persona(
            clave=handle,
            id=uid("perfil", handle),
            nombre=f"{nombre} {apellido}",
            creado=creado,
            indice=i,
        )
        clientes.append(persona)
        plan.agregar(
            "profiles",
            {
                "id": persona.id,
                "handle": handle,
                "nombre": persona.nombre,
                "bio": None,
                "categorias": [],
                "provincia": provincia,
                "rol": RolPerfil.PUBLICO,
                "plan": PlanArtista.TALLER,
                "is_verified": False,
                "pasarela_cuenta_id": None,
                "pasarela_onboarding": EstadoOnboarding.NO_INICIADO,
                "created_at": creado,
                "updated_at": creado,
            },
        )
    return clientes


def categorias_de(handle: str) -> tuple[str, ...]:
    return next(a[2] for a in ARTISTAS if a[0] == handle)


# Catalogo y publicaciones


def crear_catalogo(
    plan: Plan, cron: Cronologia, artistas: list[Persona]
) -> tuple[list[ServicioPlan], list[ObraPlan], list[PublicacionPlan]]:
    servicios: list[ServicioPlan] = []
    obras: list[ObraPlan] = []
    publicaciones: list[PublicacionPlan] = []
    for artista in artistas:
        categorias = categorias_de(artista.clave)
        i = artista.indice
        _servicios_de(plan, artista, categorias, servicios)
        _obras_de(plan, cron, artista, categorias, obras)
        rng = azar(f"publicaciones:{artista.clave}")
        for k in range(rng.randint(2, PUBLICACIONES_POR_ARTISTA)):
            categoria = categorias[k % len(categorias)]
            textos = CATALOGO[categoria]["publicaciones"]
            minimo = artista.creado + timedelta(hours=3)
            obra_id = None
            if k == 0:
                # Muestra una obra, que ya tiene que existir a esa hora
                obra = obras[-OBRAS_POR_ARTISTA + (i + 1) % OBRAS_POR_ARTISTA]
                obra_id = obra.id
                minimo = max(minimo, obra.creado + timedelta(hours=2))
            creado = cron.instante_tras(rng, minimo)
            clave = f"{artista.clave}:{k}"
            publicacion = PublicacionPlan(uid("pub", clave), clave, artista, creado)
            publicaciones.append(publicacion)
            plan.agregar(
                "publicaciones",
                {
                    "id": publicacion.id,
                    "artista_id": artista.id,
                    "texto": textos[(i + k) % len(textos)],
                    "obra_id": obra_id,
                    "created_at": creado,
                    "updated_at": creado,
                },
            )
            _imagen(
                plan,
                cron,
                f"pub:{clave}",
                artista,
                "publicacion_id",
                publicacion.id,
                creado,
            )
    return servicios, obras, publicaciones


def _servicios_de(
    plan: Plan,
    artista: Persona,
    categorias: tuple[str, ...],
    servicios: list[ServicioPlan],
) -> None:
    i = artista.indice
    rng = azar(f"servicios:{artista.clave}")
    primera = CATALOGO[categorias[0]]
    opciones: list[tuple[TipoServicio, tuple]] = [
        (TipoServicio.ENCARGO, primera["encargos"][0])
    ]
    if i % 2 == 0:
        opciones.append((TipoServicio.EVENTO, CATALOGO[categorias[-1]]["evento"]))
    else:
        segunda = CATALOGO[categorias[1 % len(categorias)]]
        opciones.append((TipoServicio.ENCARGO, segunda["encargos"][1]))
    for k, (tipo, (titulo, descripcion, rango)) in enumerate(opciones):
        servicio = ServicioPlan(
            id=uid("servicio", f"{artista.clave}:{k}"),
            artista=artista,
            tipo=tipo,
            titulo=titulo,
            precio_base=monto_redondo(rng, *rango),
            creado=artista.creado + timedelta(minutes=10 + k),
        )
        servicios.append(servicio)
        plan.agregar(
            "servicios",
            {
                "id": servicio.id,
                "artista_id": artista.id,
                "titulo": titulo,
                "descripcion": descripcion,
                "precio_base": servicio.precio_base,
                "tipo": tipo,
                "activo": True,
                "created_at": servicio.creado,
                "updated_at": servicio.creado,
            },
        )


def _obras_de(
    plan: Plan,
    cron: Cronologia,
    artista: Persona,
    categorias: tuple[str, ...],
    obras: list[ObraPlan],
) -> None:
    i = artista.indice
    rng = azar(f"obras:{artista.clave}")
    for k in range(OBRAS_POR_ARTISTA):
        categoria = categorias[k % len(categorias)]
        banco = CATALOGO[categoria]["obras"]
        titulo, descripcion = banco[(i + k) % len(banco)]
        disponible = k > 0
        creado = cron.instante_tras(rng, artista.creado + timedelta(hours=2))
        clave = f"{artista.clave}:{k}"
        obra = ObraPlan(
            id=uid("obra", clave),
            clave=clave,
            artista=artista,
            titulo=titulo,
            precio=monto_redondo(rng, 12000, 180000) if disponible else None,
            creado=creado,
            estado=EstadoObra.DISPONIBLE if disponible else EstadoObra.EXHIBICION,
        )
        obras.append(obra)
        plan.agregar(
            "obras",
            {
                "id": obra.id,
                "artista_id": artista.id,
                "titulo": titulo,
                "descripcion": descripcion,
                "estado": obra.estado,
                "precio": obra.precio,
                "categorias": [categoria],
                "created_at": creado,
                "updated_at": creado,
            },
        )
        _imagen(
            plan, cron, f"obra:{clave}", artista, "obra_id", obra.id, creado, orden=0
        )
        plan.agregar(
            "jobs",
            _trabajo(
                cron, f"analizar:{clave}", TRABAJO_ANALIZAR_OBRA, "obra_id", obra.id
            ),
        )


def _trabajo(
    cron: Cronologia, clave: str, tipo: str, campo: str, destino: uuid.UUID
) -> dict:
    return {
        "id": uid("job", clave),
        "type": tipo,
        "payload": {campo: str(destino)},
        "status": "pending",
        "attempts": 0,
        "max_attempts": 3,
        "run_after": cron.ahora,
        "created_at": cron.ahora,
        "updated_at": cron.ahora,
    }


def _imagen(
    plan: Plan,
    cron: Cronologia,
    clave: str,
    artista: Persona,
    campo: str,
    destino: uuid.UUID,
    creado: datetime,
    *,
    orden: int | None = None,
) -> None:
    """El medio ya confirmado y sus trabajos. El archivo lo sube `sembrar`."""
    medio_id = uid("medio", clave)
    fila_destino = {"obra_id": None, "publicacion_id": None, campo: destino}
    plan.agregar(
        "media_assets",
        {
            "id": medio_id,
            "propietario_id": artista.id,
            **fila_destino,
            "orden": orden,
            "tipo": "imagen",
            "storage_path": f"{artista.id}/{medio_id}.jpg",
            "thumbnail_path": None,
            "estado": EstadoMedia.PENDIENTE,
            "bucket": settings.BUCKET_MEDIOS,
            "content_type": "image/jpeg",
            "tamano_bytes": None,
            "subido_en": creado,
            "created_at": creado,
            "updated_at": creado,
        },
    )
    plan.imagenes.append(
        ImagenPlan(medio_id, clave, artista.indice % 4, (artista.indice * 0.083) % 1)
    )
    plan.agregar(
        "jobs",
        _trabajo(cron, f"miniatura:{clave}", TRABAJO_MINIATURA, "medio_id", medio_id),
    )
    plan.agregar(
        "jobs",
        _trabajo(cron, f"moderar:{clave}", TRABAJO_MODERAR_MEDIO, "medio_id", medio_id),
    )


# Social


def crear_social(
    plan: Plan,
    cron: Cronologia,
    personas: list[Persona],
    artistas: list[Persona],
    publicaciones: list[PublicacionPlan],
    existentes: Iterable[Existente],
) -> None:
    for seguidor in personas:
        rng = azar(f"seguidos:{seguidor.clave}")
        pool = [a for a in artistas if a.id != seguidor.id]
        cantidad = rng.randint(1, 3) if seguidor in artistas else rng.randint(2, 6)
        elegidos: dict[uuid.UUID, Persona] = {}
        for _ in range(cantidad * 3):
            if len(elegidos) >= cantidad:
                break
            candidato = rng.choices(pool, weights=[a.popularidad for a in pool])[0]
            elegidos[candidato.id] = candidato
        for seguido in elegidos.values():
            minimo = max(seguidor.creado, seguido.creado) + timedelta(hours=1)
            creado = cron.instante_tras(rng, minimo)
            plan.agregar(
                "follows",
                {
                    "id": uid("follow", f"{seguidor.clave}:{seguido.clave}"),
                    "seguidor_id": seguidor.id,
                    "seguido_id": seguido.id,
                    "created_at": creado,
                    "updated_at": creado,
                },
            )
    clientes = [p for p in personas if p not in artistas]
    for publicacion in publicaciones:
        _reacciones_y_vistas(
            plan,
            cron,
            publicacion.id,
            publicacion.clave,
            publicacion.creado,
            personas,
            publicacion.artista.popularidad,
        )
    for existente in existentes:
        for pub_id, pub_creada in existente.publicaciones:
            _reacciones_y_vistas(
                plan,
                cron,
                pub_id,
                str(pub_id),
                pub_creada,
                clientes,
                1.0,
                solo_vistas=True,
            )


def _reacciones_y_vistas(
    plan: Plan,
    cron: Cronologia,
    pub_id: uuid.UUID,
    clave: str,
    creada: datetime,
    personas: list[Persona],
    popularidad: float,
    *,
    solo_vistas: bool = False,
) -> None:
    rng = azar(f"alcance:{clave}")
    candidatos = [p for p in personas if p.creado + timedelta(hours=1) <= creada]
    if not candidatos or creada >= cron.tope:
        return
    espectadores = rng.sample(
        candidatos, min(len(candidatos), int(rng.randint(4, 14) * popularidad))
    )
    for persona in espectadores:
        vista = cron.instante_tras(rng, creada)
        gusta = not solo_vistas and rng.random() < 0.55
        for k in range(VISTAS_POR_PAR):
            if k == 1 and rng.random() > 0.3:
                break
            momento = vista if k == 0 else vista + dias_de(rng, 1, 6)
            if momento > cron.fin:
                break
            plan.agregar(
                "post_views",
                {
                    "id": uid("vista", f"{clave}:{persona.clave}:{k}"),
                    "publicacion_id": pub_id,
                    "profile_id": persona.id,
                    "dia": dia_local(momento),
                    "created_at": momento,
                    "updated_at": momento,
                },
            )
        if gusta:
            momento = cron.acotar(vista + minutos(rng, 1, 30))
            plan.agregar(
                "reacciones",
                {
                    "id": uid("reaccion", f"{clave}:{persona.clave}"),
                    "publicacion_id": pub_id,
                    "profile_id": persona.id,
                    "tipo": TipoReaccion.ME_GUSTA.value,
                    "created_at": momento,
                    "updated_at": momento,
                },
            )


# Consultas, mensajes, pedidos, cobros y reseñas


@dataclass(frozen=True)
class ContextoPedido:
    clave: str
    consulta_id: uuid.UUID
    cliente: Persona
    artista: Persona
    tipo: TipoPedido
    titulo: str
    monto: Decimal
    t_pedido: datetime
    obra: ObraPlan | None = None
    solo_cerrado: bool = False


@dataclass(frozen=True)
class Conversacion:
    ultimo: datetime
    penultimo: datetime | None
    ultimo_del_cliente: bool


@dataclass(frozen=True)
class ResultadoPedido:
    estado: EstadoPedido
    t_hecho: datetime


def _mensajes(
    plan: Plan,
    cron: Cronologia,
    rng: random.Random,
    clave: str,
    consulta_id: uuid.UUID,
    cliente: Persona,
    artista: Persona,
    t0: datetime,
    tema: str,
    *,
    minimo: int = 2,
) -> Conversacion:
    cantidad = rng.randint(minimo, TOPE_MENSAJES)
    momento = t0
    anterior: datetime | None = None
    ultimo_del_cliente = True
    for k in range(cantidad):
        if k > 0:
            anterior = momento
            demora = minutos(rng, 5, 600) if k % 2 == 0 else minutos(rng, 20, 1500)
            momento = momento + demora
        # Que quepan los mensajes que faltan antes del final de la historia
        momento = min(momento, cron.fin - timedelta(minutes=3 * (cantidad - k)))
        del_cliente = k % 2 == 0
        texto = (
            ABRE_CLIENTE[rng.randrange(len(ABRE_CLIENTE))].format(tema=tema)
            if k == 0
            else rng.choice(BANCO_MENSAJES[min(k - 1, len(BANCO_MENSAJES) - 1)])
        )
        plan.agregar(
            "mensajes",
            {
                "id": uid("mensaje", f"{clave}:{k}"),
                "consulta_id": consulta_id,
                "remitente_id": cliente.id if del_cliente else artista.id,
                "texto": texto,
                "aviso_contacto": False,
                "created_at": momento,
                "updated_at": momento,
            },
        )
        ultimo_del_cliente = del_cliente
    return Conversacion(momento, anterior, ultimo_del_cliente)


def _lecturas(
    cron: Cronologia, rng: random.Random, estado: EstadoConsulta, conv: Conversacion
) -> tuple[datetime | None, datetime | None]:
    """Hasta donde leyo cada lado. En una consulta reciente y abierta, quien
    recibio el ultimo mensaje todavia no lo lee."""
    leido = cron.acotar(conv.ultimo + minutos(rng, 1, 30))
    leido_cliente: datetime | None = leido
    leido_artista: datetime | None = leido
    if estado is EstadoConsulta.ABIERTA and cron.fin - conv.ultimo < timedelta(days=2):
        if conv.ultimo_del_cliente:
            leido_artista = conv.penultimo
        else:
            leido_cliente = conv.penultimo
    return leido_cliente, leido_artista


def _cobro(
    plan: Plan,
    ctx: ContextoPedido,
    tipo: TipoCobro,
    estado: EstadoCobro,
    monto: Decimal,
    creado: datetime,
    *,
    capturado_en: datetime | None = None,
    reembolsado: Decimal = CERO,
    actualizado: datetime | None = None,
) -> uuid.UUID:
    clave = f"{ctx.clave}:{tipo.value}"
    cobro_id = uid("cobro", clave)
    con_referencia = capturado_en is not None
    plan.agregar(
        "cobros",
        {
            "id": cobro_id,
            "pedido_id": uid("pedido", ctx.clave),
            "tipo": tipo,
            "estado": estado,
            "monto": monto,
            "monto_reembolsado": reembolsado,
            "pasarela": PASARELA,
            "referencia_pasarela": f"{PREFIJO_REFERENCIA}{cobro_id}"
            if con_referencia
            else None,
            "autorizado_hasta": None,
            "capturado_en": capturado_en,
            "intentos": 0,
            "created_at": creado,
            "updated_at": actualizado or capturado_en or creado,
        },
    )
    if capturado_en is not None:
        plan.agregar(
            "ledger_entries",
            _asiento(
                ctx,
                clave,
                cobro_id,
                CAPTURA,
                monto,
                capturado_en,
                tarifa=porcentaje_de(monto, TARIFAS[ctx.artista.plan]),
            ),
        )
    return cobro_id


def _asiento(
    ctx: ContextoPedido,
    clave_cobro: str,
    cobro_id: uuid.UUID,
    tipo_evento: str,
    monto: Decimal,
    ocurrido: datetime,
    *,
    tarifa: Decimal | None,
    acumulado: Decimal | None = None,
) -> dict:
    sufijo = f"-{acumulado}" if acumulado is not None else ""
    return {
        "id": uid("ledger", f"{tipo_evento}:{clave_cobro}"),
        "pedido_id": uid("pedido", ctx.clave),
        "cobro_id": cobro_id,
        "profile_id": ctx.artista.id,
        "clave": f"{tipo_evento}-{cobro_id}{sufijo}",
        "tipo_evento": tipo_evento,
        "monto_bruto": monto,
        "tarifa_artistica": tarifa,
        "costo_procesamiento": None,
        "monto_neto_artista": None,
        "referencia_pasarela": f"{PREFIJO_REFERENCIA}{cobro_id}",
        "ocurrido_en": ocurrido,
        "created_at": ocurrido,
        "updated_at": ocurrido,
    }


def _fila_pedido(
    ctx: ContextoPedido,
    estado: EstadoPedido,
    porcentaje: Decimal | None,
    actualizado: datetime,
    **extra: object,
) -> dict:
    return {
        "id": uid("pedido", ctx.clave),
        "consulta_id": ctx.consulta_id,
        "cliente_id": ctx.cliente.id,
        "artista_id": ctx.artista.id,
        "tipo": ctx.tipo,
        "estado": estado,
        "descripcion": f"{ctx.titulo}. {DESCRIPCIONES_PEDIDO[ctx.cliente.indice % len(DESCRIPCIONES_PEDIDO)]}",
        "monto_total": ctx.monto,
        "moneda": "CRC",
        "tarifa_porcentaje": TARIFAS[ctx.artista.plan],
        "anticipo_porcentaje": porcentaje,
        "obra_id": ctx.obra.id if ctx.obra else None,
        "fecha_evento": None,
        "lugar_evento": None,
        "guia_envio": None,
        "fecha_entrega_estimada": None,
        "disputable_hasta": None,
        "created_at": ctx.t_pedido,
        "updated_at": actualizado,
        **extra,
    }


def armar_pedido(
    plan: Plan, cron: Cronologia, rng: random.Random, ctx: ContextoPedido
) -> ResultadoPedido | None:
    """Decide el estado que cabe en la historia y siembra el pedido con sus
    cobros y asientos. Con `solo_cerrado`, un pedido que no se puede completar
    devuelve None y no siembra nada."""
    if ctx.tipo is TipoPedido.OBRA_DISPONIBLE:
        return _armar_obra(plan, cron, rng, ctx)
    porcentaje = Decimal(rng.choice((30, 40, 50)))
    if ctx.tipo is TipoPedido.EVENTO:
        return _armar_evento(plan, cron, rng, ctx, porcentaje)
    return _armar_encargo(plan, cron, rng, ctx, porcentaje)


def _armar_encargo(
    plan: Plan,
    cron: Cronologia,
    rng: random.Random,
    ctx: ContextoPedido,
    porcentaje: Decimal,
) -> ResultadoPedido | None:
    anticipo, saldo = dividir_monto(ctx.monto, porcentaje)
    deseado = sortear(rng, PESOS_ESTADO_ENCARGO)
    t_a = ctx.t_pedido + minutos(rng, 60, 36 * 60)
    t_s = t_a + minutos(rng, 3 * 1440, 16 * 1440)
    t_c = cron.acotar(t_a + minutos(rng, 1440, 9 * 1440))
    total_reembolso = rng.random() < 0.5
    cabe = t_s + VENTANA_DISPUTA <= cron.fin
    if ctx.solo_cerrado:
        deseado = EstadoPedido.COMPLETADO
    if deseado is EstadoPedido.COMPLETADO and not cabe:
        deseado = EstadoPedido.EN_PROCESO
    elif (
        deseado is EstadoPedido.EN_PROCESO
        and cabe
        and t_a + timedelta(days=25) < cron.fin
    ):
        # Un pedido viejo en proceso se veria colgado
        deseado = EstadoPedido.COMPLETADO
    if deseado in (EstadoPedido.EN_PROCESO, EstadoPedido.CANCELADO) and t_a > cron.fin:
        deseado = EstadoPedido.COTIZADO
    if ctx.solo_cerrado and deseado is not EstadoPedido.COMPLETADO:
        return None

    entrega = t_a + dias_de(rng, 14, 30)
    if deseado is EstadoPedido.COMPLETADO:
        _cobro(
            plan,
            ctx,
            TipoCobro.ANTICIPO,
            EstadoCobro.CAPTURADO,
            anticipo,
            ctx.t_pedido,
            capturado_en=t_a,
        )
        _cobro(
            plan,
            ctx,
            TipoCobro.SALDO,
            EstadoCobro.CAPTURADO,
            saldo,
            ctx.t_pedido,
            capturado_en=t_s,
        )
        plan.agregar(
            "pedidos",
            _fila_pedido(
                ctx,
                deseado,
                porcentaje,
                t_s + VENTANA_DISPUTA,
                fecha_entrega_estimada=t_s,
                disputable_hasta=t_s + VENTANA_DISPUTA,
            ),
        )
        return ResultadoPedido(deseado, t_s)
    if deseado is EstadoPedido.EN_PROCESO:
        _cobro(
            plan,
            ctx,
            TipoCobro.ANTICIPO,
            EstadoCobro.CAPTURADO,
            anticipo,
            ctx.t_pedido,
            capturado_en=t_a,
        )
        _cobro(plan, ctx, TipoCobro.SALDO, EstadoCobro.PENDIENTE, saldo, ctx.t_pedido)
        plan.agregar(
            "pedidos",
            _fila_pedido(ctx, deseado, porcentaje, t_a, fecha_entrega_estimada=entrega),
        )
        return ResultadoPedido(deseado, t_a)
    if deseado is EstadoPedido.CANCELADO:
        devuelto = anticipo if total_reembolso else porcentaje_de(anticipo, Decimal(50))
        _cobro(
            plan,
            ctx,
            TipoCobro.ANTICIPO,
            EstadoCobro.REEMBOLSADO,
            anticipo,
            ctx.t_pedido,
            capturado_en=t_a,
            reembolsado=devuelto,
            actualizado=t_c,
        )
        _cobro(
            plan,
            ctx,
            TipoCobro.SALDO,
            EstadoCobro.CANCELADO,
            saldo,
            ctx.t_pedido,
            actualizado=t_c,
        )
        clave_cobro = f"{ctx.clave}:{TipoCobro.ANTICIPO.value}"
        plan.agregar(
            "ledger_entries",
            _asiento(
                ctx,
                clave_cobro,
                uid("cobro", clave_cobro),
                REEMBOLSO,
                devuelto,
                t_c,
                tarifa=None,
                acumulado=devuelto,
            ),
        )
        plan.agregar("pedidos", _fila_pedido(ctx, deseado, porcentaje, t_c))
        return ResultadoPedido(deseado, t_c)
    if deseado is EstadoPedido.RECHAZADO:
        cierre = cron.acotar(ctx.t_pedido + minutos(rng, 120, 3 * 1440))
        plan.agregar("pedidos", _fila_pedido(ctx, deseado, porcentaje, cierre))
        return ResultadoPedido(deseado, cierre)
    # Cotizado: el cliente todavia no acepto
    _cobro(plan, ctx, TipoCobro.ANTICIPO, EstadoCobro.PENDIENTE, anticipo, ctx.t_pedido)
    _cobro(plan, ctx, TipoCobro.SALDO, EstadoCobro.PENDIENTE, saldo, ctx.t_pedido)
    plan.agregar(
        "pedidos", _fila_pedido(ctx, EstadoPedido.COTIZADO, porcentaje, ctx.t_pedido)
    )
    return ResultadoPedido(EstadoPedido.COTIZADO, ctx.t_pedido)


def _armar_evento(
    plan: Plan,
    cron: Cronologia,
    rng: random.Random,
    ctx: ContextoPedido,
    porcentaje: Decimal,
) -> ResultadoPedido | None:
    anticipo, saldo = dividir_monto(ctx.monto, porcentaje)
    deseado = sortear(rng, PESOS_ESTADO_EVENTO)
    t_a = ctx.t_pedido + minutos(rng, 120, 2 * 1440)
    fecha = ctx.t_pedido + dias_de(rng, 25, 70)
    t_s = max(t_a + timedelta(days=1), fecha - dias_de(rng, 1, 6))
    futuro = max(cron.fin, cron.ahora)
    lugar = rng.choice(LUGARES)
    if ctx.solo_cerrado:
        deseado = EstadoPedido.COMPLETADO
    cabe = fecha + VENTANA_DISPUTA <= cron.fin
    if deseado is EstadoPedido.ANTICIPO_PAGADO and cabe:
        deseado = EstadoPedido.COMPLETADO
    elif deseado is EstadoPedido.COMPLETADO and not cabe:
        deseado = EstadoPedido.ANTICIPO_PAGADO
    if ctx.solo_cerrado and deseado is not EstadoPedido.COMPLETADO:
        return None
    if deseado is EstadoPedido.ANTICIPO_PAGADO and t_a > cron.fin:
        deseado = EstadoPedido.COTIZADO
    # Un evento no completado tiene que tener la fecha por delante: si no, el
    # barrido lo cancelaria por impago
    if deseado is not EstadoPedido.COMPLETADO and fecha <= futuro + timedelta(days=2):
        fecha = futuro + dias_de(rng, 3, 45)
    evento = {"fecha_evento": fecha, "lugar_evento": lugar}

    if deseado is EstadoPedido.COMPLETADO:
        _cobro(
            plan,
            ctx,
            TipoCobro.ANTICIPO,
            EstadoCobro.CAPTURADO,
            anticipo,
            ctx.t_pedido,
            capturado_en=t_a,
        )
        _cobro(
            plan,
            ctx,
            TipoCobro.SALDO,
            EstadoCobro.CAPTURADO,
            saldo,
            ctx.t_pedido,
            capturado_en=t_s,
        )
        plan.agregar(
            "pedidos",
            _fila_pedido(
                ctx,
                deseado,
                porcentaje,
                fecha + VENTANA_DISPUTA,
                disputable_hasta=fecha + VENTANA_DISPUTA,
                **evento,
            ),
        )
        return ResultadoPedido(deseado, fecha)
    if deseado is EstadoPedido.ANTICIPO_PAGADO:
        _cobro(
            plan,
            ctx,
            TipoCobro.ANTICIPO,
            EstadoCobro.CAPTURADO,
            anticipo,
            ctx.t_pedido,
            capturado_en=t_a,
        )
        _cobro(plan, ctx, TipoCobro.SALDO, EstadoCobro.PENDIENTE, saldo, ctx.t_pedido)
        plan.agregar("pedidos", _fila_pedido(ctx, deseado, porcentaje, t_a, **evento))
        return ResultadoPedido(deseado, t_a)
    if deseado is EstadoPedido.RECHAZADO:
        cierre = cron.acotar(ctx.t_pedido + minutos(rng, 120, 3 * 1440))
        plan.agregar(
            "pedidos", _fila_pedido(ctx, deseado, porcentaje, cierre, **evento)
        )
        return ResultadoPedido(deseado, cierre)
    _cobro(plan, ctx, TipoCobro.ANTICIPO, EstadoCobro.PENDIENTE, anticipo, ctx.t_pedido)
    _cobro(plan, ctx, TipoCobro.SALDO, EstadoCobro.PENDIENTE, saldo, ctx.t_pedido)
    plan.agregar(
        "pedidos",
        _fila_pedido(ctx, EstadoPedido.COTIZADO, porcentaje, ctx.t_pedido, **evento),
    )
    return ResultadoPedido(EstadoPedido.COTIZADO, ctx.t_pedido)


def _armar_obra(
    plan: Plan, cron: Cronologia, rng: random.Random, ctx: ContextoPedido
) -> ResultadoPedido:
    """Una obra disponible se cobra en un solo hito, al despachar."""
    despacho = cron.acotar(ctx.t_pedido + minutos(rng, 1440, 4 * 1440))
    estado = (
        EstadoPedido.COMPLETADO
        if despacho + VENTANA_DISPUTA <= cron.fin
        else EstadoPedido.SALDO_PAGADO
    )
    _cobro(
        plan,
        ctx,
        TipoCobro.TOTAL,
        EstadoCobro.CAPTURADO,
        ctx.monto,
        ctx.t_pedido,
        capturado_en=despacho,
    )
    plan.agregar(
        "pedidos",
        _fila_pedido(
            ctx,
            estado,
            None,
            despacho + VENTANA_DISPUTA
            if estado is EstadoPedido.COMPLETADO
            else despacho,
            guia_envio=f"GUIA-{rng.randint(1_000_000, 9_999_999)}",
            fecha_entrega_estimada=despacho + timedelta(days=rng.randint(2, 5)),
            disputable_hasta=despacho + VENTANA_DISPUTA,
        ),
    )
    return ResultadoPedido(estado, despacho)


def _resena(
    plan: Plan,
    cron: Cronologia,
    rng: random.Random,
    ctx: ContextoPedido,
    resultado: ResultadoPedido,
) -> None:
    nota = sortear(rng, ((5, 60), (4, 28), (3, 8), (2, 3), (1, 1)))
    banco = (
        RESENAS_BUENAS if nota >= 4 else RESENAS_NEUTRAS if nota == 3 else RESENAS_MALAS
    )
    creada = cron.acotar(resultado.t_hecho + minutos(rng, 120, 4 * 1440))
    plan.agregar(
        "resenas",
        {
            "id": uid("resena", ctx.clave),
            "pedido_id": uid("pedido", ctx.clave),
            "autor_id": ctx.cliente.id,
            "destinatario_id": ctx.artista.id,
            "calificacion": nota,
            "texto": rng.choice(banco) if rng.random() < 0.8 else None,
            "created_at": creada,
            "updated_at": creada,
        },
    )


def _consulta(
    plan: Plan,
    cron: Cronologia,
    rng: random.Random,
    *,
    clave: str,
    cliente: Persona,
    artista: Persona,
    estado: EstadoConsulta,
    t0: datetime,
    conv: Conversacion,
    servicio_id: uuid.UUID | None = None,
    obra_id: uuid.UUID | None = None,
    presupuesto: Decimal | None = None,
    fecha_deseada: date | None = None,
) -> None:
    leido_cliente, leido_artista = _lecturas(cron, rng, estado, conv)
    plan.agregar(
        "consultas",
        {
            "id": uid("consulta", clave),
            "cliente_id": cliente.id,
            "artista_id": artista.id,
            "servicio_id": servicio_id,
            "obra_id": obra_id,
            "estado": estado,
            "presupuesto": presupuesto,
            "fecha_deseada": fecha_deseada,
            "ultimo_mensaje_at": conv.ultimo,
            "leido_cliente_hasta": leido_cliente,
            "leido_artista_hasta": leido_artista,
            "created_at": t0,
            "updated_at": conv.ultimo,
        },
    )


def crear_consultas(
    plan: Plan,
    cron: Cronologia,
    escala: float,
    artistas: list[Persona],
    clientes: list[Persona],
    servicios: list[ServicioPlan],
    obras: list[ObraPlan],
) -> None:
    ventas = _ventas_de_obras(escala, obras)
    for i in range(round(CONSULTAS_BASE * escala)):
        _consulta_regular(plan, cron, i, artistas, clientes, servicios, obras, ventas)
    for obra in ventas.values():
        _venta_de_obra(plan, cron, obra, clientes)
    for fila in plan.filas["obras"]:
        if fila["id"] in ventas:
            fila["estado"] = EstadoObra.VENDIDA


def _ventas_de_obras(escala: float, obras: list[ObraPlan]) -> dict[uuid.UUID, ObraPlan]:
    vendidas = {}
    for obra in obras:
        if obra.estado is not EstadoObra.DISPONIBLE:
            continue
        rng = azar(f"venta:{obra.clave}")
        if rng.random() < min(PROBABILIDAD_VENTA_OBRA * escala, 1.0):
            vendidas[obra.id] = obra
    return vendidas


def _consulta_regular(
    plan: Plan,
    cron: Cronologia,
    i: int,
    artistas: list[Persona],
    clientes: list[Persona],
    servicios: list[ServicioPlan],
    obras: list[ObraPlan],
    ventas: dict[uuid.UUID, ObraPlan],
) -> None:
    clave = f"consulta:{i}"
    rng = azar(clave)
    t0 = cron.instante(rng)
    candidatos = [a for a in artistas if a.creado + timedelta(hours=1) <= t0]
    artista = rng.choices(candidatos, weights=[a.popularidad for a in candidatos])[0]
    elegibles = [c for c in clientes if c.creado + timedelta(hours=1) <= t0]
    cliente = rng.choice(elegibles)
    sus_servicios = [s for s in servicios if s.artista.id == artista.id]
    sus_obras = [
        o
        for o in obras
        if o.artista.id == artista.id
        and o.id not in ventas
        and o.creado + timedelta(hours=1) <= t0
    ]
    referencia = rng.choices(("servicio", "general", "obra"), weights=(65, 25, 10))[0]
    if referencia == "obra" and not sus_obras:
        referencia = "general"
    servicio = rng.choice(sus_servicios) if referencia == "servicio" else None
    obra = rng.choice(sus_obras) if referencia == "obra" else None
    convierte = referencia != "obra" and rng.random() < PROBABILIDAD_CONVERSION

    tema = (
        servicio.titulo.lower()
        if servicio
        else f"tu obra «{obra.titulo}»"
        if obra
        else "una pieza hecha a medida"
    )
    consulta_id = uid("consulta", clave)
    conv = _mensajes(
        plan,
        cron,
        rng,
        clave,
        consulta_id,
        cliente,
        artista,
        t0,
        tema,
        minimo=3 if convierte else 2,
    )
    if convierte:
        tipo = TipoPedido(servicio.tipo.value) if servicio else TipoPedido.ENCARGO
        base = servicio.precio_base if servicio else monto_redondo(rng, 15000, 90000)
        monto = max(
            (base * Decimal(rng.choice(("0.8", "1", "1", "1.25", "1.5")))).quantize(
                Decimal(1)
            ),
            settings.MONTO_MINIMO_PEDIDO,
        ).quantize(CENTAVOS)
        ctx = ContextoPedido(
            clave=clave,
            consulta_id=consulta_id,
            cliente=cliente,
            artista=artista,
            tipo=tipo,
            titulo=servicio.titulo if servicio else "Encargo personalizado",
            monto=monto,
            t_pedido=cron.acotar(conv.ultimo + minutos(rng, 60, 2 * 1440)),
        )
        resultado = armar_pedido(plan, cron, rng, ctx)
        estado = EstadoConsulta.CONVERTIDA
        if (
            resultado
            and resultado.estado is EstadoPedido.COMPLETADO
            and rng.random() < PROBABILIDAD_RESENA
        ):
            _resena(plan, cron, rng, ctx, resultado)
    else:
        antiguedad = cron.fin - t0
        if antiguedad <= timedelta(days=10):
            estado = sortear(
                rng,
                (
                    (EstadoConsulta.ABIERTA, 50),
                    (EstadoConsulta.COTIZADA, 30),
                    (EstadoConsulta.DESCARTADA, 20),
                ),
            )
        else:
            estado = sortear(
                rng, ((EstadoConsulta.DESCARTADA, 70), (EstadoConsulta.COTIZADA, 30))
            )
    presupuesto = monto_redondo(rng, 8000, 150000) if rng.random() < 0.5 else None
    deseada = None
    if rng.random() < 0.4:
        deseada = (t0 + dias_de(rng, 10, 45)).date()
    _consulta(
        plan,
        cron,
        rng,
        clave=clave,
        cliente=cliente,
        artista=artista,
        estado=estado,
        t0=t0,
        conv=conv,
        servicio_id=servicio.id if servicio else None,
        obra_id=obra.id if obra else None,
        presupuesto=presupuesto,
        fecha_deseada=deseada,
    )


def _venta_de_obra(
    plan: Plan, cron: Cronologia, obra: ObraPlan, clientes: list[Persona]
) -> None:
    clave = f"consulta:obra:{obra.clave}"
    rng = azar(clave)
    artista = obra.artista
    t0 = cron.instante_tras(rng, obra.creado + timedelta(days=1))
    cliente = rng.choice([c for c in clientes if c.creado + timedelta(hours=1) <= t0])
    consulta_id = uid("consulta", clave)
    conv = _mensajes(
        plan,
        cron,
        rng,
        clave,
        consulta_id,
        cliente,
        artista,
        t0,
        f"tu obra «{obra.titulo}»",
    )
    ctx = ContextoPedido(
        clave=clave,
        consulta_id=consulta_id,
        cliente=cliente,
        artista=artista,
        tipo=TipoPedido.OBRA_DISPONIBLE,
        titulo=obra.titulo,
        monto=obra.precio or settings.MONTO_MINIMO_PEDIDO,
        t_pedido=cron.acotar(conv.ultimo + minutos(rng, 10, 600)),
        obra=obra,
    )
    resultado = armar_pedido(plan, cron, rng, ctx)
    _consulta(
        plan,
        cron,
        rng,
        clave=clave,
        cliente=cliente,
        artista=artista,
        estado=EstadoConsulta.CONVERTIDA,
        t0=t0,
        conv=conv,
        obra_id=obra.id,
    )
    if (
        resultado
        and resultado.estado is EstadoPedido.COMPLETADO
        and rng.random() < PROBABILIDAD_RESENA
    ):
        _resena(plan, cron, rng, ctx, resultado)
    for fila in plan.filas["obras"]:
        if fila["id"] == obra.id:
            fila["updated_at"] = resultado.t_hecho if resultado else t0


def crear_historia_existentes(
    plan: Plan,
    cron: Cronologia,
    escala: float,
    existentes: Iterable[Existente],
    clientes: list[Persona],
) -> None:
    """Solo historia cerrada: consultas convertidas con pedido completado y
    reseña, o descartadas. Nada pendiente."""
    for existente in existentes:
        artista = existente.persona
        for j in range(max(round(CONSULTAS_EXISTENTE_BASE * escala), 1)):
            clave = f"exist:{artista.clave}:{j}"
            rng = azar(clave)
            t0 = cron.instante(rng)
            cliente = rng.choice([c for c in clientes if c.creado <= t0])
            consulta_id = uid("consulta", clave)
            conv = _mensajes(
                plan,
                cron,
                rng,
                clave,
                consulta_id,
                cliente,
                artista,
                t0,
                "una pieza hecha a medida",
                minimo=3,
            )
            estado = EstadoConsulta.DESCARTADA
            if j == 0 or rng.random() < 0.6:
                ctx = ContextoPedido(
                    clave=clave,
                    consulta_id=consulta_id,
                    cliente=cliente,
                    artista=artista,
                    tipo=TipoPedido.ENCARGO,
                    titulo="Encargo personalizado",
                    monto=monto_redondo(rng, 15000, 90000),
                    t_pedido=cron.acotar(conv.ultimo + minutos(rng, 60, 2 * 1440)),
                    solo_cerrado=True,
                )
                resultado = armar_pedido(plan, cron, rng, ctx)
                if resultado:
                    estado = EstadoConsulta.CONVERTIDA
                    _resena(plan, cron, rng, ctx, resultado)
            _consulta(
                plan,
                cron,
                rng,
                clave=clave,
                cliente=cliente,
                artista=artista,
                estado=estado,
                t0=t0,
                conv=conv,
            )


def construir_plan(
    cron: Cronologia,
    escala: float,
    existentes: Sequence[Existente] = (),
) -> Plan:
    plan = Plan()
    artistas = crear_artistas(plan, cron)
    clientes = crear_clientes(plan, cron)
    servicios, obras, publicaciones = crear_catalogo(plan, cron, artistas)
    crear_social(
        plan, cron, [*artistas, *clientes], artistas, publicaciones, existentes
    )
    crear_consultas(plan, cron, escala, artistas, clientes, servicios, obras)
    crear_historia_existentes(plan, cron, escala, existentes, clientes)
    return plan


# Imagenes


def dibujar_imagen(clave: str, estilo: int, tono: float) -> bytes:
    """Una composicion abstracta de 1024 px: la paleta es del artista y la
    forma depende del estilo. Siempre igual para la misma clave."""
    lado = 1024
    rng = azar(f"imagen:{clave}")

    def color(
        corrimiento: float, saturacion: float, brillo: float
    ) -> tuple[int, int, int]:
        r, g, b = colorsys.hsv_to_rgb((tono + corrimiento) % 1, saturacion, brillo)
        return int(r * 255), int(g * 255), int(b * 255)

    degradado = Image.linear_gradient("L").resize((lado, lado))
    fondo = ImageOps.colorize(
        degradado, black=color(0, 0.55, 0.28), white=color(0.08, 0.3, 0.96)
    ).rotate(rng.choice((0, 90, 180, 270)))
    capa = Image.new("RGBA", (lado, lado), (0, 0, 0, 0))
    pincel = ImageDraw.Draw(capa)
    for _ in range(rng.randint(8, 16)):
        rgb = color(
            rng.uniform(-0.1, 0.1) + rng.choice((0, 0.5)),
            rng.uniform(0.3, 0.9),
            rng.uniform(0.4, 1),
        )
        relleno = (*rgb, rng.randint(70, 200))
        x, y = rng.randint(-100, lado), rng.randint(-100, lado)
        tam = rng.randint(80, 520)
        if estilo == 0:
            pincel.ellipse((x, y, x + tam, y + tam), fill=relleno)
        elif estilo == 1:
            pincel.rectangle((x, y, x + tam, y + rng.randint(30, 160)), fill=relleno)
        elif estilo == 2:
            puntos = [
                (x + rng.randint(0, tam), y + rng.randint(0, tam)) for _ in range(3)
            ]
            pincel.polygon(puntos, fill=relleno)
        else:
            pincel.line(
                (x, y, x + rng.randint(-tam, tam), y + tam),
                fill=relleno,
                width=rng.randint(8, 40),
            )
    capa = capa.filter(ImageFilter.GaussianBlur(rng.choice((0, 0, 2, 6))))
    imagen = Image.alpha_composite(fondo.convert("RGBA"), capa).convert("RGB")
    salida = io.BytesIO()
    imagen.save(salida, "JPEG", quality=82)
    return salida.getvalue()


# Base de datos


@dataclass
class Resumen:
    creadas: dict[str, int] = field(default_factory=dict)
    imagenes: int = 0
    borradas: dict[str, int] = field(default_factory=dict)
    archivos: int = 0


async def cargar_existentes(
    session: AsyncSession, handles: Sequence[str]
) -> tuple[list[Existente], list[str]]:
    """Los perfiles que ya estan, con sus publicaciones. Devuelve tambien los
    handles que no se encontraron."""
    encontrados: list[Existente] = []
    if not handles:
        return encontrados, []
    perfiles = (
        await session.execute(select(Profile).where(Profile.handle.in_(handles)))
    ).scalars()
    for perfil in perfiles:
        if perfil.rol is not RolPerfil.ARTISTA:
            continue
        pubs = (
            await session.execute(
                select(Publicacion.id, Publicacion.created_at).where(
                    Publicacion.artista_id == perfil.id,
                    Publicacion.deleted_at.is_(None),
                )
            )
        ).all()
        encontrados.append(
            Existente(
                Persona(
                    clave=perfil.handle,
                    id=perfil.id,
                    nombre=perfil.nombre,
                    creado=perfil.created_at,
                    plan=perfil.plan,
                    existente=True,
                ),
                tuple((p.id, p.created_at) for p in pubs),
            )
        )
    faltan = sorted(set(handles) - {e.persona.clave for e in encontrados})
    return encontrados, faltan


async def insertar(session: AsyncSession, tabla: str, filas: list[dict]) -> int:
    """Inserta lo que no exista. Una fila que choca con su PK u otra restriccion
    unica se salta."""
    modelo = TABLAS[tabla]
    total = 0
    for desde in range(0, len(filas), TAMANO_LOTE):
        lote = filas[desde : desde + TAMANO_LOTE]
        resultado = await session.execute(
            pg_insert(modelo).values(lote).on_conflict_do_nothing().returning(modelo.id)
        )
        total += len(resultado.all())
    return total


async def sembrar(
    session: AsyncSession,
    *,
    hasta: date = HASTA_POR_DEFECTO,
    dias: int = DIAS_POR_DEFECTO,
    escala: float = 1.0,
    sin_imagenes: bool = False,
    artistas_existentes: Sequence[str] = (),
    almacenamiento: Almacenamiento | None = None,
    ahora: datetime | None = None,
) -> Resumen:
    """Siembra la historia. No hace commit: lo hace quien llama."""
    existentes, faltan = await cargar_existentes(session, artistas_existentes)
    if faltan:
        raise ValueError(
            f"No existen como artistas: {', '.join(faltan)}. Revisa --artistas-existentes"
        )
    cron = Cronologia(hasta, dias, ahora or datetime.now(UTC))
    plan = construir_plan(cron, escala, existentes)
    resumen = Resumen()

    if not sin_imagenes:
        resumen.imagenes = await _subir_imagenes(
            session, plan, almacenamiento or obtener_almacenamiento()
        )
    for tabla, filas in plan.filas.items():
        if sin_imagenes and tabla in TABLAS_DE_IMAGENES:
            continue
        resumen.creadas[tabla] = await insertar(session, tabla, filas)
    return resumen


async def _subir_imagenes(
    session: AsyncSession, plan: Plan, almacenamiento: Almacenamiento
) -> int:
    """Dibuja y sube solo los medios que todavia no estan en la base."""
    ids = [imagen.medio_id for imagen in plan.imagenes]
    existentes = set(
        (await session.execute(select(MediaAsset.id).where(MediaAsset.id.in_(ids))))
        .scalars()
        .all()
    )
    filas = {f["id"]: f for f in plan.filas["media_assets"]}
    subidas = 0
    for imagen in plan.imagenes:
        fila = filas[imagen.medio_id]
        if imagen.medio_id in existentes:
            continue
        contenido = await asyncio.to_thread(
            dibujar_imagen, imagen.clave, imagen.estilo, imagen.tono
        )
        await almacenamiento.subir(
            fila["bucket"], fila["storage_path"], contenido, "image/jpeg"
        )
        fila["tamano_bytes"] = len(contenido)
        subidas += 1
    return subidas


# Limpieza: los ids se recalculan, nunca se busca por otro criterio


def ids_sembrados(handles_existentes: Sequence[str] = ()) -> dict[str, list[uuid.UUID]]:
    """Todos los ids que este script puede haber creado, tabla por tabla.

    Se enumeran claves de mas (hasta los topes de arriba) para no depender de
    los parametros de la siembra: un id que no existe no borra nada.
    """
    handles_artistas = [a[0] for a in ARTISTAS]
    personas = [*handles_artistas, *_claves_de_clientes()]

    ids: dict[str, list[uuid.UUID]] = {tabla: [] for tabla in TABLAS}
    ids["profiles"] = [uid("perfil", h) for h in personas]
    obras = [f"{h}:{k}" for h in handles_artistas for k in range(OBRAS_POR_ARTISTA)]
    pubs = [
        f"{h}:{k}" for h in handles_artistas for k in range(PUBLICACIONES_POR_ARTISTA)
    ]
    ids["servicios"] = [
        uid("servicio", f"{h}:{k}")
        for h in handles_artistas
        for k in range(SERVICIOS_POR_ARTISTA)
    ]
    ids["obras"] = [uid("obra", o) for o in obras]
    ids["publicaciones"] = [uid("pub", p) for p in pubs]
    ids["media_assets"] = [
        *(uid("medio", f"obra:{o}") for o in obras),
        *(uid("medio", f"pub:{p}") for p in pubs),
    ]
    ids["follows"] = [
        uid("follow", f"{a}:{b}") for a in personas for b in handles_artistas if a != b
    ]
    ids["reacciones"] = [uid("reaccion", f"{p}:{h}") for p in pubs for h in personas]
    ids["post_views"] = [
        uid("vista", f"{p}:{h}:{k}")
        for p in pubs
        for h in personas
        for k in range(VISTAS_POR_PAR)
    ]
    consultas = [f"consulta:{i}" for i in range(TOPE_CONSULTAS)]
    consultas += [f"consulta:obra:{o}" for o in obras]
    consultas += [
        f"exist:{h}:{j}"
        for h in handles_existentes
        for j in range(TOPE_CONSULTAS_EXISTENTE)
    ]
    ids["consultas"] = [uid("consulta", c) for c in consultas]
    ids["mensajes"] = [
        uid("mensaje", f"{c}:{k}") for c in consultas for k in range(TOPE_MENSAJES)
    ]
    ids["pedidos"] = [uid("pedido", c) for c in consultas]
    claves_cobro = [f"{c}:{tipo.value}" for c in consultas for tipo in TipoCobro]
    ids["cobros"] = [uid("cobro", c) for c in claves_cobro]
    ids["ledger_entries"] = [
        uid("ledger", f"{evento}:{c}")
        for c in claves_cobro
        for evento in (CAPTURA, REEMBOLSO)
    ]
    ids["resenas"] = [uid("resena", c) for c in consultas]
    ids["jobs"] = [
        *(uid("job", f"analizar:{o}") for o in obras),
        *(
            uid("job", f"{tipo}:{m}")
            for m in [*(f"obra:{o}" for o in obras), *(f"pub:{p}" for p in pubs)]
            for tipo in ("miniatura", "moderar")
        ),
    ]
    return ids


def _en_lotes[T](valores: Sequence[T], tamano: int = 5000) -> Iterable[Sequence[T]]:
    for desde in range(0, len(valores), tamano):
        yield valores[desde : desde + tamano]


async def _borrar_por_id(
    session: AsyncSession, modelo: type, ids: Sequence[uuid.UUID]
) -> int:
    total = 0
    for lote in _en_lotes(ids):
        resultado = await session.execute(
            delete(modelo).where(modelo.id.in_(lote)).returning(modelo.id)
        )
        total += len(resultado.all())
    return total


async def limpiar(
    session: AsyncSession,
    *,
    artistas_existentes: Sequence[str] = (),
    almacenamiento: Almacenamiento | None = None,
) -> Resumen:
    """Deshace la siembra. Cada borrado filtra por los ids que calcula
    `ids_sembrados`; los perfiles existentes nunca se borran. No hace commit."""
    ids = ids_sembrados(artistas_existentes)
    resumen = Resumen()

    # Las vistas de las publicaciones que ya existian antes de la siembra
    existentes, _ = await cargar_existentes(session, artistas_existentes)
    claves_clientes = _claves_de_clientes()
    vistas_ajenas = [
        uid("vista", f"{pub_id}:{cliente}:{k}")
        for e in existentes
        for pub_id, _ in e.publicaciones
        for cliente in claves_clientes
        for k in range(VISTAS_POR_PAR)
    ]
    ids["post_views"].extend(vistas_ajenas)

    # Medios: se leen antes de borrar para saber que archivos quitar de Storage
    medios = (
        await session.execute(
            select(
                MediaAsset.bucket, MediaAsset.storage_path, MediaAsset.thumbnail_path
            ).where(MediaAsset.id.in_(ids["media_assets"]))
        )
    ).all()

    # Trabajos: los que encolo el script y los que el worker pudo agregar
    # sobre medios y obras sembrados
    medio_txt = [str(i) for i in ids["media_assets"]]
    obra_txt = [str(i) for i in ids["obras"]]
    trabajos = await session.execute(
        delete(Job)
        .where(
            or_(
                Job.id.in_(ids["jobs"]),
                Job.payload["medio_id"].astext.in_(medio_txt),
                Job.payload["obra_id"].astext.in_(obra_txt),
            )
        )
        .returning(Job.id)
    )
    resumen.borradas["jobs"] = len(trabajos.all())

    # Lo que moderacion pudo anotar sobre medios y obras sembrados
    objetivos = [*ids["media_assets"], *ids["obras"], *ids["publicaciones"]]
    for lote in _en_lotes(objetivos):
        await session.execute(delete(Reporte).where(Reporte.objetivo_id.in_(lote)))
        await session.execute(
            delete(AccionModeracion).where(AccionModeracion.objetivo_id.in_(lote))
        )

    orden = (
        "post_views",
        "reacciones",
        "resenas",
        "ledger_entries",
        "cobros",
        "pedidos",
        "mensajes",
        "consultas",
        "follows",
        "media_assets",
        "publicaciones",
        "obras",
        "servicios",
        "profiles",
    )
    for tabla in orden:
        resumen.borradas[tabla] = await _borrar_por_id(
            session, TABLAS[tabla], ids[tabla]
        )

    if almacenamiento is not None:
        resumen.archivos = await _borrar_archivos(almacenamiento, medios)
    return resumen


def _claves_de_clientes() -> list[str]:
    claves = []
    for i in range(N_CLIENTES):
        nombre = NOMBRES[i % len(NOMBRES)]
        apellido = APELLIDOS[(i * 3 + i // len(NOMBRES)) % len(APELLIDOS)]
        claves.append(sin_tilde(f"{nombre}_{apellido}").lower())
    return claves


async def _borrar_archivos(almacenamiento: Almacenamiento, medios: Sequence) -> int:
    por_bucket: dict[str, list[str]] = {}
    for bucket, ruta, miniatura in medios:
        rutas = por_bucket.setdefault(bucket, [])
        rutas.append(ruta)
        if miniatura:
            rutas.append(miniatura)
    for bucket, rutas in por_bucket.items():
        try:
            await almacenamiento.borrar(bucket, rutas)
        except ErrorAlmacenamiento as exc:
            logger.warning(
                "No se pudieron borrar archivos de %s: %s", bucket, type(exc).__name__
            )
    return sum(len(r) for r in por_bucket.values())


# Linea de comandos


def salida(texto: str = "") -> None:
    sys.stdout.write(texto + "\n")


def mostrar(resumen: Resumen, *, limpiando: bool) -> None:
    conteos = resumen.borradas if limpiando else resumen.creadas
    salida("Borrado de la siembra:" if limpiando else "Siembra creada:")
    for tabla, cantidad in conteos.items():
        salida(f"  {tabla:<16}{cantidad:>7}")
    if limpiando:
        salida(f"  archivos en Storage: {resumen.archivos}")
    else:
        salida(f"  imagenes subidas: {resumen.imagenes}")


def leer_argumentos(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="python -m scripts.sembrar_historia",
        description="Siembra o limpia unos 90 dias de historia para el analisis.",
    )
    parser.add_argument(
        "--hasta",
        type=date.fromisoformat,
        default=HASTA_POR_DEFECTO,
        help="ultimo dia de la historia (AAAA-MM-DD)",
    )
    parser.add_argument("--dias", type=int, default=DIAS_POR_DEFECTO)
    parser.add_argument("--escala", type=float, default=1.0)
    parser.add_argument("--limpiar", action="store_true")
    parser.add_argument("--sin-imagenes", action="store_true")
    parser.add_argument(
        "--artistas-existentes",
        type=lambda texto: [h.strip() for h in texto.split(",") if h.strip()],
        default=[],
        help="handles de perfiles que ya existen, separados por coma",
    )
    args = parser.parse_args(argv)
    if args.escala <= 0:
        parser.error("--escala tiene que ser mayor que cero")
    if args.dias < 1:
        parser.error("--dias tiene que ser al menos 1")
    return args


async def principal(args: argparse.Namespace) -> None:
    engine = create_async_engine(
        str(settings.DATABASE_URL), connect_args={"prepare_threshold": None}
    )
    try:
        async with AsyncSession(engine, expire_on_commit=False) as session:
            if args.limpiar:
                almacenamiento = None if args.sin_imagenes else obtener_almacenamiento()
                resumen = await limpiar(
                    session,
                    artistas_existentes=args.artistas_existentes,
                    almacenamiento=almacenamiento,
                )
            else:
                resumen = await sembrar(
                    session,
                    hasta=args.hasta,
                    dias=args.dias,
                    escala=args.escala,
                    sin_imagenes=args.sin_imagenes,
                    artistas_existentes=args.artistas_existentes,
                )
            await session.commit()
        mostrar(resumen, limpiando=args.limpiar)
    finally:
        await engine.dispose()


def main(argv: Sequence[str] | None = None) -> None:
    args = leer_argumentos(argv)
    # psycopg asincrono no funciona con el loop Proactor de Windows
    try:
        asyncio.run(principal(args), loop_factory=asyncio.SelectorEventLoop)
    except ValueError as exc:
        sys.exit(f"Error: {exc}")


if __name__ == "__main__":
    main()
