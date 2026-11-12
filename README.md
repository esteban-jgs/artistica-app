# ArtísTica

Plataforma costarricense donde se contrata arte hecho por personas, con el pago protegido. La fuente de verdad del producto es `docs/ArtisTica_Documento_Maestro.md`, y el estado del trabajo está en `ROADMAP.md`.

## Qué hay en el repositorio

| Carpeta | Qué es | Cómo correrla |
|---|---|---|
| `mobile/` | Aplicación React Native con Expo | [Aplicación](#aplicación-móvil) |
| `admin/` | Panel web de moderación (Vite y React) | [Panel de moderación](#panel-de-moderación) |
| `backend/` | API en FastAPI y worker, Python 3.12 | [API](#api-y-base-de-datos) |
| `docs/` | Documentación oficial, Documento Maestro y manual técnico | |
| `orquestacion/` | Plan de lotes y bitácora | |

Quien trabaja en `backend/` no toca `mobile/`, y al revés. Las reglas de ramas, commits y pull requests están en `AGENTS.md`.

## API y base de datos

Necesita Docker. Levanta Postgres con pgvector, la API en `http://localhost:8000` y el worker, y aplica las migraciones al arrancar.

```sh
docker compose up --build
```

La API de pruebas ya publicada es `https://artistica-api.onrender.com`. Con ella no hace falta levantar nada local.

## Aplicación móvil

```sh
cd mobile
cp .env.example .env     # completar los valores de Supabase y de la API
npm install
npm run start            # Expo; abrir en el teléfono o en un emulador
```

Con las variables vacías la aplicación corre solo con la cuenta de demostración, sin red. En un emulador de Android la API local es `http://10.0.2.2:8000`, y en un teléfono físico la IP de la computadora en la red local. Después de cambiar el `.env` hay que reiniciar con `npx expo start -c`.

Revisiones: `npm run lint` y `npx tsc --noEmit`.

## Panel de moderación

Solo corre en local. Entra una cuenta con rol `admin`; la contraseña no está en el repositorio.

```sh
cd admin
cp .env.example .env.local   # mismos valores públicos de Supabase que mobile/.env
npm install
npm run dev                  # http://localhost:5174
```

Las llamadas a `/api` las reenvía Vite a `VITE_API_URL`, así que no hace falta CORS en local. Más detalle de pantallas y de la sesión en `admin/README.md`.

## Documentación

- `docs/ArtisTica_Documentacion_Oficial.md`: entregable del curso EIF409, se actualiza en cada avance.
- `docs/ArtisTica_Manual_Tecnico.md`: manual técnico.
- `ROADMAP.md`: qué falta para la entrega final.
