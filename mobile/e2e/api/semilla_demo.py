"""Llena la base de la demo con datos que se vean reales, usando la API como la app.

Uso, desde mobile/:
    python3 -I e2e/api/semilla_demo.py .env ../backend/.env.demo [carpeta con imagenes]

Crea tres artistas, una clienta y la actividad entre ellos: seguidos, me gusta,
comentarios, vistas, un chat sin cotizar, un encargo con la vista previa
entregada y un evento con la fecha reservada. Sin carpeta, las imagenes se
dibujan aca; con carpeta, se usan esas en orden (solo imagenes de prueba: D37).

Es reanudable: cada paso hecho queda en semilla.json, ignorado por git, junto
con los correos y las claves de las cuentas para ingresar en la demo. Volver a
correrlo no duplica nada. No imprime claves ni tokens.
"""

import io
import json
import random
import secrets
import sys
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

AQUI = Path(__file__).parent
ESTADO = AQUI / "semilla.json"
TAMANO_MAXIMO = 5 * 1024 * 1024


def leer_env(ruta):
    datos = {}
    for linea in Path(ruta).read_text().splitlines():
        if "=" in linea and not linea.lstrip().startswith("#"):
            clave, valor = linea.split("=", 1)
            datos[clave.strip()] = valor.strip()
    return datos


app = leer_env(sys.argv[1])
back = leer_env(sys.argv[2])
CARPETA = Path(sys.argv[3]) if len(sys.argv) > 3 else None
SUPA = app["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/")
ANON = app["EXPO_PUBLIC_SUPABASE_ANON_KEY"]
API = app["EXPO_PUBLIC_API_URL"].rstrip("/") + "/api/v1"
SERVICIO = back["SUPABASE_SERVICE_KEY"]

estado = json.loads(ESTADO.read_text()) if ESTADO.exists() else {"cuentas": {}, "hecho": {}}


def guardar():
    # Los tokens vencen y no se escriben nunca: viven solo en memoria
    copia = {
        "cuentas": {k: {x: y for x, y in v.items() if x != "token"} for k, v in estado["cuentas"].items()},
        "hecho": estado["hecho"],
    }
    ESTADO.write_text(json.dumps(copia, indent=2, ensure_ascii=False))


class FallaSemilla(Exception):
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
            texto = r.read().decode(errors="replace") or "null"
            status = r.status
    except urllib.error.HTTPError as e:
        texto = e.read().decode(errors="replace")
        status = e.code
    try:
        return status, json.loads(texto)
    except json.JSONDecodeError:
        return status, texto


def api(metodo, ruta, quien=None, cuerpo=None, esperado=(200, 201, 204)):
    cab = {}
    if quien:
        cab["Authorization"] = f"Bearer {estado['cuentas'][quien]['token']}"
    s, r = pedir(metodo, API + ruta, cuerpo, cab)
    if s not in esperado:
        raise FallaSemilla(f"{metodo} {ruta} como {quien}: {s} {json.dumps(r, ensure_ascii=False)[:300]}")
    return r


def hacer(metodo, ruta, quien, cuerpo=None):
    """Para los pasos que solo importan por hacerse, como seguir o dar me gusta."""
    api(metodo, ruta, quien, cuerpo)
    return True


def una_vez(clave, accion):
    """Corre la accion solo si no quedo hecha; guarda lo que devuelve."""
    if clave in estado["hecho"]:
        return estado["hecho"][clave]
    valor = accion()
    estado["hecho"][clave] = valor
    guardar()
    print(f"  [OK] {clave}")
    return valor


# Imagenes


PALETAS = [
    [(194, 101, 59), (238, 214, 180), (70, 52, 44), (214, 160, 92)],
    [(46, 84, 92), (222, 230, 220), (150, 186, 170), (34, 40, 48)],
    [(120, 60, 90), (246, 222, 210), (208, 120, 110), (60, 40, 70)],
    [(64, 96, 52), (232, 228, 196), (170, 150, 80), (30, 44, 30)],
]
_imagenes_carpeta = sorted(
    p for p in (CARPETA.iterdir() if CARPETA else []) if p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")
)


def orden_de_imagenes():
    """Que imagen de la carpeta usa cada paso, siempre la misma: obras y
    publicaciones de cada artista en orden, y al final la vista previa.

    Antes era un contador que volvia a cero en cada corrida: al retomar una
    corrida cortada, las imagenes quedaban corridas (ver reparar_imagenes.py)."""
    orden = []
    for clave, datos in ARTISTAS.items():
        orden += [f"{clave}.{o['clave']}" for o in datos["obras"]]
        orden += [f"{clave}.{p['clave']}" for p in datos["publicaciones"]]
    return orden + ["vista_previa_aniversario"]


def dibujar(semilla):
    """Una composicion abstracta suave, para que el feed no sean cuadros lisos."""
    azar = random.Random(semilla)
    fondo, claro, oscuro, acento = azar.choice(PALETAS)
    ancho, alto = 1080, 1350
    img = Image.new("RGB", (ancho, alto), fondo)
    trazo = ImageDraw.Draw(img)
    for y in range(alto):
        t = y / alto
        trazo.line([(0, y), (ancho, y)], fill=tuple(int(f * (1 - t) + c * t * 0.6 + f * t * 0.4) for f, c in zip(fondo, claro, strict=True)))
    capa = Image.new("RGB", (ancho, alto))
    mascara = Image.new("L", (ancho, alto), 0)
    dibujo, dibujo_mascara = ImageDraw.Draw(capa), ImageDraw.Draw(mascara)
    for _ in range(azar.randint(5, 9)):
        r = azar.randint(80, 360)
        x, y = azar.randint(0, ancho), azar.randint(0, alto)
        color = azar.choice([claro, oscuro, acento])
        dibujo.ellipse([x - r, y - r, x + r, y + r], fill=color)
        dibujo_mascara.ellipse([x - r, y - r, x + r, y + r], fill=azar.randint(110, 220))
    mascara = mascara.filter(ImageFilter.GaussianBlur(18))
    img.paste(capa, (0, 0), mascara)
    return img


def imagen_jpeg(semilla):
    if _imagenes_carpeta:
        indice = orden_de_imagenes().index(semilla)
        img = Image.open(_imagenes_carpeta[indice % len(_imagenes_carpeta)]).convert("RGB")
        img.thumbnail((1600, 1600))
    else:
        img = dibujar(semilla)
    for calidad in (85, 75, 60):
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=calidad)
        if buf.tell() <= TAMANO_MAXIMO:
            return buf.getvalue()
    raise FallaSemilla("Una imagen no baja de 5 MB")


def subir(quien, semilla):
    datos = imagen_jpeg(semilla)
    r = api("POST", "/medios", quien, {"content_type": "image/jpeg", "tamano_bytes": len(datos)})
    s, cuerpo = pedir("PUT", r["url_subida"], crudo=datos, cabeceras={"Content-Type": "image/jpeg"})
    if s not in (200, 201):
        raise FallaSemilla(f"Subida a Storage: {s} {str(cuerpo)[:200]}")
    api("POST", f"/medios/{r['medio_id']}/confirmar", quien)
    return r["medio_id"]


# Cuentas


def crear_cuenta(clave, nombre, handle):
    cuentas = estado["cuentas"]
    if clave not in cuentas:
        correo = f"demo.{clave}@artistica.test"
        contrasena = secrets.token_urlsafe(12)
        s, r = pedir(
            "POST",
            f"{SUPA}/auth/v1/admin/users",
            {"email": correo, "password": contrasena, "email_confirm": True},
            {"apikey": SERVICIO, "Authorization": f"Bearer {SERVICIO}"},
        )
        if s not in (200, 201):
            raise FallaSemilla(f"Crear la cuenta {correo}: {s} {str(r)[:200]}")
        cuentas[clave] = {"correo": correo, "clave": contrasena, "nombre": nombre, "handle": handle}
        guardar()
        print(f"  [OK] cuenta {correo}")
    ingresar(clave)
    c = cuentas[clave]
    s, r = pedir("GET", API + "/perfiles/yo", cabeceras={"Authorization": f"Bearer {c['token']}"})
    if s == 404:
        s, r = pedir("POST", API + "/perfiles", {"handle": c["handle"], "nombre": nombre}, {"Authorization": f"Bearer {c['token']}"})
        if s == 409:
            # El handle lo tomo otra cuenta: se le suma un sufijo corto
            c["handle"] = f"{c['handle'][:25]}_{secrets.token_hex(2)}"
            r = api("POST", "/perfiles", clave, {"handle": c["handle"], "nombre": nombre})
        elif s != 201:
            raise FallaSemilla(f"Crear el perfil de {clave}: {s} {str(r)[:200]}")
    elif s != 200:
        raise FallaSemilla(f"Leer el perfil de {clave}: {s} {str(r)[:200]}")
    c["id"], c["handle"] = r["id"], r["handle"]
    guardar()


def ingresar(clave):
    c = estado["cuentas"][clave]
    s, r = pedir(
        "POST",
        f"{SUPA}/auth/v1/token?grant_type=password",
        {"email": c["correo"], "password": c["clave"]},
        {"apikey": ANON},
    )
    if s != 200:
        raise FallaSemilla(f"Ingresar como {clave}: {s}")
    c["token"] = r["access_token"]


# Contenido


ARTISTAS = {
    "valeria": {
        "nombre": "Valeria Mora",
        "handle": "valeria_ilustra",
        "perfil": {
            "bio": "Ilustro en estilo anime: retratos, fan art y personajes propios. Miku es mi musa de siempre.",
            "provincia": "Heredia",
            "categorias": ["Dibujantes", "Ilustradora"],
        },
        "plan": "estudio",
        "servicios": [
            {"clave": "retrato", "titulo": "Retrato estilo anime", "descripcion": "Vos, tu pareja o tu personaje, con el fondo que quieras. Entrega en alta resolución para imprimir.", "precio_base": "35000", "tipo": "encargo"},
            {"clave": "caricaturas", "titulo": "Retratos anime en vivo", "descripcion": "Para cumpleaños, convenciones y eventos de empresa. Tres horas, unos 20 retratos.", "precio_base": "60000", "tipo": "evento"},
        ],
        "obras": [
            {"clave": "colibri", "titulo": "Miku en otoño", "descripcion": "Ilustración digital, impresión en papel de algodón de 30 x 40 cm.", "categorias": ["Dibujantes"], "estado": "disponible", "precio": "18000"},
            {"clave": "barva", "titulo": "Miku en la ciudad", "descripcion": "Ilustración digital con muchas mini Mikus escondidas. Impresión de 25 x 35 cm.", "categorias": ["Dibujantes"], "estado": "disponible", "precio": "25000"},
            {"clave": "luna", "titulo": "Miku y las teles viejas", "descripcion": "La primera de mi serie retro. No está a la venta.", "categorias": ["Dibujantes"], "estado": "exhibicion"},
        ],
        "publicaciones": [
            {"clave": "p1", "texto": "Terminé la Miku de otoño, con las hojas rojas que tanto quería probar. Está disponible en mi perfil.", "obra": "colibri"},
            {"clave": "p2", "texto": "La Miku de Halloween ya está lista: boceto, color y los últimos brillos en los dulces."},
            {"clave": "p3", "texto": "Miku paseando por la ciudad. ¿Cuántas mini Mikus encuentran?", "obra": "barva"},
        ],
    },
    "diego": {
        "nombre": "Diego Solano",
        "handle": "diego_splash",
        "perfil": {
            "bio": "Ilustrador digital en Cartago. Dibujo campeones de League of Legends con aire de splash art.",
            "provincia": "Cartago",
            "categorias": ["Dibujantes", "Ilustrador digital"],
        },
        "servicios": [
            {"clave": "taza", "titulo": "Fan art de tu campeón favorito", "descripcion": "Tu campeón, tu skin o tu mascota convertida en campeón. Entrega en alta resolución.", "precio_base": "25000", "tipo": "encargo"},
            {"clave": "platos", "titulo": "Splash art personalizado", "descripcion": "Una escena completa con fondo, luz y hasta tres personajes.", "precio_base": "55000", "tipo": "encargo"},
        ],
        "obras": [
            {"clave": "jarron", "titulo": "Lux, la luz de Demacia", "descripcion": "Ilustración digital, impresión de 40 x 60 cm firmada.", "categorias": ["Dibujantes"], "estado": "disponible", "precio": "30000"},
            {"clave": "cuenco", "titulo": "Zed, maestro de las sombras", "descripcion": "Ilustración digital de mi serie de Jonia.", "categorias": ["Dibujantes"], "estado": "exhibicion"},
        ],
        "publicaciones": [
            {"clave": "p1", "texto": "Lux terminada. Dos días solo en la luz del báculo.", "obra": "jarron"},
            {"clave": "p2", "texto": "Un alquimista de Zaun que se me ocurrió anoche. Probando verdes nuevos para el veneno."},
        ],
    },
    "sofia": {
        "nombre": "Sofía Jiménez",
        "handle": "sofia_pixeles",
        "perfil": {
            "bio": "Pinto personajes de videojuegos en digital. Metroid me crió y Samus es mi heroína.",
            "provincia": "San José",
            "categorias": ["Pintores", "Ilustradora digital"],
        },
        "servicios": [
            {"clave": "sesion", "titulo": "Pintura en vivo para tu evento", "descripcion": "Pinto en vivo en tu torneo, convención o stream. Dos horas y la pieza queda para vos.", "precio_base": "50000", "tipo": "evento"},
            {"clave": "producto", "titulo": "Portada para tu canal o juego", "descripcion": "Para tu canal, tu juego indie o tu emprendimiento: personaje, fondo y logo.", "precio_base": "40000", "tipo": "encargo"},
        ],
        "obras": [
            {"clave": "irazu", "titulo": "Samus, sin casco", "descripcion": "Pintura digital, impresión de 40 x 60 cm firmada.", "categorias": ["Pintores"], "estado": "disponible", "precio": "22000"},
        ],
        "publicaciones": [
            {"clave": "p1", "texto": "Samus sin casco, con el traje de Dread. Media vida esperando dibujarla así.", "obra": "irazu"},
            {"clave": "p2", "texto": "Me pidieron mucho este crossover: Samus vestida de 2B. ¿Qué otro hago?"},
        ],
    },
}

CLIENTA = {"clave": "andrea", "nombre": "Andrea Vargas", "handle": "andrea_vargas", "provincia": "Alajuela"}


def preparar_artista(clave, datos):
    print(f"Artista {datos['nombre']}")
    crear_cuenta(clave, datos["nombre"], datos["handle"])
    una_vez(f"{clave}.artista", lambda: hacer("POST", "/perfiles/yo/artista", clave))
    una_vez(f"{clave}.perfil", lambda: hacer("PATCH", "/perfiles/yo", clave, datos["perfil"]))
    if datos.get("plan"):
        una_vez(f"{clave}.plan", lambda: hacer("PUT", "/perfiles/yo/plan", clave, {"plan": datos["plan"]}))

    def onboarding():
        r = api("POST", "/perfiles/yo/onboarding", clave)
        if r.get("url_onboarding"):
            # Lo que hace expo-web-browser: abrir la pagina de la pasarela simulada
            pedir("GET", r["url_onboarding"])
        r = api("GET", "/perfiles/yo/onboarding", clave)
        if not r.get("puede_cobrar"):
            raise FallaSemilla(f"{clave} no quedo habilitado para cobrar: {r.get('estado')}")
        return True

    una_vez(f"{clave}.onboarding", onboarding)
    for s in datos["servicios"]:
        cuerpo = {k: v for k, v in s.items() if k != "clave"}
        una_vez(f"{clave}.servicio.{s['clave']}", lambda c=cuerpo: api("POST", "/servicios", clave, c)["id"])
    for o in datos["obras"]:
        def crear_obra(o=o):
            cuerpo = {k: v for k, v in o.items() if k != "clave"}
            cuerpo["medios"] = [subir(clave, f"{clave}.{o['clave']}")]
            return api("POST", "/obras", clave, cuerpo)["id"]

        una_vez(f"{clave}.obra.{o['clave']}", crear_obra)
    for p in datos["publicaciones"]:
        def publicar(p=p):
            cuerpo = {"texto": p["texto"], "medios": [subir(clave, f"{clave}.{p['clave']}")]}
            if p.get("obra"):
                cuerpo["obra_id"] = estado["hecho"][f"{clave}.obra.{p['obra']}"]
            return api("POST", "/publicaciones", clave, cuerpo)["id"]

        una_vez(f"{clave}.publicacion.{p['clave']}", publicar)


def hecho(clave):
    return estado["hecho"][clave]


def mensajes(consulta, conversacion):
    for quien, texto in conversacion:
        api("POST", f"/consultas/{consulta}/mensajes", quien, {"texto": texto})
    return True


def actividad():
    a = CLIENTA["clave"]
    print(f"Clienta {CLIENTA['nombre']} y actividad")
    crear_cuenta(a, CLIENTA["nombre"], CLIENTA["handle"])
    una_vez(f"{a}.perfil", lambda: hacer("PATCH", "/perfiles/yo", a, {"provincia": CLIENTA["provincia"], "bio": "Me encanta regalar arte hecho a mano."}))

    # Seguidos y me gusta
    for artista in ARTISTAS:
        handle = estado["cuentas"][artista]["handle"]
        una_vez(f"{a}.sigue.{artista}", lambda h=handle: hacer("POST", f"/artistas/{h}/seguir", a))
    una_vez("valeria.sigue.sofia", lambda: hacer("POST", f"/artistas/{estado['cuentas']['sofia']['handle']}/seguir", "valeria"))
    una_vez("diego.sigue.valeria", lambda: hacer("POST", f"/artistas/{estado['cuentas']['valeria']['handle']}/seguir", "diego"))
    me_gusta = [(a, "valeria.publicacion.p1"), (a, "valeria.publicacion.p3"), (a, "diego.publicacion.p1"), (a, "sofia.publicacion.p1"), ("sofia", "valeria.publicacion.p1"), ("diego", "sofia.publicacion.p1")]
    for quien, pub in me_gusta:
        una_vez(f"{quien}.me_gusta.{pub}", lambda q=quien, p=pub: hacer("PUT", f"/publicaciones/{hecho(p)}/me-gusta", q))

    # Comentarios con una respuesta del artista
    def comentar():
        pub = hecho("valeria.publicacion.p1")
        c = api("POST", f"/publicaciones/{pub}/comentarios", a, {"texto": "¡Esas hojas rojas! Me encanta cómo quedó."})
        api("POST", f"/publicaciones/{pub}/comentarios", "valeria", {"texto": "¡Gracias, Andrea! Fueron como 6 horas solo en las hojas.", "respuesta_a": c["id"]})
        api("POST", f"/publicaciones/{pub}/comentarios", "sofia", {"texto": "Preciosa, Vale. Ese turquesa con el rojo se ve increíble."})
        api("POST", f"/publicaciones/{hecho('diego.publicacion.p2')}/comentarios", a, {"texto": "¿Vas a hacer más personajes de Zaun?"})
        return True

    una_vez("comentarios", comentar)

    # Vistas para que el panel de metricas tenga datos
    publicaciones = [v for k, v in estado["hecho"].items() if k.split(".")[1:2] == ["publicacion"]]
    una_vez(f"{a}.vistas", lambda: hacer("POST", "/metricas/vistas", a, {"publicaciones": publicaciones}))
    una_vez("diego.vistas", lambda: hacer("POST", "/metricas/vistas", "diego", {"publicaciones": publicaciones}))

    # Encargo a mitad de camino: anticipo pagado y vista previa entregada.
    # En la demo se puede autorizar el saldo, aprobar y entregar el final.
    def consulta_encargo():
        r = api("POST", "/consultas", a, {"artista_id": estado["cuentas"]["valeria"]["id"], "servicio_id": hecho("valeria.servicio.retrato"), "texto": "¡Hola! Quiero un dibujo de mi novio y yo como personajes de Wuthering Waves, para nuestro aniversario."})
        mensajes(r["id"], [
            ("valeria", "¡Hola, Andrea! Con gusto. ¿Me mandás un par de fotos de los dos y me contás cómo se imaginan la escena?"),
            (a, "Listo: él tiene el pelo negro y yo rojo. Nos gustaría acostados en el pasto, debajo de un árbol."),
            ("valeria", "Perfecto. Te preparo la cotización con fondo de bosque y entrega en una semana."),
        ])
        return r["id"]

    consulta = una_vez("consulta.encargo", consulta_encargo)

    def pedido_encargo():
        r = api("POST", f"/consultas/{consulta}/cotizacion", "valeria", {"tipo": "encargo", "descripcion": "Ilustración de pareja estilo Wuthering Waves, fondo de bosque, entrega en alta resolución", "monto_total": "38000", "anticipo_porcentaje": "30", "fecha_entrega_estimada": "2026-11-28T18:00:00-06:00"})
        return r["id"]

    pedido = una_vez("pedido.encargo", pedido_encargo)
    una_vez("pedido.encargo.anticipo", lambda: api("POST", f"/pedidos/{pedido}/anticipo", a, {"metodo_pago_id": "medio_falso_ok"})["resultado"])
    una_vez("pedido.encargo.iniciar", lambda: hacer("POST", f"/pedidos/{pedido}/iniciar", "valeria"))
    una_vez("pedido.encargo.vista_previa", lambda: api("POST", f"/pedidos/{pedido}/vistas-previas", "valeria", {"medio_id": subir("valeria", "vista_previa_aniversario"), "nota": "Primera versión. Decime si querés más luz entre las hojas."})["id"])

    # Evento con la fecha reservada: falta pagar el saldo antes del evento
    def consulta_evento():
        r = api("POST", "/consultas", a, {"artista_id": estado["cuentas"]["valeria"]["id"], "servicio_id": hecho("valeria.servicio.caricaturas"), "texto": "¿Tenés libre el 12 de diciembre para el cumpleaños de mi hermana? Seríamos unas 30 personas."})
        mensajes(r["id"], [("valeria", "¡Sí, esa fecha la tengo! Te mando la propuesta con el anticipo para reservarla.")])
        return r["id"]

    consulta_ev = una_vez("consulta.evento", consulta_evento)
    pedido_ev = una_vez("pedido.evento", lambda: api("POST", f"/consultas/{consulta_ev}/cotizacion", "valeria", {"tipo": "evento", "descripcion": "Retratos anime en vivo, 3 horas", "monto_total": "60000", "anticipo_porcentaje": "40", "fecha_evento": "2026-12-12T15:00:00-06:00", "lugar_evento": "Salón comunal de Grecia"})["id"])
    una_vez("pedido.evento.anticipo", lambda: api("POST", f"/pedidos/{pedido_ev}/anticipo", a, {"metodo_pago_id": "medio_falso_ok"})["resultado"])

    # Chat sin cotizar: en la demo el artista cotiza en vivo
    def consulta_diego():
        r = api("POST", "/consultas", a, {"artista_id": estado["cuentas"]["diego"]["id"], "servicio_id": hecho("diego.servicio.taza"), "texto": "¡Hola, Diego! ¿Podés dibujar a mi gata como si fuera Yuumi?"})
        mensajes(r["id"], [("diego", "¡Claro! Mandame unas fotos de ella y te digo cuánto sale. ¿La querés con el libro de Yuumi o con una skin?")])
        return r["id"]

    una_vez("consulta.diego", consulta_diego)


if __name__ == "__main__":
    try:
        for clave, datos in ARTISTAS.items():
            preparar_artista(clave, datos)
        actividad()
    except FallaSemilla as e:
        print(f"\nSe detuvo: {e}\nLo hecho quedo guardado; al corregir, volver a correrlo sigue desde ahi.")
        sys.exit(1)
    finally:
        guardar()
    print("\nListo. Cuentas para ingresar en la demo (las claves estan en e2e/api/semilla.json):")
    for c in estado["cuentas"].values():
        print(f"  {c['nombre']:<16} {c['correo']:<34} @{c['handle']}")
