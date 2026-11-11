"""Repara las imagenes corridas de la semilla del 2026-11-11.

La semilla elegia la imagen con un contador que volvia a cero en cada
corrida. La primera corrida se corto despues de la publicacion 1 de Valeria;
al retomarla, el contador arranco de nuevo y desde ahi todo quedo corrido:
Diego quedo con imagenes de Miku, Sofia con las de League of Legends y la
vista previa del encargo de aniversario con una de LoL. Eso ademas genero
reportes falsos de "copia detectada".

Uso, desde mobile/:
    python3 -I e2e/api/reparar_imagenes.py .env --simular      # solo muestra la lista
    python3 -I e2e/api/reparar_imagenes.py .env                # repara
    python3 -I e2e/api/reparar_imagenes.py .env otra/carpeta   # si las imagenes no estan en ~/fotos-demo

Solo usa la anon key de mobile/.env y las cuentas de e2e/api/semilla.json. Con
la cuenta de cada duenio borra lo que quedo con la imagen equivocada, lo vuelve
a crear con la correcta y rehace lo que dependia de eso (me gusta, el
comentario de Andrea, las vistas y los casos de moderacion afectados). Los
reportes viejos de esos cruces quedan en la cola: se descartan desde el panel.
"""

import ast
import io
import json
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image

AQUI = Path(__file__).parent
SEMILLA = AQUI / "semilla.json"
CASOS = AQUI / "casos.json"

argumentos = [a for a in sys.argv[1:] if not a.startswith("--")]
SIMULAR = "--simular" in sys.argv
CARPETA = Path(argumentos[1]) if len(argumentos) > 1 else Path.home() / "fotos-demo"

# Lo que quedo con la imagen equivocada, en el orden en que se rehace. La
# publicacion 3 de Valeria no esta: le toco la 02, que es la misma imagen que
# le correspondia (la 06 es una copia de la 02)
OBRAS = ["diego.jarron", "diego.cuenco", "sofia.irazu"]
PUBLICACIONES = ["valeria.p2", "diego.p1", "diego.p2", "sofia.p1", "sofia.p2"]
# Lo de casos_moderacion.py que colgaba de publicaciones que se borran
CASOS_AFECTADOS = ["comentario.acoso", "reporte.acoso", "comentario.spam", "reporte.spam", "reporte.ia"]


def leer_artistas():
    """ARTISTAS y el orden de imagenes salen de semilla_demo.py, sin ejecutarlo."""
    arbol = ast.parse((AQUI / "semilla_demo.py").read_text())
    nodo = next(n for n in arbol.body if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == "ARTISTAS")
    artistas = ast.literal_eval(nodo.value)
    orden = []
    for clave, datos in artistas.items():
        orden += [f"{clave}.{o['clave']}" for o in datos["obras"]]
        orden += [f"{clave}.{p['clave']}" for p in datos["publicaciones"]]
    return artistas, orden + ["vista_previa_aniversario"]


ARTISTAS, ORDEN = leer_artistas()
IMAGENES = sorted(p for p in CARPETA.iterdir() if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"))
semilla = json.loads(SEMILLA.read_text())
hecho = semilla["hecho"]


def dato(paso):
    """("diego", "obras", {...}) para "diego.jarron"."""
    artista, clave = paso.split(".")
    for tipo in ("obras", "publicaciones"):
        for item in ARTISTAS[artista][tipo]:
            if item["clave"] == clave:
                return artista, tipo, item
    raise KeyError(paso)


def archivo(paso):
    return IMAGENES[ORDEN.index(paso) % len(IMAGENES)]


def simular():
    print(f"Imágenes de {CARPETA}\n")
    print("Se borran y se vuelven a crear con la imagen correcta:")
    for paso in OBRAS + PUBLICACIONES:
        artista, tipo, item = dato(paso)
        clave_hecho = f"{artista}.{'obra' if tipo == 'obras' else 'publicacion'}.{item['clave']}"
        nombre = item.get("titulo") or item["texto"][:60] + "…"
        print(f"  {tipo[:-1]:<12} {artista:<8} {nombre:<62} id {str(hecho.get(clave_hecho, 'sin crear'))[:8]}  ->  {archivo(paso).name}")
    print(f"\nVista previa nueva del encargo de aniversario  ->  {archivo('vista_previa_aniversario').name}")
    print("\nSe rehace: me gusta de Andrea y Diego, el comentario de Andrea a Diego, las vistas de las métricas,")
    print("y de casos_moderacion.py el acoso, el spam y el reporte de IA (colgaban de publicaciones que se borran).")
    print("\nNo se toca: cuentas, servicios, las obras de Valeria, sus publicaciones 1 y 3, los pedidos, los chats")
    print("ni la copia de Sofía (\"Otoño turquesa\"). Los reportes viejos de los cruces se descartan desde el panel.")


# Llamadas a la API, como la app

app = {}
tokens = {}


class FallaReparacion(Exception):
    pass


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
        c = semilla["cuentas"][quien]
        s, r = pedir(
            "POST",
            f"{app['url_supa']}/auth/v1/token?grant_type=password",
            {"email": c["correo"], "password": c["clave"]},
            {"apikey": app["anon"]},
        )
        if s != 200:
            raise FallaReparacion(f"Ingresar como {quien}: {s}")
        tokens[quien] = r["access_token"]
    return tokens[quien]


def api(metodo, ruta, quien, cuerpo=None, aceptar=(200, 201, 204)):
    s, r = pedir(metodo, app["api"] + ruta, cuerpo, {"Authorization": f"Bearer {token(quien)}"})
    if s not in aceptar:
        raise FallaReparacion(f"{metodo} {ruta} como {quien}: {s} {json.dumps(r, ensure_ascii=False)[:300]}")
    return r


def jpeg(ruta):
    img = Image.open(ruta).convert("RGB")
    img.thumbnail((1600, 1600))
    for calidad in (85, 75, 60):
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=calidad)
        if buf.tell() <= 5 * 1024 * 1024:
            return buf.getvalue()
    raise FallaReparacion(f"{ruta.name} no baja de 5 MB")


def subir(quien, ruta):
    datos = jpeg(ruta)
    r = api("POST", "/medios", quien, {"content_type": "image/jpeg", "tamano_bytes": len(datos)})
    s, cuerpo = pedir("PUT", r["url_subida"], crudo=datos, cabeceras={"Content-Type": "image/jpeg"})
    if s not in (200, 201):
        raise FallaReparacion(f"Subida a Storage: {s} {str(cuerpo)[:200]}")
    api("POST", f"/medios/{r['medio_id']}/confirmar", quien)
    return r["medio_id"]


def guardar():
    SEMILLA.write_text(json.dumps(semilla, indent=2, ensure_ascii=False))


def reparar():
    # Se marca cada paso en semilla.json: si se corta, volver a correrlo sigue
    reparado = semilla.setdefault("reparado", [])

    def paso(nombre, accion, opcional=False):
        if nombre in reparado:
            return
        try:
            accion()
        except FallaReparacion as e:
            if not opcional:
                raise
            # No frena lo demas: se avisa y se puede reintentar despues
            print(f"  [AVISO] {nombre}: {e}")
            return
        reparado.append(nombre)
        guardar()
        print(f"  [OK] {nombre}")

    print("Borrar lo que quedó con la imagen equivocada")
    for p in PUBLICACIONES:
        artista, _, item = dato(p)
        clave = f"{artista}.publicacion.{item['clave']}"
        # 404: ya no estaba
        paso(f"borrar {clave}", lambda a=artista, c=clave: api("DELETE", f"/publicaciones/{hecho[c]}", a, aceptar=(204, 404)))
    for o in OBRAS:
        artista, _, item = dato(o)
        clave = f"{artista}.obra.{item['clave']}"
        paso(f"borrar {clave}", lambda a=artista, c=clave: api("DELETE", f"/obras/{hecho[c]}", a, aceptar=(204, 404)))

    print("Volver a crear con la imagen correcta")
    for o in OBRAS:
        artista, _, item = dato(o)
        clave = f"{artista}.obra.{item['clave']}"

        def crear_obra(a=artista, i=item, c=clave, p=o):
            cuerpo = {k: v for k, v in i.items() if k != "clave"}
            cuerpo["medios"] = [subir(a, archivo(p))]
            hecho[c] = api("POST", "/obras", a, cuerpo)["id"]

        paso(f"crear {clave}", crear_obra)
    for p in PUBLICACIONES:
        artista, _, item = dato(p)
        clave = f"{artista}.publicacion.{item['clave']}"

        def crear_publicacion(a=artista, i=item, c=clave, q=p):
            cuerpo = {"texto": i["texto"], "medios": [subir(a, archivo(q))]}
            if i.get("obra"):
                cuerpo["obra_id"] = hecho[f"{a}.obra.{i['obra']}"]
            hecho[c] = api("POST", "/publicaciones", a, cuerpo)["id"]

        paso(f"crear {clave}", crear_publicacion)

    print("Rehacer lo que dependía de eso")
    for quien, pub in [("andrea", "diego.publicacion.p1"), ("andrea", "sofia.publicacion.p1"), ("diego", "sofia.publicacion.p1")]:
        paso(f"me gusta {quien} {pub}", lambda q=quien, p=pub: api("PUT", f"/publicaciones/{hecho[p]}/me-gusta", q))
    paso(
        "comentario de andrea a diego",
        lambda: api("POST", f"/publicaciones/{hecho['diego.publicacion.p2']}/comentarios", "andrea", {"texto": "¿Vas a hacer más personajes de Zaun?"}),
    )
    nuevas = [hecho[f"{dato(p)[0]}.publicacion.{dato(p)[2]['clave']}"] for p in PUBLICACIONES]
    for quien in ("andrea", "diego"):
        paso(f"vistas {quien}", lambda q=quien: api("POST", "/metricas/vistas", q, {"publicaciones": nuevas}))
    paso(
        "vista previa del aniversario",
        lambda: api(
            "POST",
            f"/pedidos/{hecho['pedido.encargo']}/vistas-previas",
            "valeria",
            {"medio_id": subir("valeria", archivo("vista_previa_aniversario")), "nota": "Primera versión. Decime si querés más luz entre las hojas."},
        ),
        # La API puede no aceptar una segunda vista previa en este estado
        opcional=True,
    )

    print("Casos de moderación que colgaban de lo borrado")

    def rehacer_casos():
        if CASOS.exists():
            casos = json.loads(CASOS.read_text())
            for clave in CASOS_AFECTADOS:
                casos.pop(clave, None)
            CASOS.write_text(json.dumps(casos, indent=2, ensure_ascii=False))
        r = subprocess.run([sys.executable, "-I", str(AQUI / "casos_moderacion.py"), sys.argv[1]], capture_output=True, text=True)
        print(r.stdout.strip())
        if r.returncode != 0:
            raise FallaReparacion("casos_moderacion.py no terminó")

    paso("casos de moderacion", rehacer_casos)


if __name__ == "__main__":
    if len(IMAGENES) < len(ORDEN):
        print(f"En {CARPETA} hay {len(IMAGENES)} imágenes y hacen falta {len(ORDEN)}.")
        sys.exit(1)
    if SIMULAR:
        simular()
        sys.exit(0)
    for linea in Path(sys.argv[1]).read_text().splitlines():
        if "=" in linea and not linea.lstrip().startswith("#"):
            k, v = linea.split("=", 1)
            app[k.strip()] = v.strip()
    app["url_supa"] = app["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/")
    app["anon"] = app["EXPO_PUBLIC_SUPABASE_ANON_KEY"]
    app["api"] = app["EXPO_PUBLIC_API_URL"].rstrip("/") + "/api/v1"
    try:
        reparar()
    except FallaReparacion as e:
        print(f"\nSe detuvo: {e}\nLo hecho quedó guardado; volver a correrlo sigue desde ahí.")
        sys.exit(1)
    print("\nListo. En el panel, descartá los reportes de copia de hace unas horas entre Valeria, Diego y Sofía.")
