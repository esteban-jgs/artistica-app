"""Dibuja los diagramas entidad relacion del modelo de datos (seccion 6.3).

Lee el esquema real desde Base.metadata de backend/src/models y genera tres
imagenes en docs/imagenes, una por area de la seccion 6.2:

    modelo_personas.png       personas y contenido
    modelo_contratacion.png   contratacion
    modelo_operacion.png      dinero, moderacion y operacion

Cada tabla es una caja con su clave primaria y sus claves foraneas. Una linea
une la tabla que referencia con la referenciada cuando las dos estan en el
area; una referencia a otra area va como etiqueta gris debajo de la caja.

Uso, desde la raiz del repositorio:

    backend/.venv/Scripts/python.exe docs/herramientas/diagrama_modelo.py

Importar los modelos carga la configuracion del backend, que exige
DATABASE_URL, ALEMBIC_DATABASE_URL y SUPABASE_URL. El script no se conecta a
nada: si no estan definidas, les pone valores de prueba.

Si una tabla de Base.metadata no esta asignada a ningun area, el script falla
y la nombra, para que una tabla nueva no quede fuera de los diagramas.
"""

from __future__ import annotations

import os
import sys
from dataclasses import dataclass, field
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

RAIZ = Path(__file__).resolve().parents[2]
SALIDA = RAIZ / "docs" / "imagenes"

os.environ.setdefault("DATABASE_URL", "postgresql+asyncpg://prueba:prueba@localhost:5432/prueba")
os.environ.setdefault("ALEMBIC_DATABASE_URL", "postgresql://prueba:prueba@localhost:5432/prueba")
os.environ.setdefault("SUPABASE_URL", "http://localhost:54321")
sys.path.insert(0, str(RAIZ / "backend"))

from src.models import Base  # noqa: E402

# Cada area dice en que columna va cada tabla, de arriba hacia abajo. Las
# relaciones solo pueden unir columnas vecinas o cajas contiguas de una misma
# columna: asi las lineas corren por los pasillos y nunca cruzan una caja.
AREAS = {
    "personas": {
        "archivo": "modelo_personas.png",
        "titulo": "Personas y contenido",
        "fondo": "#FBF0E8",
        "acento": "#A9502F",
        "columnas": [
            ["follows", "servicios", "obras", "media_assets"],
            ["profiles", "publicaciones"],
            ["me_gusta_comentarios", "comentarios", "reacciones", "post_views"],
        ],
        "alto_minimo": {"profiles": 330, "publicaciones": 300},
    },
    "contratacion": {
        "archivo": "modelo_contratacion.png",
        "titulo": "Contratación",
        "fondo": "#EDF3EC",
        "acento": "#3F6E4C",
        "columnas": [
            ["consultas", "resenas"],
            ["mensajes", "pedidos"],
            ["cobros", "entregables", "disputas"],
        ],
        "alto_minimo": {},
    },
    "operacion": {
        "archivo": "modelo_operacion.png",
        "titulo": "Dinero, moderación y operación",
        "fondo": "#EBF0F6",
        "acento": "#3A5A82",
        "columnas": [
            ["ledger_entries", "eventos_pasarela"],
            ["reportes", "acciones_moderacion"],
            ["jobs"],
        ],
        "subtitulos": ["Dinero", "Moderación", "Operación"],
        "alto_minimo": {},
        # Sin relaciones internas: cajas parejas y alineadas arriba
        "ancho_minimo": 380,
        "arriba": True,
    },
}

# Medidas en pixeles de la imagen final. Se dibuja al doble y se reduce al
# final para suavizar los bordes de lineas y letras
ESCALA = 2
ANCHO = 1600
ALTO_MAXIMO = 1330
MARGEN = 28
TOPE_CONTENIDO = 150
PASILLO_VERTICAL = 46

TAM_TITULO = 42
TAM_NOMBRE = 30
TAM_TEXTO = 26
TAM_MINIMO = 26

CABECERA = 50
FILA = 38
RELLENO_X = 14
RELLENO_ABAJO = 12

ETIQUETA_ALTO = 40
ETIQUETA_RELLENO = 13
ETIQUETA_SEPARACION = 10
ETIQUETA_ARRIBA = 14

BUCLE = 30
FLECHA = 17

TINTA = "#2A221C"
TINTA_SUAVE = "#6B5D52"
LINEA = "#4A423B"
BLANCO = "#FFFFFF"
NEUTRO_FONDO = "#E6E2DC"
NEUTRO_BORDE = "#9A9087"
NEUTRO_TEXTO = "#4A423B"


def fuente(negrita: bool, tam: int) -> ImageFont.FreeTypeFont:
    """DejaVu Sans o Arial, la primera que exista en el sistema."""
    nombres = ["DejaVuSans-Bold.ttf", "arialbd.ttf"] if negrita else ["DejaVuSans.ttf", "arial.ttf"]
    carpetas = [
        Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts",
        Path("/usr/share/fonts/truetype/dejavu"),
        Path("/usr/share/fonts/TTF"),
        Path("/Library/Fonts"),
    ]
    for nombre in nombres:
        for carpeta in carpetas:
            if (carpeta / nombre).exists():
                return ImageFont.truetype(str(carpeta / nombre), tam * ESCALA)
        try:
            return ImageFont.truetype(nombre, tam * ESCALA)
        except OSError:
            pass
    raise SystemExit("No se encontró DejaVu Sans ni Arial en el sistema.")


F_TITULO = fuente(True, TAM_TITULO)
F_NOMBRE = fuente(True, TAM_NOMBRE)
F_TEXTO = fuente(False, TAM_TEXTO)
F_NEGRITA = fuente(True, TAM_TEXTO)

assert min(TAM_TITULO, TAM_NOMBRE, TAM_TEXTO) >= TAM_MINIMO


def largo(f: ImageFont.FreeTypeFont, texto: str) -> float:
    return f.getlength(texto) / ESCALA


ANCHO_MARCA = largo(F_NEGRITA, "FK") + 10


@dataclass
class Fila:
    marca: str
    columna: str
    destino: str | None = None
    externa: bool = False


@dataclass
class Caja:
    tabla: str
    columna: int
    indice: int
    filas: list[Fila]
    externas: list[str]
    ancho: float = 0
    alto: float = 0
    x: float = 0
    y: float = 0
    etiquetas: list[tuple[float, float, float, str]] = field(default_factory=list)

    @property
    def rect(self) -> tuple[float, float, float, float]:
        return (self.x, self.y, self.x + self.ancho, self.y + self.alto)

    def ancho_natural(self) -> float:
        anchos = [largo(F_NOMBRE, self.tabla)]
        for f in self.filas:
            texto = f.columna + (f" → {f.destino}" if f.destino else "")
            anchos.append(ANCHO_MARCA + largo(F_TEXTO, texto))
        return max(anchos) + 2 * RELLENO_X

    def alto_bloque(self) -> float:
        """Alto de la caja mas sus etiquetas de otras areas."""
        if not self.etiquetas:
            return self.alto
        fondo = max(y + ETIQUETA_ALTO for _, y, _, _ in self.etiquetas)
        return fondo

    def ubicar_etiquetas(self) -> None:
        """Etiquetas en filas debajo de la caja, sin pasar su ancho."""
        self.etiquetas = []
        x, y = 0.0, self.alto + ETIQUETA_ARRIBA
        for destino in self.externas:
            texto = f"→ {destino}"
            ancho = largo(F_TEXTO, texto) + 2 * ETIQUETA_RELLENO
            if x > 0 and x + ancho > self.ancho:
                x, y = 0.0, y + ETIQUETA_ALTO + ETIQUETA_SEPARACION
            self.etiquetas.append((x, y, ancho, texto))
            x += ancho + ETIQUETA_SEPARACION


@dataclass
class Relacion:
    origen: Caja
    destino: Caja
    columna: str
    lado_origen: str = ""
    lado_destino: str = ""
    p_origen: tuple[float, float] = (0, 0)
    p_destino: tuple[float, float] = (0, 0)

    def trazo(self) -> list[tuple[float, float]]:
        if self.origen is not self.destino:
            return [self.p_origen, self.p_destino]
        # Referencia a la misma tabla: un lazo por debajo de la caja
        (x1, y1), (x2, y2) = self.p_origen, self.p_destino
        return [(x1, y1), (x1, y1 + BUCLE), (x2, y2 + BUCLE), (x2, y2)]


def verificar_asignacion() -> None:
    tablas = set(Base.metadata.tables)
    asignadas: list[str] = [t for a in AREAS.values() for col in a["columnas"] for t in col]
    faltan = sorted(tablas - set(asignadas))
    sobran = sorted(set(asignadas) - tablas)
    repetidas = sorted({t for t in asignadas if asignadas.count(t) > 1})
    errores = []
    if faltan:
        errores.append("Tablas de Base.metadata sin área asignada: " + ", ".join(faltan))
    if sobran:
        errores.append("Tablas asignadas que no existen en Base.metadata: " + ", ".join(sobran))
    if repetidas:
        errores.append("Tablas asignadas a más de un lugar: " + ", ".join(repetidas))
    if errores:
        raise SystemExit("\n".join(errores) + "\nCorregí AREAS en docs/herramientas/diagrama_modelo.py.")


def construir(area: dict) -> tuple[list[Caja], list[Relacion], float]:
    propias = {t for col in area["columnas"] for t in col}
    cajas: dict[str, Caja] = {}
    for c, col in enumerate(area["columnas"]):
        for i, nombre in enumerate(col):
            tabla = Base.metadata.tables[nombre]
            filas = []
            externas: list[str] = []
            for columna in tabla.columns:
                if columna.primary_key:
                    filas.append(Fila("PK", columna.name))
                for fk in columna.foreign_keys:
                    destino = fk.column.table.name
                    externa = destino not in propias
                    filas.append(Fila("FK", columna.name, destino, externa))
                    if externa and destino not in externas:
                        externas.append(destino)
            cajas[nombre] = Caja(nombre, c, i, filas, sorted(externas))

    # Medidas: todas las cajas de una columna llevan el mismo ancho
    anchos_col = []
    for col in area["columnas"]:
        ancho = max([cajas[t].ancho_natural() for t in col] + [area.get("ancho_minimo", 0)])
        anchos_col.append(ancho)
        for t in col:
            caja = cajas[t]
            caja.ancho = ancho
            natural = CABECERA + 8 + len(caja.filas) * FILA + RELLENO_ABAJO
            caja.alto = max(natural, area["alto_minimo"].get(t, 0))
            caja.ubicar_etiquetas()

    pasillo = (ANCHO - 2 * MARGEN - sum(anchos_col)) / (len(anchos_col) - 1)
    if pasillo < 80:
        raise SystemExit(f"{area['titulo']}: las columnas no dejan pasillo para las líneas ({pasillo:.0f} px).")

    tope = TOPE_CONTENIDO + (40 if "subtitulos" in area else 0)
    alto_contenido = max(
        sum(cajas[t].alto_bloque() for t in col) + (len(col) + 1) * PASILLO_VERTICAL for col in area["columnas"]
    )
    x = MARGEN
    for c, col in enumerate(area["columnas"]):
        hueco = (alto_contenido - sum(cajas[t].alto_bloque() for t in col)) / (len(col) + 1)
        if area.get("arriba"):
            hueco = PASILLO_VERTICAL
        y = tope + hueco
        for t in col:
            cajas[t].x, cajas[t].y = x, y
            y += cajas[t].alto_bloque() + hueco
        x += anchos_col[c] + pasillo
    alto = tope + alto_contenido + MARGEN / 2

    relaciones = []
    for nombre, caja in cajas.items():
        for fila in caja.filas:
            if fila.destino and not fila.externa:
                relaciones.append(Relacion(caja, cajas[fila.destino], fila.columna))
    asignar_puertos(relaciones, area["titulo"])
    return list(cajas.values()), relaciones, alto


def asignar_puertos(relaciones: list[Relacion], titulo: str) -> None:
    for r in relaciones:
        o, d = r.origen, r.destino
        if o is d:
            r.lado_origen = r.lado_destino = "abajo"
        elif o.columna != d.columna:
            if abs(o.columna - d.columna) != 1:
                raise SystemExit(f"{titulo}: {o.tabla} y {d.tabla} no están en columnas vecinas.")
            r.lado_origen, r.lado_destino = ("der", "izq") if d.columna > o.columna else ("izq", "der")
        else:
            if abs(o.indice - d.indice) != 1:
                raise SystemExit(f"{titulo}: {o.tabla} y {d.tabla} no son contiguas en su columna.")
            r.lado_origen, r.lado_destino = ("abajo", "arriba") if d.indice > o.indice else ("arriba", "abajo")

    # Cada lado reparte sus puntos de contacto en orden, segun donde esta la
    # otra punta, para que las lineas no se crucen entre si sin necesidad
    lados: dict[tuple[str, str], list[tuple[Relacion, bool]]] = {}
    for r in relaciones:
        lados.setdefault((r.origen.tabla, r.lado_origen), []).append((r, True))
        lados.setdefault((r.destino.tabla, r.lado_destino), []).append((r, False))

    for (_, lado), extremos in lados.items():
        horizontal = lado in ("izq", "der")

        def clave(e: tuple[Relacion, bool]) -> tuple[float, int, str]:
            r, es_origen = e
            otra = r.destino if es_origen else r.origen
            if otra is (r.origen if es_origen else r.destino):
                # Lazo: primero la salida y despues la llegada
                return (0.0, 0 if es_origen else 1, r.columna)
            centro = otra.y + otra.alto / 2 if horizontal else otra.x + otra.ancho / 2
            return (centro, 0, r.columna)

        extremos.sort(key=clave)
        caja = extremos[0][0].origen if extremos[0][1] else extremos[0][0].destino
        x0, y0, x1, y1 = caja.rect
        n = len(extremos)
        for i, (r, es_origen) in enumerate(extremos):
            f = (i + 1) / (n + 1)
            if lado == "izq":
                p = (x0, y0 + f * (y1 - y0))
            elif lado == "der":
                p = (x1, y0 + f * (y1 - y0))
            elif lado == "arriba":
                p = (x0 + f * (x1 - x0), y0)
            else:
                p = (x0 + f * (x1 - x0), y1)
            if es_origen:
                r.p_origen = p
            else:
                r.p_destino = p


def corta(p: tuple[float, float], q: tuple[float, float], rect: tuple[float, float, float, float]) -> bool:
    """Si el segmento pq entra al rectangulo (recorte de Liang y Barsky)."""
    x0, y0, x1, y1 = rect
    dx, dy = q[0] - p[0], q[1] - p[1]
    t0, t1 = 0.0, 1.0
    for a, b in ((-dx, p[0] - x0), (dx, x1 - p[0]), (-dy, p[1] - y0), (dy, y1 - p[1])):
        if a == 0:
            if b < 0:
                return False
        else:
            t = b / a
            if a < 0:
                t0 = max(t0, t)
            else:
                t1 = min(t1, t)
            if t0 > t1:
                return False
    return True


def inflar(rect: tuple[float, float, float, float], m: float) -> tuple[float, float, float, float]:
    return (rect[0] - m, rect[1] - m, rect[2] + m, rect[3] + m)


def validar(cajas: list[Caja], relaciones: list[Relacion], alto: float, titulo: str) -> None:
    if alto > ALTO_MAXIMO:
        raise SystemExit(f"{titulo}: el alto {alto:.0f} pasa el máximo de {ALTO_MAXIMO} px.")
    obstaculos = []
    for c in cajas:
        obstaculos.append((c, c.rect))
        for ex, ey, ew, _ in c.etiquetas:
            obstaculos.append((c, (c.x + ex, c.y + ey, c.x + ex + ew, c.y + ey + ETIQUETA_ALTO)))
    for i, (_, a) in enumerate(obstaculos):
        if a[0] < 0 or a[1] < TOPE_CONTENIDO - 10 or a[2] > ANCHO or a[3] > alto:
            raise SystemExit(f"{titulo}: un elemento queda fuera del lienzo.")
        for _, b in obstaculos[i + 1 :]:
            if a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]:
                raise SystemExit(f"{titulo}: dos elementos se superponen.")
    for r in relaciones:
        puntos = r.trazo()
        for p, q in zip(puntos, puntos[1:]):
            for caja, rect in obstaculos:
                propia = caja is r.origen or caja is r.destino
                # Las propias se encogen: la linea toca su borde, pero no su interior
                if corta(p, q, inflar(rect, -2) if propia and rect == caja.rect else inflar(rect, 6)):
                    raise SystemExit(f"{titulo}: la línea {r.origen.tabla}.{r.columna} cruza {caja.tabla}.")
            if min(p[0], q[0]) < 4 or max(p[0], q[0]) > ANCHO - 4:
                raise SystemExit(f"{titulo}: la línea {r.origen.tabla}.{r.columna} sale del lienzo.")


def dibujar(area: dict, cajas: list[Caja], relaciones: list[Relacion], alto: float) -> Image.Image:
    s = ESCALA
    img = Image.new("RGB", (ANCHO * s, round(alto) * s), area["fondo"])
    d = ImageDraw.Draw(img)
    acento = area["acento"]

    def P(*xy: float) -> list[float]:
        return [v * s for v in xy]

    # Encabezado: titulo y leyenda
    d.text(P(MARGEN, 34), area["titulo"], font=F_TITULO, fill=acento)
    leyenda = "PK: clave primaria    FK: clave foránea"
    if relaciones:
        leyenda += "    La flecha llega a la tabla referenciada"
    d.text(P(MARGEN, 96), leyenda, font=F_TEXTO, fill=TINTA_SUAVE)
    if any(c.externas for c in cajas):
        x = MARGEN + largo(F_TEXTO, leyenda) + 40
        etiqueta(d, x, 92, "→ tabla", largo(F_TEXTO, "→ tabla") + 2 * ETIQUETA_RELLENO)
        x += largo(F_TEXTO, "→ tabla") + 2 * ETIQUETA_RELLENO + 12
        d.text(P(x, 96), "de otra área", font=F_TEXTO, fill=TINTA_SUAVE)
    d.line(P(MARGEN, 136, ANCHO - MARGEN, 136), fill=acento, width=2 * s)

    for c, texto in enumerate(area.get("subtitulos", [])):
        primera = next(cj for cj in cajas if cj.columna == c)
        d.text(P(primera.x, TOPE_CONTENIDO + 4), texto, font=F_NOMBRE, fill=acento)

    # Primero las lineas, despues las cajas encima: aunque la validacion ya
    # garantiza que no cruzan ninguna, asi nunca tapan texto
    for r in relaciones:
        puntos = r.trazo()
        d.line([v * s for p in puntos for v in p], fill=LINEA, width=3 * s, joint="curve")
        punta(d, puntos[-2], puntos[-1])
        ox, oy = puntos[0]
        d.ellipse(P(ox - 5, oy - 5, ox + 5, oy + 5), fill=LINEA)

    for c in cajas:
        x0, y0, x1, y1 = c.rect
        d.rounded_rectangle(P(x0, y0, x1, y1), radius=10 * s, fill=BLANCO, outline=acento, width=3 * s)
        d.rounded_rectangle(P(x0, y0, x1, y0 + CABECERA), radius=10 * s, fill=acento, corners=(True, True, False, False))
        d.text(P(x0 + RELLENO_X, y0 + CABECERA / 2), c.tabla, font=F_NOMBRE, fill=BLANCO, anchor="lm")
        y = y0 + CABECERA + 8 + FILA / 2
        for f in c.filas:
            x = x0 + RELLENO_X
            d.text(P(x, y), f.marca, font=F_NEGRITA, fill=acento, anchor="lm")
            x += ANCHO_MARCA
            d.text(P(x, y), f.columna, font=F_TEXTO, fill=TINTA, anchor="lm")
            if f.destino:
                x += largo(F_TEXTO, f.columna)
                color = TINTA_SUAVE if f.externa else acento
                d.text(P(x, y), f" → {f.destino}", font=F_TEXTO, fill=color, anchor="lm")
            y += FILA
        for ex, ey, ew, texto in c.etiquetas:
            ex, ey = x0 + ex, y0 + ey
            # Un trazo corto une la primera fila de etiquetas con el borde de la caja
            if ey == y1 + ETIQUETA_ARRIBA:
                d.line(P(ex + ew / 2, y1, ex + ew / 2, ey), fill=NEUTRO_BORDE, width=2 * s)
            etiqueta(d, ex, ey, texto, ew)

    return img.resize((ANCHO, round(alto)), Image.LANCZOS)


def etiqueta(d: ImageDraw.ImageDraw, x: float, y: float, texto: str, ancho: float) -> None:
    s = ESCALA
    d.rounded_rectangle(
        [x * s, y * s, (x + ancho) * s, (y + ETIQUETA_ALTO) * s],
        radius=ETIQUETA_ALTO / 2 * s,
        fill=NEUTRO_FONDO,
        outline=NEUTRO_BORDE,
        width=2 * s,
    )
    d.text(((x + ETIQUETA_RELLENO) * s, (y + ETIQUETA_ALTO / 2) * s), texto, font=F_TEXTO, fill=NEUTRO_TEXTO, anchor="lm")


def punta(d: ImageDraw.ImageDraw, desde: tuple[float, float], hasta: tuple[float, float]) -> None:
    """Punta de flecha en el extremo de la linea, apoyada en el borde."""
    (x0, y0), (x1, y1) = desde, hasta
    largo_seg = ((x1 - x0) ** 2 + (y1 - y0) ** 2) ** 0.5
    ux, uy = (x1 - x0) / largo_seg, (y1 - y0) / largo_seg
    bx, by = x1 - ux * FLECHA, y1 - uy * FLECHA
    m = FLECHA * 0.5
    puntos = [(x1, y1), (bx - uy * m, by + ux * m), (bx + uy * m, by - ux * m)]
    d.polygon([v * ESCALA for p in puntos for v in p], fill=LINEA)


def main() -> None:
    verificar_asignacion()
    SALIDA.mkdir(parents=True, exist_ok=True)
    for area in AREAS.values():
        cajas, relaciones, alto = construir(area)
        validar(cajas, relaciones, alto, area["titulo"])
        ruta = SALIDA / area["archivo"]
        dibujar(area, cajas, relaciones, alto).save(ruta, optimize=True)
        print(f"{ruta.relative_to(RAIZ)}: {ANCHO} x {round(alto)} px, {len(cajas)} tablas, {len(relaciones)} relaciones")


if __name__ == "__main__":
    main()
