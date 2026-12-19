# ArtísTica

[![CI](https://github.com/esteban-jgs/artistica-app/actions/workflows/main.yml/badge.svg)](https://github.com/esteban-jgs/artistica-app/actions/workflows/main.yml)
![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-pgvector-4169E1?logo=postgresql&logoColor=white)
![React Native](https://img.shields.io/badge/React%20Native-Expo-000020?logo=expo&logoColor=white)

Plataforma costarricense donde se contrata arte hecho por personas, con el pago protegido. Proyecto del curso EIF409 de la Universidad Nacional de Costa Rica.

<p align="center">
  <img src="docs/capturas/manual/3-3-chat.jpg" alt="Chat entre el cliente y el artista" width="30%" />
  <img src="docs/capturas/manual/4-6-cotizar.jpg" alt="El artista arma una cotización" width="30%" />
  <img src="docs/capturas/manual/3-4-pago.jpg" alt="El cliente autoriza el saldo" width="30%" />
</p>

<p align="center">
  <img src="docs/capturas/manual/5-5-analitica.jpg" alt="Analítica del panel de moderación, con datos de demostración" width="92%" />
</p>

## Cómo funciona

1. El cliente consulta a un artista y recibe una cotización.
2. Paga un anticipo. El saldo se autoriza al ver la vista previa y se cobra recién cuando la aprueba.
3. Si algo sale mal, moderación revisa el pedido, los pagos y el chat, y decide qué recibe cada parte.

La pasarela, el almacenamiento y la IA tienen un adaptador simulado, así que todo corre en local sin cuentas externas ni dinero real.

## Qué hay en el repositorio

| Carpeta | Qué es | Cómo correrla |
|---|---|---|
| `mobile/` | Aplicación React Native con Expo | [Aplicación](#aplicación-móvil) |
| `admin/` | Panel web de moderación (Vite y React) | [Panel de moderación](#panel-de-moderación) |
| `backend/` | API en FastAPI y worker, Python 3.12 | [API](#api-y-base-de-datos) |
| `docs/` | Modelo de datos, flujos y manuales | [Documentación](#documentación) |

Quien trabaja en `backend/` no toca `mobile/`, y al revés. Las reglas de ramas, commits y pull requests están en [CONTRIBUTING.md](CONTRIBUTING.md).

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

- [Manual técnico](docs/ArtisTica_Manual_Tecnico.md): arquitectura, configuración, pruebas y despliegue.
- [Modelo de datos](docs/modelo-de-datos.md): tablas, relaciones y decisiones.
- [Flujos](docs/flujos.md): cada proceso de la app con sus reglas y casos borde.
- [Manual de usuario](docs/ArtisTica_Manual_Usuario.md): cómo se usa la app y el panel.
- [Backend](backend/README.md): comandos, base de pruebas y variables de entorno.

## Autores

- [Esteban Granados Sibaja](https://github.com/esteban-jgs): backend.
- [Brian Zeledón Esquivel](https://github.com/Z3E-Brian): aplicación móvil y panel de moderación.
