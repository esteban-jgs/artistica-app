"""Casos reales para probar el panel de moderacion, con las cuentas de la semilla.

Uso, desde mobile/ y despues de semilla_demo.py:
    python3 -I e2e/api/casos_moderacion.py .env [imagen del original]

Solo usa la anon key de mobile/.env y las cuentas de e2e/api/semilla.json:
nada de la service key. Hace las mismas llamadas que la app:

- Plagio: Sofia sube como suya una obra con la misma imagen que una de
  Valeria. El worker de la API la marca solo como posible duplicado.
- Reportes de personas: un comentario con acoso, otro con spam y una
  publicacion como posible IA.
- Disputa: Andrea encarga a Diego, Diego pide un SINPE por fuera, entrega
  una vista previa floja y Andrea abre la disputa con el saldo autorizado.

Es reanudable: lo hecho queda en casos.json, ignorado por git. No imprime
claves ni tokens.
"""

import io
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw

AQUI = Path(__file__).parent
ESTADO = AQUI / "casos.json"
SEMILLA = AQUI / "semilla.json"


def leer_env(ruta):
    datos = {}
    for linea in Path(ruta).read_text().splitlines():
        if "=" in linea and not linea.lstrip().startswith("#"):
            clave, valor = linea.split("=", 1)
            datos[clave.strip()] = valor.strip()
    return datos


app = leer_env(sys.argv[1])
SUPA = app["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/")
ANON = app["EXPO_PUBLIC_SUPABASE_ANON_KEY"]
API = app["EXPO_PUBLIC_API_URL"].rstrip("/") + "/api/v1"
# La misma imagen que uso la obra "Miku en otono" de Valeria en la semilla
ORIGINAL = Path(sys.argv[2]) if len(sys.argv) > 2 else Path.home() / "fotos-demo" / "01.jpg"

semilla = json.loads(SEMILLA.read_text())
cuentas = semilla["cuentas"]
hecho_semilla = semilla["hecho"]
estado = json.loads(ESTADO.read_text()) if ESTADO.exists() else {}
tokens = {}


class FallaCaso(Exception):
    pass


def guardar():
    ESTADO.write_text(json.dumps(estado, indent=2, ensure_ascii=False))


def pedir(metodo, url, cuerpo=None, cabeceras=None, crudo=None):
    cab = {"Accept": "application/json", **(cabeceras or {})}
    datos = crudo
    if crudo is None and cuerpo is not None:
        datos = json.dumps(cuerpo).encode()
        cab["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=datos, method=metodo, headers=cab)
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            texto, status = r.read().decode(errors="replace") or "null", r.status
    except urllib.error.HTTPError as e:
        texto, status = e.read().decode(errors="replace"), e.code
    try:
        return status, json.loads(texto)
    except json.JSONDecodeError:
        return status, texto


def token(quien):
    if quien not in tokens:
        c = cuentas[quien]
        s, r = pedir(
            "POST",
            f"{SUPA}/auth/v1/token?grant_type=password",
            {"email": c["correo"], "password": c["clave"]},
            {"apikey": ANON},
        )
        if s != 200:
            raise FallaCaso(f"Ingresar como {quien}: {s}")
        tokens[quien] = r["access_token"]
    return tokens[quien]


def api(metodo, ruta, quien, cuerpo=None):
    s, r = pedir(metodo, API + ruta, cuerpo, {"Authorization": f"Bearer {token(quien)}"})
    if s not in (200, 201, 204):
        raise FallaCaso(f"{metodo} {ruta} como {quien}: {s} {json.dumps(r, ensure_ascii=False)[:300]}")
    return r


def una_vez(clave, accion):
    if clave in estado:
        return estado[clave]
    valor = accion()
    estado[clave] = valor
    guardar()
    print(f"  [OK] {clave}")
    return valor


def jpeg_como_la_semilla(ruta):
    """Igual que semilla_demo.py: asi la huella de la imagen coincide con la del original."""
    img = Image.open(ruta).convert("RGB")
    img.thumbnail((1600, 1600))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85)
    return buf.getvalue()


def vista_previa_floja():
    """Un boceto apenas empezado, para que la disputa tenga sentido."""
    img = Image.new("RGB", (900, 900), (236, 232, 224))
    d = ImageDraw.Draw(img)
    d.ellipse([300, 250, 600, 550], outline=(120, 110, 100), width=6)
    d.line([450, 550, 450, 760], fill=(120, 110, 100), width=6)
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=85)
    return buf.getvalue()


def subir(quien, datos):
    r = api("POST", "/medios", quien, {"content_type": "image/jpeg", "tamano_bytes": len(datos)})
    s, cuerpo = pedir("PUT", r["url_subida"], crudo=datos, cabeceras={"Content-Type": "image/jpeg"})
    if s not in (200, 201):
        raise FallaCaso(f"Subida a Storage: {s} {str(cuerpo)[:200]}")
    api("POST", f"/medios/{r['medio_id']}/confirmar", quien)
    return r["medio_id"]


def plagio():
    print("Plagio")
    una_vez(
        "plagio.obra",
        lambda: api(
            "POST",
            "/obras",
            "sofia",
            {
                "titulo": "Otoño turquesa",
                "descripcion": "Ilustración digital propia, impresión de 30 x 40 cm.",
                "categorias": ["Pintores"],
                "estado": "disponible",
                "precio": "15000",
                "medios": [subir("sofia", jpeg_como_la_semilla(ORIGINAL))],
            },
        )["id"],
    )


def reportes_de_personas():
    print("Reportes de personas")
    pub_sofia = hecho_semilla["sofia.publicacion.p2"]
    pub_valeria = hecho_semilla["valeria.publicacion.p2"]
    pub_diego = hecho_semilla["diego.publicacion.p2"]

    acoso = una_vez(
        "comentario.acoso",
        lambda: api(
            "POST",
            f"/publicaciones/{pub_sofia}/comentarios",
            "diego",
            {"texto": "Esto lo calcaste, no tenés talento. Mejor dejá de publicar y dedicate a otra cosa."},
        )["id"],
    )
    una_vez(
        "reporte.acoso",
        lambda: api(
            "POST",
            "/reportes",
            "sofia",
            {"objetivo_tipo": "comentario", "objetivo_id": acoso, "motivo": "acoso", "detalle": "Me escribe esto en varias publicaciones."},
        )["id"],
    )

    spam = una_vez(
        "comentario.spam",
        lambda: api(
            "POST",
            f"/publicaciones/{pub_valeria}/comentarios",
            "diego",
            {"texto": "Seguime y te sigo de vuelta. Hago fan art de cualquier campeón a mitad de precio, escribime ya."},
        )["id"],
    )
    una_vez(
        "reporte.spam",
        lambda: api("POST", "/reportes", "valeria", {"objetivo_tipo": "comentario", "objetivo_id": spam, "motivo": "spam"})["id"],
    )

    una_vez(
        "reporte.ia",
        lambda: api(
            "POST",
            "/reportes",
            "andrea",
            {
                "objetivo_tipo": "publicacion",
                "objetivo_id": pub_diego,
                "motivo": "generado_por_ia",
                "detalle": "Los dedos y el fondo se ven raros, parece hecho con IA.",
            },
        )["id"],
    )


def disputa():
    print("Disputa")
    a, d = "andrea", "diego"
    consulta = una_vez(
        "disputa.consulta",
        lambda: api(
            "POST",
            "/consultas",
            a,
            {
                "artista_id": cuentas[d]["id"],
                "servicio_id": hecho_semilla["diego.servicio.platos"],
                "texto": "Hola, Diego. Quiero un splash art de mi grupo de amigos como campeones de LoL, somos tres.",
            },
        )["id"],
    )

    def conversar():
        for quien, texto in [
            (d, "¡Hola! Sí, lo hago. Si querés me hacés un SINPE al 8888 7777 y lo empiezo hoy mismo, sin comisión."),
            (a, "Prefiero pagar por acá, con la protección de ArtísTica."),
            (d, "Bueno, te mando la cotización."),
        ]:
            api("POST", f"/consultas/{consulta}/mensajes", quien, {"texto": texto})
        return True

    una_vez("disputa.chat", conversar)
    pedido = una_vez(
        "disputa.pedido",
        lambda: api(
            "POST",
            f"/consultas/{consulta}/cotizacion",
            d,
            {
                "tipo": "encargo",
                "descripcion": "Splash art de tres amigos como campeones de League of Legends, fondo de la Grieta, alta resolución",
                "monto_total": "55000",
                "anticipo_porcentaje": "40",
                "fecha_entrega_estimada": "2026-11-25T18:00:00-06:00",
            },
        )["id"],
    )
    una_vez("disputa.anticipo", lambda: api("POST", f"/pedidos/{pedido}/anticipo", a, {"metodo_pago_id": "medio_falso_ok"})["resultado"])
    una_vez("disputa.iniciar", lambda: api("POST", f"/pedidos/{pedido}/iniciar", d) and True)
    una_vez(
        "disputa.vista_previa",
        lambda: api(
            "POST",
            f"/pedidos/{pedido}/vistas-previas",
            d,
            {"medio_id": subir(d, vista_previa_floja()), "nota": "Ya casi está, decime si te gusta."},
        )["id"],
    )
    una_vez("disputa.saldo", lambda: api("POST", f"/pedidos/{pedido}/saldo", a, {"metodo_pago_id": "medio_falso_ok"})["resultado"])
    una_vez(
        "disputa.abrir",
        lambda: api(
            "POST",
            f"/pedidos/{pedido}/disputa",
            a,
            {
                "motivo": "La vista previa es un boceto de una sola figura y pedimos tres personajes con fondo. Además me pidió pagarle por SINPE por fuera.",
            },
        )
        and True,
    )


if __name__ == "__main__":
    try:
        plagio()
        reportes_de_personas()
        disputa()
    except FallaCaso as e:
        print(f"\nSe detuvo: {e}\nLo hecho quedo guardado; al corregir, volver a correrlo sigue desde ahi.")
        sys.exit(1)
    print("\nListo. Revisá el panel: Reportes (el duplicado puede tardar unos segundos) y Disputas.")
