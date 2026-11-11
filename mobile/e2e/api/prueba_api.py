"""Recorre los flujos contra la API de la demo con las mismas llamadas que la app.

Uso: python3 prueba_api.py <ruta a mobile/.env> <ruta a backend/.env.demo> [flujos...]
Guarda el estado (cuentas, ids) en estado.json, ignorado por git, para seguir donde quedo.
No imprime llaves ni tokens.
"""

import io
import json
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

AQUI = Path(__file__).parent
ESTADO = AQUI / "estado.json"


def leer_env(ruta):
    datos = {}
    for linea in Path(ruta).read_text().splitlines():
        if "=" in linea and not linea.lstrip().startswith("#"):
            clave, valor = linea.split("=", 1)
            datos[clave.strip()] = valor.strip()
    return datos


app = leer_env(sys.argv[1])
back = leer_env(sys.argv[2])
SUPA = app["EXPO_PUBLIC_SUPABASE_URL"].rstrip("/")
ANON = app["EXPO_PUBLIC_SUPABASE_ANON_KEY"]
API = app["EXPO_PUBLIC_API_URL"].rstrip("/") + "/api/v1"
SERVICIO = back["SUPABASE_SERVICE_KEY"]

estado = json.loads(ESTADO.read_text()) if ESTADO.exists() else {}


def guardar():
    ESTADO.write_text(json.dumps(estado, indent=2))


def pedir(metodo, url, cuerpo=None, cabeceras=None, crudo=None):
    cab = {"Accept": "application/json", **(cabeceras or {})}
    datos = None
    if crudo is not None:
        datos = crudo
    elif cuerpo is not None:
        datos = json.dumps(cuerpo).encode()
        cab["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=datos, method=metodo, headers=cab)
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            bruto = r.read()
            try:
                texto = bruto.decode() or "null"
            except UnicodeDecodeError:
                # Un archivo, como la imagen publica
                return r.status, bruto
            try:
                return r.status, json.loads(texto)
            except json.JSONDecodeError:
                return r.status, texto
    except urllib.error.HTTPError as e:
        texto = e.read().decode()
        try:
            return e.code, json.loads(texto)
        except json.JSONDecodeError:
            return e.code, texto


fallas = []


def paso(nombre, esperado, status, cuerpo=None):
    ok = status in (esperado if isinstance(esperado, tuple) else (esperado,))
    marca = "OK " if ok else "FALLA"
    detalle = ""
    if not ok:
        detalle = f" -> {status} {json.dumps(cuerpo, ensure_ascii=False)[:300]}"
        fallas.append(nombre)
    print(f"  [{marca}] {nombre}{detalle}")
    return ok


def api(metodo, ruta, quien=None, cuerpo=None):
    cab = {}
    if quien:
        cab["Authorization"] = f"Bearer {estado[quien]['token']}"
    return pedir(metodo, API + ruta, cuerpo, cab)


# Cuentas


def crear_cuenta(rol):
    if rol in estado:
        return
    sufijo = secrets.token_hex(3)
    correo = f"prueba.{rol}.{sufijo}@artistica.test"
    clave = secrets.token_urlsafe(16)
    s, r = pedir(
        "POST",
        f"{SUPA}/auth/v1/admin/users",
        {"email": correo, "password": clave, "email_confirm": True},
        {"apikey": SERVICIO, "Authorization": f"Bearer {SERVICIO}"},
    )
    paso(f"crear cuenta confirmada de {rol} (admin de Supabase)", (200, 201), s, r)
    estado[rol] = {"correo": correo, "clave": clave, "handle": f"prueba_{rol}_{sufijo}"}
    guardar()


def ingresar(rol):
    c = estado[rol]
    s, r = pedir(
        "POST",
        f"{SUPA}/auth/v1/token?grant_type=password",
        {"email": c["correo"], "password": c["clave"]},
        {"apikey": ANON},
    )
    paso(f"{rol} ingresa con correo y clave (anon key, como la app)", 200, s, r)
    c["token"] = r["access_token"]


def flujo_f01_f02():
    print("F01/F02 cuenta y perfil")
    for rol in ("artista", "cliente"):
        crear_cuenta(rol)
        ingresar(rol)
        s, r = api("GET", "/perfiles/yo", rol)
        if s == 404:
            paso(f"{rol}: GET /perfiles/yo sin perfil da 404 (la app manda al registro)", 404, s, r)
            nombre = "Artista de Prueba" if rol == "artista" else "Cliente de Prueba"
            s, r = api("POST", "/perfiles", rol, {"handle": estado[rol]["handle"], "nombre": nombre})
            paso(f"{rol}: POST /perfiles", 201, s, r)
        else:
            paso(f"{rol}: GET /perfiles/yo", 200, s, r)
        estado[rol]["id"] = r.get("id")
    s, r = api("POST", "/perfiles/yo/artista", "artista")
    paso("artista: POST /perfiles/yo/artista", 200, s, r)
    paso("artista: es_artista quedo en verdadero", True, r.get("es_artista") if isinstance(r, dict) else None)
    s, r = api(
        "PATCH",
        "/perfiles/yo",
        "artista",
        {"bio": "Ilustro escenas suaves.", "provincia": "Heredia", "categorias": ["Ilustradora"]},
    )
    paso("artista: PATCH /perfiles/yo con bio, provincia y categorias (lo que manda editar-perfil)", 200, s, r)
    s, r = api("PATCH", "/perfiles/yo", "artista", {"bio": "Llamame al 8888 1234"})
    paso("artista: bio con telefono da 422", 422, s, r)
    s, r = api("POST", "/perfiles", "cliente", {"handle": "ana_88881234", "nombre": "X"})
    paso("handle con telefono rechazado por el esquema: 422", 422, s, r)
    guardar()


def imagen_jpeg():
    from PIL import Image

    img = Image.new("RGB", (800, 1000), (194, 101, 59))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=80)
    return buf.getvalue()


def subir(rol):
    datos = imagen_jpeg()
    s, r = api("POST", "/medios", rol, {"content_type": "image/jpeg", "tamano_bytes": len(datos)})
    if not paso(f"{rol}: POST /medios pide la URL firmada", 201, s, r):
        return None
    medio = r["medio_id"]
    s2, r2 = pedir("PUT", r["url_subida"], crudo=datos, cabeceras={"Content-Type": "image/jpeg"})
    if not paso(f"{rol}: PUT del archivo a Storage con url_subida (como subirImagen)", (200, 201), s2, r2):
        return None
    s3, r3 = api("POST", f"/medios/{medio}/confirmar", rol)
    paso(f"{rol}: POST /medios/{{id}}/confirmar", 200, s3, r3)
    return medio


def flujo_f03():
    print("F03 subir imagen y publicar")
    s, r = api("POST", "/publicaciones", "cliente", {"texto": "hola", "medios": []})
    paso("cliente (no artista) no puede publicar: 403", 403, s, r)
    s, r = api("POST", "/publicaciones", "artista", {"texto": "", "medios": []})
    paso("publicar sin texto da 422", 422, s, r)
    s, r = api("POST", "/medios", "artista", {"content_type": "image/heic", "tamano_bytes": 1000})
    paso("tipo de imagen no permitido da 422", 422, s, r)
    s, r = api("POST", "/medios", "artista", {"content_type": "image/jpeg", "tamano_bytes": 6 * 1024 * 1024})
    paso("imagen de mas de 5 MB da 422", 422, s, r)
    if "publicacion" in estado:
        s, r = api("GET", f"/publicaciones/{estado['publicacion']}", "artista")
        paso("reusa la publicacion de prueba ya creada", 200, s, r)
        s = 201
    else:
        medio = subir("artista")
        if not medio:
            return
        s, r = api("POST", "/publicaciones", "artista", {"texto": "Primera obra de prueba", "medios": [medio]})
    if paso("artista: POST /publicaciones con la imagen", 201, s, r):
        estado["publicacion"] = r["id"]
        img = r["medios"][0] if r.get("medios") else {}
        paso("la publicacion trae url de la imagen", True, bool(img.get("url")))
        paso("la publicacion trae el id del artista (lote 12)", estado["artista"]["id"], r["artista"].get("id"))
        if img.get("url"):
            s4, _ = pedir("GET", img["url"])
            paso("la imagen publica se puede descargar", 200, s4)
    s, r = api("GET", "/feed/explorar?tamano=10")
    ids = [p["id"] for p in r.get("items", [])] if isinstance(r, dict) else []
    paso("la publicacion aparece en Explorar sin token", True, estado.get("publicacion") in ids)
    s, r = api("GET", "/feed/seguidos", "artista")
    ids = [p["id"] for p in r.get("items", [])] if isinstance(r, dict) else []
    paso("GET /feed/seguidos del propio artista", 200, s, r)
    print(f"        (la propia publicacion {'si' if estado.get('publicacion') in ids else 'NO'} aparece en sus Seguidos)")
    guardar()


def flujo_f05_f07():
    print("F05/F07 me gusta y seguir")
    pub = estado["publicacion"]
    s, r = api("PUT", f"/publicaciones/{pub}/me-gusta", "cliente")
    paso("cliente: PUT me gusta", 204, s, r)
    s, r = api("PUT", f"/publicaciones/{pub}/me-gusta", "cliente")
    paso("me gusta repetido es idempotente", 204, s, r)
    s, r = api("GET", f"/publicaciones/{pub}", "cliente")
    paso("mi_me_gusta verdadero y total 1", ((True, 1),), (r.get("mi_me_gusta"), r.get("me_gusta_total")))
    s, r = api("DELETE", f"/publicaciones/{pub}/me-gusta", "cliente")
    paso("cliente: DELETE me gusta", 204, s, r)
    h = estado["artista"]["handle"]
    s, r = api("POST", f"/artistas/{h}/seguir", "cliente")
    paso("cliente sigue al artista", 204, s, r)
    s, r = api("GET", "/feed/seguidos", "cliente")
    ids = [p["id"] for p in r.get("items", [])] if isinstance(r, dict) else []
    paso("la publicacion aparece en Seguidos del cliente", True, pub in ids)
    s, r = api("GET", f"/perfiles/{h}/social", "cliente")
    paso("GET /perfiles/{handle}/social", 200, s, r)
    print(f"        {json.dumps(r, ensure_ascii=False)[:200]}")


def flujo_f06():
    print("F06 comentarios")
    pub = estado["publicacion"]
    s, r = api("POST", f"/publicaciones/{pub}/comentarios", "cliente", {"texto": "Que lindos colores"})
    if not paso("cliente comenta", 201, s, r):
        return
    c1 = r["id"]
    s, r = api("POST", f"/publicaciones/{pub}/comentarios", "artista", {"texto": "Gracias!", "respuesta_a": c1})
    paso("artista responde", 201, s, r)
    r1 = r.get("id") if isinstance(r, dict) else None
    s, r = api("POST", f"/publicaciones/{pub}/comentarios", "cliente", {"texto": "De nada", "respuesta_a": r1})
    paso("responder a una respuesta", 201, s, r)
    s, r = api("GET", f"/publicaciones/{pub}/comentarios")
    paso("listar comentarios", 200, s, r)
    item = r["items"][0] if isinstance(r, dict) and r.get("items") else {}
    paso("la respuesta a una respuesta cuelga del primer nivel (2 respuestas)", 2, item.get("respuestas_total"))
    s, r = api("POST", f"/publicaciones/{pub}/comentarios", "cliente", {"texto": "escribime al 8888 1234"})
    paso("comentario con telefono da 422", 422, s, r)
    s, r = api("POST", f"/publicaciones/{pub}/comentarios", "cliente", {"texto": "Otro comentario"})
    c2 = r.get("id") if isinstance(r, dict) else None
    s, r = api("DELETE", f"/comentarios/{c2}", "artista")
    paso("el artista dueno de la publicacion borra el comentario de otro", 204, s, r)
    s, r = api("DELETE", f"/comentarios/{r1}", "cliente")
    paso("el cliente NO puede borrar la respuesta del artista: 403", 403, s, r)
    s, r = api("PUT", f"/comentarios/{c1}/me-gusta", "artista")
    paso("me gusta en un comentario", 204, s, r)
    s, r = api("GET", f"/publicaciones/{pub}")
    paso("comentarios_total de la publicacion", 3, r.get("comentarios_total"))


class _SinRedireccion(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def formulario_3ds(url, decision):
    """Lo que hace la persona al tocar Aprobar o Rechazar en la pagina del banco simulado."""
    abridor = urllib.request.build_opener(_SinRedireccion)
    req = urllib.request.Request(
        url,
        data=f"decision={decision}".encode(),
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    try:
        with abridor.open(req, timeout=90) as r:
            return r.status, r.headers.get("Location")
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("Location")


def flujo_f10():
    print("F10 onboarding de cobro")
    s, r = api("POST", "/perfiles/yo/onboarding", "artista")
    if not paso("artista: POST /perfiles/yo/onboarding", 200, s, r):
        return
    url = r.get("url_onboarding")
    if not url and r.get("puede_cobrar"):
        # Ya habilitado: la API no devuelve URL y la app oculta el boton
        paso("con los cobros ya habilitados no hay url_onboarding", True, r.get("estado") == "completado")
        return
    paso("url_onboarding apunta a la pagina de demo de la API", True, bool(url) and "/demo/pasarela/onboarding/" in url)
    s, pagina = pedir("GET", url)
    paso("abrir url_onboarding (lo que hace expo-web-browser)", 200, s, str(pagina)[:200])
    s, r = api("GET", "/perfiles/yo/onboarding", "artista")
    paso("GET /perfiles/yo/onboarding despues de volver", 200, s, r)
    paso("puede_cobrar quedo en verdadero", True, r.get("puede_cobrar") if isinstance(r, dict) else None)


def flujo_f11():
    print("F11 consulta y chat")
    artista_id = estado["artista"]["id"]
    s, r = api("POST", "/consultas", "artista", {"artista_id": artista_id, "texto": "hola"})
    paso("consultarse a uno mismo se rechaza", (404, 409), s, r)
    s, r = api(
        "POST",
        "/consultas",
        "cliente",
        {"artista_id": artista_id, "texto": "Quiero un retrato de mi perrita", "presupuesto": "40000"},
    )
    if not paso("cliente: POST /consultas con el id del artista", 201, s, r):
        return
    estado["consulta"] = r["id"]
    guardar()
    s, r2 = api("POST", "/consultas", "cliente", {"artista_id": artista_id, "texto": "Es una salchicha"})
    paso("repetir la consulta en curso agrega el mensaje a la misma", estado["consulta"], r2.get("id") if isinstance(r2, dict) else None)
    s, r = api("GET", "/consultas/no-leidos", "artista")
    paso("artista: GET /consultas/no-leidos", 200, s, r)
    print(f"        {json.dumps(r, ensure_ascii=False)}")
    s, r = api("GET", "/consultas", "artista")
    paso("artista ve la consulta en su bandeja", True, any(c["id"] == estado["consulta"] for c in r.get("items", [])))
    c = estado["consulta"]
    s, r = api("GET", f"/consultas/{c}/mensajes", "artista")
    paso("artista: historial de mensajes", 200, s, r)
    items = r.get("items", []) if isinstance(r, dict) else []
    cursor = items[0]["cursor"] if items else None
    print(f"        {len(items)} mensajes; orden del historial: {'mas nuevo primero' if len(items) > 1 and items[0]['created_at'] >= items[-1]['created_at'] else 'mas viejo primero'}")
    s, r = api("PUT", f"/consultas/{c}/leido", "artista")
    paso("artista marca leido", 204, s, r)
    s, r = api("POST", f"/consultas/{c}/mensajes", "artista", {"texto": "Pasame un SINPE y lo hacemos"})
    paso("mensaje con SINPE no se bloquea", 201, s, r)
    paso("y lleva aviso_contacto", True, r.get("aviso_contacto") if isinstance(r, dict) else None)
    print(f"        aviso: {r.get('aviso') if isinstance(r, dict) else None}")
    s, r = api("GET", f"/consultas/{c}/mensajes/nuevos" + (f"?cursor={urllib.parse.quote(cursor)}" if cursor else ""), "cliente")
    paso("cliente: mensajes nuevos desde un cursor (consulta periodica)", 200, s, r)
    textos = [m["texto"] for m in r.get("items", [])] if isinstance(r, dict) else []
    paso("trae el mensaje del artista", True, any("SINPE" in t for t in textos))

    # Lo que hace "Solicitar" en un servicio del perfil del artista
    s, r = api("GET", f"/artistas/{estado['artista']['handle']}/servicios")
    servicios = [x for x in r.get("items", []) if x.get("activo")] if isinstance(r, dict) else []
    if servicios:
        s, r = api("POST", "/consultas", "cliente", {"artista_id": artista_id, "servicio_id": servicios[0]["id"], "texto": "Me interesa este servicio"})
        paso("consulta sobre un servicio", 201, s, r)
        sobre = r.get("id") if isinstance(r, dict) else None
        paso("es otra consulta, distinta de la general", True, sobre is not None and sobre != c)
        paso("lleva el servicio_id", servicios[0]["id"], r.get("servicio_id") if isinstance(r, dict) else None)
        s, r = api("POST", f"/consultas/{sobre}/descartar", "artista")
        paso("el artista la descarta", 200, s, r)
        paso("queda descartada", "descartada", r.get("estado") if isinstance(r, dict) else None)
        s, r = api("POST", f"/consultas/{sobre}/mensajes", "cliente", {"texto": "hola?"})
        paso("una consulta descartada no acepta mensajes", (409, 422), s, r)
        s, r = api("POST", f"/consultas/{sobre}/descartar", "cliente")
        paso("descartar dos veces da 409", 409, s, r)


def subir_entregable(pedido):
    datos = imagen_jpeg()
    s, r = api("POST", f"/pedidos/{pedido}/entregables/subida", "artista", {"content_type": "image/jpeg", "tamano_bytes": len(datos)})
    if not paso("artista: pide la URL para el archivo final (bucket privado)", 201, s, r):
        return None
    s2, r2 = pedir("PUT", r["url_subida"], crudo=datos, cabeceras={"Content-Type": "image/jpeg"})
    paso("artista: sube el archivo final a Storage", (200, 201), s2, r2)
    s3, r3 = api("POST", f"/medios/{r['medio_id']}/confirmar", "artista")
    paso("artista confirma el archivo final", 200, s3, r3)
    return r["medio_id"]


def flujo_f12():
    print("F12 encargo completo")
    c = estado["consulta"]
    s, r = api(
        "POST",
        f"/consultas/{c}/cotizacion",
        "artista",
        {
            "tipo": "encargo",
            "descripcion": "Retrato digital de la perrita, fondo liso",
            "monto_total": "45000",
            "anticipo_porcentaje": "30",
            "fecha_entrega_estimada": "2026-11-30T18:00:00-06:00",
        },
    )
    if not paso("artista cotiza", 201, s, r):
        return
    pedido = r["id"]
    estado["pedido"] = pedido
    guardar()
    paso("pedido en cotizado", "cotizado", r.get("estado"))
    s, r = api("POST", f"/pedidos/{pedido}/anticipo", "artista", {"metodo_pago_id": "medio_falso_ok"})
    paso("el artista no puede pagar el anticipo: 403", 403, s, r)

    s, r = api("POST", f"/pedidos/{pedido}/anticipo", "cliente", {"metodo_pago_id": "medio_falso_rechazado"})
    paso("anticipo con tarjeta rechazada responde", 200, s, r)
    print(f"        resultado={r.get('resultado')} mensaje={r.get('mensaje')}")
    paso("resultado rechazado", "rechazado", r.get("resultado"))

    s, r = api("POST", f"/pedidos/{pedido}/anticipo", "cliente", {"metodo_pago_id": "medio_falso_3ds"})
    paso("anticipo con 3DS", 200, s, r)
    paso("resultado requiere_accion con url_autenticacion", (("requiere_accion", True),), (r.get("resultado"), bool(r.get("url_autenticacion"))) if isinstance(r, dict) else None)
    if r.get("resultado") != "requiere_accion":
        return
    cobro = r["cobro"]["id"]
    url = r["url_autenticacion"]
    s, pagina = pedir("GET", url)
    paso("abrir la pagina del banco simulado", 200, s, str(pagina)[:200])
    s, destino = formulario_3ds(url, "aprobar")
    paso("tocar Aprobar redirige a la app", (302, 303), s)
    print(f"        vuelve a: {destino}")
    s, r = api("POST", f"/cobros/{cobro}/verificar", "cliente")
    paso("la app verifica el cobro al volver", 200, s, r)
    print(f"        resultado={r.get('resultado')} pedido={((r.get('pedido') or {}).get('estado'))}")
    paso("pedido en anticipo_pagado", "anticipo_pagado", (r.get("pedido") or {}).get("estado"))

    s, r = api("POST", f"/pedidos/{pedido}/iniciar", "artista")
    paso("artista inicia el trabajo", 200, s, r)
    medio = subir("artista")
    s, r = api("POST", f"/pedidos/{pedido}/vistas-previas", "artista", {"medio_id": medio, "nota": "Primera version"})
    paso("artista entrega la vista previa", 201, s, r)
    s, r = api("POST", f"/pedidos/{pedido}/saldo", "cliente", {"metodo_pago_id": "medio_falso_ok"})
    paso("cliente autoriza el saldo", 200, s, r)
    print(f"        resultado={r.get('resultado')} pedido={((r.get('pedido') or {}).get('estado'))}")
    s, r = api("POST", f"/pedidos/{pedido}/aprobar", "cliente")
    paso("cliente aprueba: se captura el saldo", 200, s, r)
    print(f"        pedido={r.get('estado') if isinstance(r, dict) else r}")
    final = subir_entregable(pedido)
    if final:
        s, r = api("POST", f"/pedidos/{pedido}/entregables/final", "artista", {"medio_id": final})
        paso("artista registra el archivo final", 201, s, r)
        # Devuelve el pedido entero: el archivo esta en `finales`
        entregable = r["finales"][-1]["id"] if isinstance(r, dict) and r.get("finales") else None
        s, r = api("GET", f"/pedidos/{pedido}/entregables/{entregable}/descarga", "cliente")
        paso("cliente obtiene el enlace de descarga firmado", 200, s, r)
        if isinstance(r, dict) and r.get("url"):
            s, _ = pedir("GET", r["url"])
            paso("el archivo final se descarga", 200, s)
    s, r = api("GET", f"/pedidos/{pedido}", "cliente")
    print(f"        estado final={r.get('estado')} disputable_hasta={r.get('disputable_hasta')} cobros={[ (c['tipo'], c['estado']) for c in r.get('cobros', [])]}")


def flujo_f04():
    print("F04 Explorar y busqueda")
    pub = estado["publicacion"]
    # Lo que guarda Editar perfil: una categoria de la lista fija mas el oficio libre
    s, r = api("PATCH", "/perfiles/yo", "artista", {"categorias": ["Dibujantes", "Ilustradora"]})
    paso("artista guarda categoria y oficio", 200, s, r)

    def ids(ruta):
        s, r = api("GET", ruta)
        return s, [p["id"] for p in r.get("items", [])] if isinstance(r, dict) else []

    s, lista = ids("/feed/explorar")
    paso("Explorar sin filtro con el tamano por defecto", 200, s)
    paso("incluye la publicacion", True, pub in lista)
    s, lista = ids("/feed/explorar?categorias=Dibujantes")
    paso("filtrar por la categoria del artista la incluye", True, pub in lista)
    s, lista = ids("/feed/explorar?categorias=" + urllib.parse.quote("Fotógrafos"))
    paso("filtrar por otra categoria no la incluye", False, pub in lista)
    s, lista = ids("/buscar/publicaciones?q=Primera")
    paso("buscar por texto la encuentra", True, pub in lista)
    s, _ = ids("/buscar/publicaciones?q=P")
    paso("buscar con 1 letra da 422 (la app espera 2)", 422, s)


def flujo_f08():
    print("F08 perfil de un artista")
    h = estado["artista"]["handle"]
    s, r = api("GET", f"/perfiles/{h}")
    paso("perfil publico sin sesion", 200, s, r)
    paso("trae el id del artista para abrir una consulta", estado["artista"]["id"], r.get("id") if isinstance(r, dict) else None)
    print(f"        categorias={r.get('categorias')} provincia={r.get('provincia')}")
    s, r = api("GET", "/perfiles/no_existe_este_handle")
    paso("un handle que no existe da 404", 404, s, r)
    s, r = api("GET", f"/artistas/{h}/servicios")
    paso("servicios del artista", 200, s, r)
    if isinstance(r, dict) and not r.get("items"):
        s, r = api(
            "POST",
            "/servicios",
            "artista",
            {"titulo": "Retrato digital", "descripcion": "Una mascota o persona, fondo liso", "precio_base": "35000", "tipo": "encargo"},
        )
        paso("crear un servicio de prueba (F09, para ver la lista)", 201, s, r)
        s, r = api("GET", f"/artistas/{h}/servicios")
    items = r.get("items", []) if isinstance(r, dict) else []
    paso("la lista trae titulo, tipo, precio_base y activo", True, bool(items) and all(k in items[0] for k in ("titulo", "tipo", "precio_base", "activo")))
    s, r = api("GET", f"/artistas/{h}/obras")
    paso("obras del artista", 200, s, r)
    s, r = api("GET", f"/artistas/{h}/publicaciones")
    paso("publicaciones del artista", 200, s, r)

    def social():
        return api("GET", f"/perfiles/{h}/social", "cliente")[1]

    antes = social()
    if antes.get("lo_sigo"):
        api("DELETE", f"/artistas/{h}/seguir", "cliente")
        antes = social()
    s, r = api("POST", f"/artistas/{h}/seguir", "cliente")
    paso("seguir", 204, s, r)
    despues = social()
    paso("lo_sigo pasa a verdadero", True, despues.get("lo_sigo"))
    paso("suma un seguidor", antes["seguidores"] + 1, despues.get("seguidores"))
    s, r = api("GET", f"/perfiles/{h}/seguidores")
    handles = [p["handle"] for p in r.get("items", [])] if isinstance(r, dict) else []
    paso("el cliente aparece entre los seguidores", True, estado["cliente"]["handle"] in handles)
    s, r = api("GET", f"/perfiles/{estado['cliente']['handle']}/siguiendo")
    handles = [p["handle"] for p in r.get("items", [])] if isinstance(r, dict) else []
    paso("el artista aparece en los seguidos del cliente", True, h in handles)
    s, r = api("GET", f"/perfiles/{h}/social")
    paso("sin sesion lo_sigo es null", None, r.get("lo_sigo") if isinstance(r, dict) else "x")
    s, r = api("GET", f"/perfiles/{h}/social", "artista")
    paso("en el propio perfil lo_sigo es falso", False, r.get("lo_sigo") if isinstance(r, dict) else None)


def flujo_f15():
    print("F12b/F15 contraoferta, rechazo, cancelacion y listas")
    artista_id = estado["artista"]["id"]
    datos = {
        "tipo": "encargo",
        "descripcion": "Ilustracion A4 a color",
        "monto_total": "30000",
        "anticipo_porcentaje": "40",
        "fecha_entrega_estimada": "2026-12-05T18:00:00-06:00",
    }

    def nueva_consulta(texto):
        # Sobre el servicio de prueba: la anterior sobre el mismo servicio ya no esta en curso
        servicios = api("GET", f"/artistas/{estado['artista']['handle']}/servicios")[1].get("items", [])
        cuerpo = {"artista_id": artista_id, "texto": texto}
        if servicios:
            cuerpo["servicio_id"] = servicios[0]["id"]
        s, r = api("POST", "/consultas", "cliente", cuerpo)
        paso("cliente abre una consulta", 201, s, r)
        return r["id"]

    c = nueva_consulta("Quiero una ilustracion para regalar")
    s, r = api("POST", f"/consultas/{c}/cotizacion", "artista", datos)
    paso("artista cotiza", 201, s, r)
    pedido = r["id"]
    s, r = api("GET", f"/pedidos?consulta_id={c}", "cliente")
    items = r.get("items", []) if isinstance(r, dict) else []
    paso("GET /pedidos?consulta_id= encuentra el pedido (enlace del chat)", pedido, items[0]["id"] if items else None)
    s, r = api("PUT", f"/pedidos/{pedido}/cotizacion", "cliente", {k: v for k, v in datos.items() if k != "tipo"})
    paso("el cliente no puede corregir la cotizacion: 403", 403, s, r)
    corregida = {k: v for k, v in datos.items() if k != "tipo"} | {"monto_total": "28000"}
    s, r = api("PUT", f"/pedidos/{pedido}/cotizacion", "artista", corregida)
    paso("el artista corrige la cotizacion", 200, s, r)
    paso("el monto cambio", 28000.0, float(r.get("monto_total", 0)) if isinstance(r, dict) else None)
    s, r = api("POST", f"/pedidos/{pedido}/rechazar", "cliente")
    paso("el cliente rechaza la cotizacion", 200, s, r)
    paso("queda rechazado", "rechazado", r.get("estado") if isinstance(r, dict) else None)

    c2 = nueva_consulta("Otra idea, ahora si")
    s, r = api("POST", f"/consultas/{c2}/cotizacion", "artista", datos)
    paso("artista cotiza de nuevo", 201, s, r)
    pedido2 = r["id"]
    s, r = api("POST", f"/pedidos/{pedido2}/anticipo", "cliente", {"metodo_pago_id": "medio_falso_ok"})
    paso("anticipo con la tarjeta aprobada de la demo", 200, s, r)
    paso("resultado completado sin 3DS", "completado", r.get("resultado") if isinstance(r, dict) else None)
    s, r = api("POST", f"/pedidos/{pedido2}/cancelar", "cliente")
    paso("el cliente cancela con el anticipo pagado", 200, s, r)
    if isinstance(r, dict):
        print(f"        estado={r.get('estado')} cobros={[(x['tipo'], x['estado'], x['monto_reembolsado']) for x in r.get('cobros', [])]}")
    s, r = api("GET", "/pedidos", "artista")
    ids = [p["id"] for p in r.get("items", [])] if isinstance(r, dict) else []
    paso("la lista del artista trae los dos pedidos", True, pedido in ids and pedido2 in ids)

    # Disputa sobre el pedido entregado de f12, dentro de la ventana de 7 dias
    entregado = estado.get("pedido")
    if entregado:
        s, r = api("GET", f"/pedidos/{entregado}", "cliente")
        if isinstance(r, dict) and r.get("estado") == "saldo_pagado":
            s, r = api("POST", f"/pedidos/{entregado}/disputa", "cliente", {"motivo": "El archivo final no coincide con la vista previa"})
            paso("el cliente abre la disputa", 201, s, r)
            paso("queda en_disputa", "en_disputa", r.get("estado") if isinstance(r, dict) else None)
            paso("trae la disputa con su motivo", True, bool(isinstance(r, dict) and r.get("disputa") and r["disputa"].get("motivo")))


def flujo_f09():
    print("F09 servicios del artista")
    s, r = api("GET", "/servicios/mios", "artista")
    paso("GET /servicios/mios", 200, s, r)
    s, r = api("GET", "/catalogo/limites", "artista")
    paso("GET /catalogo/limites", 200, s, r)
    print(f"        {json.dumps(r, ensure_ascii=False)}")
    s, r = api("GET", "/servicios/mios", "cliente")
    paso("un cliente (no artista) no tiene servicios propios: 403", 403, s, r)
    s, r = api("POST", "/servicios", "artista", {"titulo": "Mural pequeño", "precio_base": "1000", "tipo": "encargo"})
    paso("precio base por debajo del minimo da 422", 422, s, r)
    s, r = api("POST", "/servicios", "artista", {"titulo": "Llamame al 8888 1234", "precio_base": "5000", "tipo": "encargo"})
    paso("titulo con telefono da 422", 422, s, r)
    s, r = api("POST", "/servicios", "artista", {"titulo": "Caricatura express", "descripcion": "En 48 horas", "precio_base": "8000", "tipo": "encargo"})
    if not paso("crear servicio", 201, s, r):
        return
    sid = r["id"]
    s, r = api("PATCH", f"/servicios/{sid}", "artista", {"activo": False})
    paso("pausarlo", (200,), s, r)
    paso("queda inactivo", False, r.get("activo") if isinstance(r, dict) else None)
    s, r = api("GET", f"/artistas/{estado['artista']['handle']}/servicios")
    publicos = [x["id"] for x in r.get("items", [])] if isinstance(r, dict) else []
    print(f"        el perfil publico {'SI' if sid in publicos else 'no'} lista el servicio pausado (la app filtra por activo)")
    s, r = api("PATCH", f"/servicios/{sid}", "artista", {"activo": True})
    paso("activarlo de nuevo", True, r.get("activo") if isinstance(r, dict) else None)
    s, r = api("DELETE", f"/servicios/{sid}", "artista")
    paso("borrarlo", 204, s, r)
    s, r = api("GET", "/servicios/mios", "artista")
    paso("ya no esta en la lista", False, sid in [x["id"] for x in r.get("items", [])] if isinstance(r, dict) else True)


def flujo_metricas():
    print("Metricas: vistas y panel (lote 10)")
    pub = estado["publicacion"]
    s, antes = api("GET", "/metricas/panel", "artista")
    paso("panel del artista", 200, s, antes)
    s, r = api("POST", "/metricas/vistas", "cliente", {"publicaciones": [pub]})
    paso("el cliente registra la vista de una publicacion", 204, s, r)
    s, r = api("POST", "/metricas/vistas", "cliente", {"publicaciones": [pub] * 51})
    paso("mas de 50 ids en una tanda da 422", 422, s, r)
    s, r = api("POST", "/metricas/vistas", "cliente", {"publicaciones": []})
    paso("una tanda vacia da 422 (la app no la manda)", 422, s, r)
    s, despues = api("GET", "/metricas/panel", "artista")
    paso("panel despues de la vista", 200, s, despues)
    if isinstance(antes, dict) and isinstance(despues, dict):
        print(f"        vistas {antes.get('vistas')} -> {despues.get('vistas')}, personas {antes.get('personas')} -> {despues.get('personas')}")
        print(f"        plan={despues.get('plan')} limitado={despues.get('limitado_por_plan')} conversion={despues.get('conversion')!r} dias={len(despues.get('por_dia', []))}")
        print(f"        campos de Estudio: por_hora={despues.get('consultas_por_hora') is not None} provincias={despues.get('provincias') is not None}")
        paso("conversion es texto o null", True, despues.get("conversion") is None or isinstance(despues.get("conversion"), str))
    s, r = api("GET", "/metricas/panel?desde=2026-11-04&hasta=2026-11-10", "artista")
    paso("panel con desde y hasta (lo que manda la app)", 200, s, r)
    paso("trae un dia por fecha del periodo", 7, len(r.get("por_dia", [])) if isinstance(r, dict) else None)
    s, r = api("GET", "/metricas/panel", "cliente")
    paso("un cliente no tiene panel: 403", 403, s, r)


def flujo_similares():
    print("Obras y similares (lote 11b)")
    if "obra" not in estado:
        medio = subir("artista")
        if not medio:
            return
        s, r = api(
            "POST",
            "/obras",
            "artista",
            {"titulo": "Atardecer en Heredia", "descripcion": "Acuarela", "categorias": ["Pintores"], "estado": "disponible", "precio": "25000", "medios": [medio]},
        )
        if not paso("crear una obra disponible con su imagen", 201, s, r):
            return
        estado["obra"] = r["id"]
        guardar()
    obra = estado["obra"]
    s, r = api("GET", f"/obras/{obra}/similares?limite=6")
    paso("GET /obras/{id}/similares", 200, s, r)
    paso("responde una lista simple (no paginada)", True, isinstance(r, list))
    print(f"        {len(r) if isinstance(r, list) else '?'} similares por ahora (dependen de que el worker calcule los embeddings)")
    s, r = api("GET", f"/obras/{obra}/similares?limite=21")
    paso("limite mayor que 20 da 422", 422, s, r)
    s, r = api("GET", "/obras/00000000-0000-0000-0000-000000000000/similares")
    paso("una obra que no existe da 404", 404, s, r)


def flujo_reportes():
    print("Reportes y miniaturas (lote 11)")
    pub = estado["publicacion"]
    s, r = api("POST", "/reportes", "cliente", {"objetivo_tipo": "publicacion", "objetivo_id": pub, "motivo": "generado_por_ia"})
    paso("reportar una publicacion", (200, 201), s, r)
    s, r = api("POST", "/reportes", "cliente", {"objetivo_tipo": "publicacion", "objetivo_id": pub, "motivo": "generado_por_ia"})
    print(f"        repetir el mismo reporte responde {s}")
    paso("repetirlo no da error de servidor", True, s < 500)
    s, r = api("POST", "/reportes", "cliente", {"objetivo_tipo": "perfil", "objetivo_id": estado["artista"]["id"], "motivo": "otro", "detalle": "Prueba automatizada"})
    paso("reportar un perfil con detalle", (200, 201), s, r)
    if "obra" in estado:
        s, r = api("POST", "/reportes", "cliente", {"objetivo_tipo": "obra", "objetivo_id": estado["obra"], "motivo": "plagio"})
        paso("reportar una obra", (200, 201), s, r)
    s, r = api("GET", f"/publicaciones/{pub}/comentarios")
    comentarios = r.get("items", []) if isinstance(r, dict) else []
    if comentarios:
        s, r = api("POST", "/reportes", "artista", {"objetivo_tipo": "comentario", "objetivo_id": comentarios[0]["id"], "motivo": "spam"})
        paso("reportar un comentario", (200, 201), s, r)
    s, r = api("POST", "/reportes", "cliente", {"objetivo_tipo": "publicacion", "objetivo_id": pub, "motivo": "no_existe"})
    paso("un motivo invalido da 422", 422, s, r)
    s, r = api("POST", "/reportes", "cliente", {"objetivo_tipo": "publicacion", "objetivo_id": "00000000-0000-0000-0000-000000000000", "motivo": "spam"})
    paso("reportar algo que no existe da 404", 404, s, r)
    s, r = api("POST", "/reportes", None, {"objetivo_tipo": "publicacion", "objetivo_id": pub, "motivo": "spam"})
    paso("sin sesion no se reporta (401 o 403)", (401, 403), s, r)
    # Miniaturas: una imagen nueva la recibe sola en segundo plano
    medio = subir("artista")
    if medio:
        import time
        for _ in range(10):
            s, r = api("GET", f"/medios/{medio}", "artista")
            if isinstance(r, dict) and r.get("miniatura_url"):
                break
            time.sleep(3)
        print(f"        miniatura_url {'llego' if isinstance(r, dict) and r.get('miniatura_url') else 'todavia nula'} (estado={r.get('estado') if isinstance(r, dict) else '?'})")
        api("DELETE", f"/medios/{medio}", "artista")


def flujo_f14():
    print("F14 obra disponible: La quiero y despacho")
    obra = estado.get("obra")
    s, r = api("GET", f"/obras/{obra}")
    paso("GET /obras/{id} (lo que pide el visor)", 200, s, r)
    if not isinstance(r, dict) or r.get("estado") != "disponible":
        print(f"        la obra de prueba ya no esta disponible (estado={r.get('estado') if isinstance(r, dict) else '?'}): se crea otra")
        medio = subir("artista")
        s, r = api("POST", "/obras", "artista", {"titulo": "Colibri en tinta", "categorias": ["Dibujantes"], "estado": "disponible", "precio": "18000", "medios": [medio]})
        paso("crear otra obra disponible", 201, s, r)
        obra = r["id"]
        estado["obra"] = obra
        guardar()
    s, r = api("POST", f"/obras/{obra}/la-quiero", "artista", {"metodo_pago_id": "medio_falso_ok"})
    paso("el artista no compra su propia obra (403 o 409)", (403, 409), s, r)
    s, r = api("POST", f"/obras/{obra}/la-quiero", "cliente", {"metodo_pago_id": "medio_falso_ok"})
    paso("el cliente toca La quiero", (200, 201), s, r)
    pedido = (r.get("pedido") or {}).get("id") if isinstance(r, dict) else None
    print(f"        resultado={r.get('resultado') if isinstance(r, dict) else r} pedido={(r.get('pedido') or {}).get('estado') if isinstance(r, dict) else '?'}")
    if not pedido:
        return
    estado["pedido_obra"] = pedido
    guardar()
    s, r = api("GET", f"/pedidos/{pedido}", "cliente")
    paso("pedido en_proceso", "en_proceso", r.get("estado") if isinstance(r, dict) else None)
    total = next((c for c in r.get("cobros", []) if c["tipo"] == "total"), None) if isinstance(r, dict) else None
    paso("cobro total autorizado", "autorizado", total["estado"] if total else None)
    s, r = api("POST", f"/obras/{obra}/la-quiero", "cliente", {"metodo_pago_id": "medio_falso_ok"})
    paso("una obra reservada no se vuelve a comprar (409)", 409, s, r)
    s, r = api("POST", f"/pedidos/{pedido}/despacho", "cliente", {"guia_envio": "CR123"})
    paso("el cliente no despacha (403)", 403, s, r)
    s, r = api("POST", f"/pedidos/{pedido}/despacho", "artista", {"guia_envio": ""})
    paso("despacho sin guia da 422", 422, s, r)
    s, r = api("POST", f"/pedidos/{pedido}/despacho", "artista", {"guia_envio": "CR123456789"})
    paso("el artista despacha con la guia", 200, s, r)
    if isinstance(r, dict):
        total = next((c for c in r.get("cobros", []) if c["tipo"] == "total"), None)
        paso("pedido saldo_pagado", "saldo_pagado", r.get("estado"))
        paso("guarda la guia", "CR123456789", r.get("guia_envio"))
        paso("el total queda cobrado", "capturado", total["estado"] if total else None)
    s, r = api("GET", f"/obras/{obra}")
    paso("la obra queda vendida", "vendida", r.get("estado") if isinstance(r, dict) else None)

    # 3DS en La quiero, sobre otra obra: diagnostico de E9
    medio = subir("artista")
    s, r = api("POST", "/obras", "artista", {"titulo": "Prueba 3DS", "categorias": ["Dibujantes"], "estado": "disponible", "precio": "5000", "medios": [medio]})
    if paso("crear una obra para probar el 3DS", 201, s, r):
        s, r = api("POST", f"/obras/{r['id']}/la-quiero", "cliente", {"metodo_pago_id": "medio_falso_3ds"})
        print(f"        La quiero con 3DS responde {s} {r.get('resultado') if isinstance(r, dict) else r}")


def flujo_f13():
    print("F13 evento: fecha, lugar, anticipo y saldo")
    # Cliente propio: el principal suele llegar al limite de 5 consultas por dia
    rol = "cliente_evento"
    crear_cuenta(rol)
    ingresar(rol)
    s, r = api("GET", "/perfiles/yo", rol)
    if s == 404:
        s, r = api("POST", "/perfiles", rol, {"handle": estado[rol]["handle"][:30], "nombre": "Cliente de Evento"})
        paso("perfil del cliente de evento", 201, s, r)
    s, r = api("POST", "/consultas", rol, {"artista_id": estado["artista"]["id"], "texto": "Quiero una caricaturista para un cumpleanos"})
    if not paso("consulta para el evento", (200, 201), s, r):
        return
    consulta = r["id"]
    base = {"tipo": "evento", "descripcion": "Caricaturas en vivo, 3 horas", "monto_total": "60000", "anticipo_porcentaje": "40"}
    s, r = api("POST", f"/consultas/{consulta}/cotizacion", "artista", base)
    paso("un evento sin fecha se rechaza", (409, 422), s, r)
    s, r = api("POST", f"/consultas/{consulta}/cotizacion", "artista", base | {"fecha_evento": "2025-01-10T18:00:00-06:00"})
    paso("un evento con fecha pasada se rechaza", (409, 422), s, r)
    s, r = api("POST", f"/consultas/{consulta}/cotizacion", "artista", base | {"tipo": "encargo", "fecha_evento": "2026-12-20T18:00:00-06:00"})
    paso("un encargo con fecha de evento se rechaza", (409, 422), s, r)
    s, r = api("POST", f"/consultas/{consulta}/cotizacion", "artista", base | {"fecha_evento": "2026-12-20T18:00:00-06:00", "lugar_evento": "Salon comunal de San Pedro"})
    if not paso("cotizar el evento con fecha y lugar (lo que manda la app)", 201, s, r):
        return
    pedido = r["id"]
    paso("tipo evento", "evento", r.get("tipo"))
    paso("guarda el lugar", "Salon comunal de San Pedro", r.get("lugar_evento"))
    s, r = api("POST", f"/pedidos/{pedido}/anticipo", rol, {"metodo_pago_id": "medio_falso_ok"})
    paso("anticipo: reserva la fecha", "anticipo_pagado", (r.get("pedido") or {}).get("estado") if isinstance(r, dict) else None)
    s, r = api("POST", f"/pedidos/{pedido}/saldo", rol, {"metodo_pago_id": "medio_falso_ok"})
    paso("saldo antes del evento", "saldo_pagado", (r.get("pedido") or {}).get("estado") if isinstance(r, dict) else None)
    if isinstance(r, dict) and r.get("pedido"):
        print(f"        disputable_hasta={r['pedido'].get('disputable_hasta')} (7 dias despues de la fecha del evento)")


FLUJOS = {"f01": flujo_f01_f02, "f03": flujo_f03, "f04": flujo_f04, "f05": flujo_f05_f07, "f06": flujo_f06, "f08": flujo_f08, "f09": flujo_f09, "f10": flujo_f10, "f11": flujo_f11, "f12": flujo_f12, "f13": flujo_f13, "f14": flujo_f14, "f15": flujo_f15, "metricas": flujo_metricas, "similares": flujo_similares, "reportes": flujo_reportes}

if __name__ == "__main__":
    pedidos = sys.argv[3:] or list(FLUJOS)
    # Los tokens vencen: siempre se vuelve a ingresar
    for rol in ("artista", "cliente"):
        if rol in estado:
            ingresar(rol)
    for nombre in pedidos:
        FLUJOS[nombre]()
    print(f"\nFallas: {len(fallas)}")
    for f in fallas:
        print(f"  - {f}")
