# Backend de ArtísTica

## Comandos

Todos se corren desde `backend/`, con el entorno virtual activo (`.venv\Scripts\Activate.ps1` en PowerShell).

| Tarea | Comando |
|---|---|
| Instalacion | `pip install -e ".[dev]"` |
| Linter | `ruff check .` |
| Formato | `ruff format .` (verificar con `ruff format --check .`) |
| Migracion | `alembic upgrade head` |
| Pruebas | `pytest` |
| Preparar los buckets | `python -m src.storage.supabase` |

`python -m src.storage.supabase` crea en Supabase Storage dos buckets, o los
actualiza si existen, con el limite de tamano y los tipos de imagen
permitidos: `BUCKET_MEDIOS`, publico para lectura, y `BUCKET_ENTREGABLES`,
privado, para los archivos finales que solo salen con URL firmada. Imprime una
linea por bucket. Es idempotente y necesita `SUPABASE_SERVICE_KEY`. Se corre a
mano, una vez por proyecto de Supabase.

## Base de pruebas local

Las pruebas corren contra una base migrada. En local se usa el contenedor
`artistica-db-pruebas` (pgvector) en el puerto 5433, usuario y clave
`postgres`, base `artistica`. Si no esta corriendo: `docker start artistica-db-pruebas`.

```text
DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5433/artistica
ALEMBIC_DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5433/artistica
```

Despues `alembic upgrade head` y `pytest`.

## Variables de entorno

La configuracion se valida al importar cualquier modulo, asi que sin estas tres no
corre ni `pytest`. Ponelas en un `backend/.env` (ignorado por git) o exportalas:

| Variable | Para que |
|---|---|
| `DATABASE_URL` | Conexion de la API. Puerto 6543, el pooler |
| `ALEMBIC_DATABASE_URL` | Conexion de las migraciones. Puerto 5432, directa |
| `SUPABASE_URL` | Base para el JWKS que verifica los tokens |

Opcional: `SUPABASE_SERVICE_KEY`, `SENTRY_DSN`, `ENVIRONMENT`.

Almacenamiento de medios, todas opcionales:

| Variable | Defecto | Para que |
|---|---|---|
| `ALMACENAMIENTO` | `falso` | `falso` (en memoria) o `supabase`. `supabase` exige `SUPABASE_SERVICE_KEY`; `falso` no arranca con `ENVIRONMENT=production` |
| `ALMACENAMIENTO_TIMEOUT_SEGUNDOS` | `15` | Espera por solicitud a Storage |
| `BUCKET_MEDIOS` | `medios` | Bucket publico de la galeria |
| `BUCKET_ENTREGABLES` | `entregables` | Bucket privado de los archivos finales. Distinto de `BUCKET_MEDIOS` |
| `DESCARGA_FIRMADA_SEGUNDOS` | `600` | Vigencia de la URL firmada de un archivo final. Entre 60 y 3600 |
| `MEDIO_TAMANO_MAXIMO_BYTES` | `5242880` | Tamano maximo de una imagen (5 MB) |
| `MEDIOS_PENDIENTES_MAXIMOS` | `20` | Subidas sin confirmar por artista |

Arranque y planes, opcionales:

| Variable | Defecto | Para que |
|---|---|---|
| `WORKERS` | `1` | Procesos de uvicorn. Mayor que 1 solo sin adaptadores falsos |
| `ESTUDIO_AUTOSERVICIO` | `true` | Permite pasarse a Estudio sin cobro. Apagado en produccion |
| `DB_PUERTO_LOCAL` | `5432` | Solo compose: puerto del host donde se publica la base |

Pagos, opcionales:

| Variable | Defecto | Para que |
|---|---|---|
| `URL_RETORNO_PAGO` | `artistica://pago` | A donde vuelve la app despues del 3DS. Si ONVO no acepta el esquema propio, una pagina https |

Consultas, opcionales:

| Variable | Defecto | Para que |
|---|---|---|
| `DIAS_CUENTA_RECIENTE` | `7` | Una cuenta con menos de estos dias es reciente. Minimo 1 |
| `CONSULTAS_POR_DIA_CUENTA_RECIENTE` | `5` | Consultas que una cuenta reciente abre cada 24 horas; la siguiente da 429. Minimo 1 |

Ver `backend/.env.example`. La `SUPABASE_SERVICE_KEY` jamas llega al cliente movil.

## Reglas de produccion

La configuracion no carga si encuentra alguna de estas combinaciones.
Produccion es `ENVIRONMENT` igual a `production` o `prod`, sin distinguir mayusculas.

| Condicion | Deuda |
|---|---|
| Produccion y `PASARELA=falsa` | DT14 |
| Produccion y `ALMACENAMIENTO=falso` | La regla de la fabrica de almacenamiento, al cargar |
| Produccion y `ESTUDIO_AUTOSERVICIO` verdadero | DT16 |
| `WORKERS` mayor que 1 con `PASARELA=falsa` o `ALMACENAMIENTO=falso` | DT15 |

La demo corre con `ENVIRONMENT=demo`, nunca con `production`. Bajar de Estudio a
Taller se permite siempre.

## Reglas

1. El codigo vive en `backend/src`. Se importa como `src.<modulo>`.
2. `mobile/` no se toca por ningun motivo. Es de otra persona.
3. No se usan guiones largos ni guiones medios en comentarios ni documentacion.
4. Un `noqa` siempre lleva el codigo de la regla y el motivo en la misma linea. No se agregan `ignore` ni `per-file-ignores` globales sin acordarlo antes.
