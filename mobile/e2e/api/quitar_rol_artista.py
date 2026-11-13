"""Le quita el rol de artista a una cuenta que lo activo sin querer.

La API solo tiene POST /perfiles/yo/artista, para activarlo; no hay forma de
volver atras desde la app. Esto deja el perfil como lo deja el registro de un
cliente: rol "publico". El plan ya queda en "taller", que es el valor por
defecto, asi que no se toca.

Va directo a Postgres con DATABASE_URL del backend: la API REST de Supabase no
deja leer profiles ni con la clave de servicio. No hace falta instalar nada en
el backend; uv arma un entorno temporal con psycopg. Uso, desde mobile/:

    uv run --no-project --with "psycopg[binary]==3.2.3" python -I \\
        e2e/api/quitar_rol_artista.py ../backend/.env.demo andrea_vargas --simular

Sin --simular aplica el cambio. Si la cuenta ya tiene obras, servicios o
publicaciones como artista no cambia nada: quitarle el rol dejaria ese
contenido colgando. Todo va en una transaccion. No imprime claves.
"""

import sys
from pathlib import Path

import psycopg


def leer_env(ruta):
    datos = {}
    for linea in Path(ruta).read_text().splitlines():
        if "=" in linea and not linea.lstrip().startswith("#"):
            clave, valor = linea.split("=", 1)
            datos[clave.strip()] = valor.strip()
    return datos


argumentos = [a for a in sys.argv[1:] if not a.startswith("--")]
if len(argumentos) != 2:
    sys.exit(__doc__)
SIMULAR = "--simular" in sys.argv
URL = leer_env(argumentos[0])["DATABASE_URL"].replace("postgresql+psycopg://", "postgresql://", 1)
HANDLE = argumentos[1]

with psycopg.connect(URL, connect_timeout=20) as conexion, conexion.cursor() as cursor:
    cursor.execute("SELECT id, rol::text, plan::text FROM profiles WHERE handle = %s FOR UPDATE", (HANDLE,))
    fila = cursor.fetchone()
    if fila is None:
        sys.exit(f"No hay ningun perfil con el handle {HANDLE}.")
    perfil_id, rol, plan = fila
    print(f"{HANDLE}: rol {rol}, plan {plan}")
    if rol != "artista":
        sys.exit("No es artista: no hay nada que cambiar.")

    con_contenido = []
    for tabla in ("obras", "servicios", "publicaciones"):
        cursor.execute(f"SELECT EXISTS (SELECT 1 FROM {tabla} WHERE artista_id = %s)", (perfil_id,))
        if cursor.fetchone()[0]:
            con_contenido.append(tabla)
    if con_contenido:
        sys.exit(f"Tiene contenido de artista ({', '.join(con_contenido)}): no se cambia nada.")

    cursor.execute(
        "UPDATE profiles SET rol = 'publico' WHERE id = %s AND rol = 'artista' RETURNING rol::text",
        (perfil_id,),
    )
    nuevo = cursor.fetchone()[0]
    if SIMULAR:
        conexion.rollback()
        print(f"Simulacion: quedaria con rol {nuevo}. Correr sin --simular para aplicarlo.")
    else:
        conexion.commit()
        print(f"Listo: {HANDLE} quedo con rol {nuevo}.")
