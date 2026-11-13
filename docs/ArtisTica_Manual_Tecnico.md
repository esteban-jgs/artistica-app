# ArtísTica

Manual técnico

EIF409, Plataforma para contratar arte hecho por personas
Universidad Nacional de Costa Rica

Brian José Zeledón Esquivel
Esteban Granados Sibaja

Entrega final, 13 de noviembre de 2026

---

Este manual explica cómo está construido ArtísTica, cómo se instala y se ejecuta, cómo se configura, cómo se prueba y cómo se despliega. Está dirigido a una persona con conocimientos de desarrollo que necesita poner el sistema en marcha o modificarlo. El modelo de datos se describe en la sección 6 del documento del proyecto.

## 1. Arquitectura

ArtísTica tiene tres programas y tres servicios externos.

| Componente | Tecnología | Función |
|---|---|---|
| Aplicación móvil | React Native con Expo y TypeScript | La usan los clientes y los artistas |
| Panel de moderación | React con Vite y TypeScript, en el navegador | Lo usan las cuentas con rol de moderación |
| API | Python 3.12, FastAPI y SQLAlchemy asíncrono | Toda la lógica del negocio y la autorización |
| Base de datos, autenticación y almacenamiento | Supabase: PostgreSQL 15, Supabase Auth y Supabase Storage | Datos, cuentas e imágenes |
| Pasarela de pagos | Interfaz común con dos implementaciones: ONVO Pay y una pasarela simulada | Cobros, autorizaciones y devoluciones |
| Análisis de imágenes | Interfaz común con dos implementaciones: Gemini y un analizador simulado | Moderación, estilo, obras similares y duplicados |

La aplicación y el panel solo usan Supabase para iniciar sesión. Todo lo demás lo piden a la API con el token de la sesión, que la API verifica contra las claves públicas de Supabase. La base tiene activa la seguridad a nivel de filas sin ninguna política, así que nadie puede leer tablas directamente: la API entra con la credencial de servicio, que nunca sale del servidor.

Las imágenes no pasan por la API. La API entrega una dirección de subida firmada, el teléfono sube el archivo directo a Storage y después la API confirma la subida, verifica el tamaño y el tipo, y encola la miniatura y el análisis.

---

## 2. Estructura del repositorio

| Carpeta | Contenido | Responsable |
|---|---|---|
| `backend/` | API, procesos en segundo plano, migraciones y pruebas | Esteban Granados Sibaja |
| `mobile/` | Aplicación móvil | Brian Zeledón Esquivel |
| `admin/` | Panel de moderación | Brian Zeledón Esquivel |
| `docs/` | Documento del proyecto, manuales y herramientas para generar el Word | Los dos |
| `orquestacion/` | Bitácora de decisiones, deuda técnica y etapas del backend | Esteban Granados Sibaja |

Dentro de `backend/src/` el código se separa por capas, y cada capa solo depende de las de abajo:

| Capa | Contenido |
|---|---|
| `api/v1/` | Rutas HTTP, validación de entrada y armado de respuestas |
| `services/` | Casos de uso: abren y cierran transacciones, bloquean filas y llaman a servicios externos |
| `domain/` | Reglas puras del negocio, sin base de datos ni HTTP: máquina de estados de pedidos, políticas de dinero, validaciones |
| `models/` | Tablas de SQLAlchemy |
| `schemas/` | Formatos de entrada y salida de la API |
| `payments/`, `storage/`, `ia/` | Interfaces con los servicios externos y sus implementaciones reales y simuladas |
| `workers/`, `tareas/` | Cola de trabajos y tarea periódica de vencimientos |

---

## 3. Instalación local del backend

**Requisitos:** Python 3.12, Docker y Git.

1. Crear el entorno e instalar las dependencias, con las de desarrollo:

   ```
   cd backend
   python -m venv .venv
   .venv/Scripts/python -m pip install -e .[dev]      # en Linux o macOS: .venv/bin/python
   ```

2. Levantar una base PostgreSQL de pruebas con pgvector, en el puerto 5433:

   ```
   docker run -d --name artistica-db-pruebas -p 5433:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=artistica ankane/pgvector:v0.5.1
   ```

   El repositorio incluye además un `docker-compose.yml` con la base, la API y el worker.

3. Definir las variables mínimas en la terminal:

   ```
   export DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5433/artistica
   export ALEMBIC_DATABASE_URL=$DATABASE_URL
   export SUPABASE_URL=https://proyecto.supabase.co
   ```

   Con esos valores, la pasarela, el almacenamiento y la IA corren simulados y no hace falta ninguna cuenta externa.

4. Aplicar las migraciones y levantar la API:

   ```
   python -m alembic upgrade head
   python -m uvicorn src.main:app --reload
   ```

   La documentación interactiva queda en `http://localhost:8000/docs`.

**Advertencia sobre las credenciales reales.** La configuración lee sola el archivo `backend/.env`. Las credenciales de un proyecto real de Supabase deben guardarse en otro nombre, por ejemplo `backend/.env.demo`, y cargarse a mano solo cuando se necesiten. Si estuvieran en `backend/.env`, las pruebas podrían correr contra la base real.

---

## 4. Configuración

Todas las variables tienen un valor por defecto seguro, salvo las tres de conexión. Las principales:

| Variable | Para qué |
|---|---|
| `DATABASE_URL` | Conexión de la API. En Supabase, el pooler en modo transacción (puerto 6543), con el esquema `postgresql+psycopg://` |
| `ALEMBIC_DATABASE_URL` | Conexión de las migraciones. En Supabase, el pooler en modo sesión (puerto 5432) |
| `SUPABASE_URL` y `SUPABASE_SERVICE_KEY` | Proyecto de Supabase y su clave de servicio, que solo usa el servidor para Storage |
| `ENVIRONMENT` | `dev`, `demo` o `production`. En producción se niegan la pasarela y el almacenamiento simulados |
| `PASARELA` | `falsa` u `onvo` |
| `ALMACENAMIENTO` | `falso` o `supabase` |
| `IA_PROVEEDOR` y `GEMINI_API_KEY` | `falsa` o `gemini`, y su clave |
| `URL_PUBLICA_API` | Dirección pública de la API. Con la pasarela simulada, arma las páginas de registro del artista y de verificación del banco |
| `URL_RETORNO_PAGO` | Adonde vuelve el navegador después de la verificación del banco (`artistica://pago`) |
| `JOBS_EN_PROCESO` | Corre la cola de trabajos dentro del proceso de la API, cuando no hay un worker aparte |
| `MIGRAR_AL_ARRANCAR` | Aplica las migraciones al iniciar el contenedor; si fallan, el contenedor no arranca |
| `WORKERS` | Procesos de la API. Con la pasarela simulada o la cola dentro de la API tiene que ser 1 |

Las políticas del negocio (anticipo, plazo de disputa, cancelación de eventos, monto mínimo, tarifas y límites de cada plan) también son variables, con los valores acordados por defecto. La lista completa, con sus comentarios, está en `backend/.env.example` y en `backend/src/core/config.py`.

---

## 5. API

La API está versionada bajo `/api/v1`, y su contrato completo se publica en `/api/v1/openapi.json` y en la pantalla interactiva `/docs`. Se organiza por áreas: perfiles, medios, catálogo de obras y servicios, publicaciones y feeds, seguidores y me gusta, comentarios, búsqueda, consultas y chat, pedidos y cobros, reseñas, métricas, reportes, moderación y analítica.

| Tema | Regla |
|---|---|
| Autenticación | Token de Supabase en `Authorization: Bearer`, verificado con las claves públicas del proyecto (firma, vencimiento, audiencia y emisor) |
| Roles | Público, artista y moderación. Cada ruta declara cuál exige |
| Listados | Paginados por cursor. La respuesta trae `items` y `siguiente_cursor` |
| Errores | `{"detail": "..."}`, con 404 si no existe, 403 si no corresponde al rol, 409 si contradice una regla del negocio, 422 si los datos no son válidos y 502 si falla la pasarela o el almacenamiento. Algunos errores suman un `codigo` fijo, como `enlace_no_permitido` |
| Pagos | Responden 200 aunque la tarjeta se rechace, con `resultado` igual a `completado`, `requiere_accion`, `pendiente` o `rechazado` |

---

## 6. Procesos en segundo plano

La cola de trabajos vive en la tabla de trabajos de PostgreSQL. Cada proceso toma un trabajo con un bloqueo que salta las filas tomadas por otro, lo ejecuta sin mantener abierta la transacción y lo cierra en otra. Si falla, se reintenta con espera creciente, y después del último intento queda marcado como muerto. Los trabajos actuales son la miniatura de cada imagen, la moderación de cada imagen pública y el análisis de estilo de cada obra.

Una tarea periódica corre cada minuto dentro de la API. Completa los pedidos cuyo plazo de disputa venció, marca las autorizaciones vencidas, cancela según las reglas, libera las obras de compras abandonadas y concilia con la pasarela los pagos que esperan la verificación del banco.

---

## 7. Pruebas y calidad

| Herramienta | Comando, desde `backend/` |
|---|---|
| Pruebas | `python -m pytest -q`, contra la base de pruebas. Más de 850 pruebas, con las reglas de dinero, la seguridad y cada ruta |
| Estilo y errores comunes | `python -m ruff check .` y `python -m ruff format --check .` |
| Migraciones | `python -m alembic upgrade head`, `downgrade -1`, `upgrade head` y `check` |
| Reglas del repositorio | `bash .github/scripts/reglas-del-repositorio.sh`, desde la raíz |

La integración continua de GitHub corre todo eso en cada pull request. Además, `mobile/e2e/api/prueba_api.py` recorre todos los flujos de la aplicación contra la API publicada, con las mismas llamadas que hace la app.

---

## 8. Despliegue

La demostración corre en servicios gratuitos.

| Servicio | Qué corre | Configuración |
|---|---|---|
| Render (web service gratuito, región Virginia) | La API en Docker, con la cola de trabajos dentro | `render.yaml` en la raíz. Despliega solo cada cambio en la rama `develop` |
| Supabase (proyecto gratuito, región us-east-1) | Base de datos, autenticación y almacenamiento | Claves de firma asimétricas (ES256), depósitos `medios` (público) y `entregables` (privado) |
| cron-job.org | Una llamada a `/health` cada 10 minutos | Evita que Render apague el servicio por inactividad |

Para preparar un proyecto nuevo de Supabase: crearlo, aplicar las migraciones con `ALEMBIC_DATABASE_URL` apuntando al pooler de sesión, crear los depósitos con `python -m src.storage.supabase` y cargar en Render los valores secretos que `render.yaml` marca para completar a mano.

Límites conocidos de los planes gratuitos: Render tarda cerca de un minuto en despertar si se apagó, Supabase pausa el proyecto tras siete días sin actividad, y el nivel gratuito de Gemini a veces rechaza solicitudes en horas pico, que la cola reintenta sola.

---

## 9. Aplicación móvil y panel de moderación

| Programa | Instalación | Configuración |
|---|---|---|
| Aplicación móvil | `cd mobile`, `npm install` y `npm run start` | `mobile/.env`, con la dirección de la API y la clave pública de Supabase |
| Panel de moderación | `cd admin`, `npm install` y `npm run dev` | `admin/.env.local`, con los mismos valores públicos |

Ninguno de los dos lleva la clave de servicio de Supabase. El detalle de cada uno está en `mobile/README.md` y `admin/README.md`.

La aplicación se compila con EAS, el servicio de compilación de Expo, desde `mobile/` con `eas build --platform android --profile <perfil>`. Los perfiles están en `mobile/eas.json`:

| Perfil | Qué genera | Para qué |
|---|---|---|
| `development` | Un cliente de desarrollo que carga el código desde Metro (`npx expo start`) en la computadora | Programar: los cambios de código se ven al guardar. Solo se vuelve a compilar si cambian dependencias nativas o `app.json` |
| `preview` | Un APK con el código incluido, que funciona sin la computadora; toma las variables del entorno `preview` de EAS | Probar como usuario final y presentar. Cada cambio de código pide una compilación nueva |
| `production` | La versión para publicar en las tiendas, con el número de versión incrementado automáticamente | Publicación en Google Play, pendiente |

Al abrir, la aplicación pasa por una pantalla de arranque que decide el destino: con una sesión guardada carga el perfil y entra a Inicio; sin sesión muestra la bienvenida.

---

## 10. Solución de problemas

| Síntoma | Causa y solución |
|---|---|
| La primera solicitud tarda cerca de un minuto | Render había apagado el servicio. Revisar que el ping de cron-job.org esté activo |
| Un análisis de IA tarda o no aparece | Gemini respondió que está saturado y la cola reintenta. Revisar el estado del trabajo en la tabla de trabajos |
| Error de conexión con `ProactorEventLoop` al correr scripts en Windows | psycopg asíncrono necesita el bucle de eventos `SelectorEventLoop` en Windows |
| Las pruebas fallan al conectar | La base de pruebas no está corriendo: `docker start artistica-db-pruebas` |
| El contenedor no arranca en Render | Falló una migración. El registro del despliegue muestra el error de Alembic |
