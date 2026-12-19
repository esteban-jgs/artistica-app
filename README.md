# ArtísTica

[![CI](https://github.com/esteban-jgs/artistica-app/actions/workflows/main.yml/badge.svg)](https://github.com/esteban-jgs/artistica-app/actions/workflows/main.yml)
![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![PostgreSQL 15](https://img.shields.io/badge/PostgreSQL-15-336791?logo=postgresql&logoColor=white)
![React Native](https://img.shields.io/badge/React%20Native-Expo-000020?logo=expo&logoColor=white)

Costa Rican platform to commission art made by people, with protected payments. It includes a FastAPI backend, a React Native app for clients and artists, and a web panel for moderation.

Built for the Global Computer Applications course (EIF409) at Universidad Nacional de Costa Rica (UNA). The app, the code comments and the documents are in Spanish.

<p align="center">
  <img src="docs/capturas/manual/3-3-chat.jpg" alt="Chat between a client and an artist" width="30%" />
  <img src="docs/capturas/manual/4-6-cotizar.jpg" alt="The artist prepares a quote" width="30%" />
  <img src="docs/capturas/manual/3-4-pago.jpg" alt="The client authorizes the balance with a test card" width="30%" />
</p>

<p align="center">
  <img src="docs/capturas/manual/5-5-analitica.jpg" alt="Analytics of the moderation panel, with demo data" width="92%" />
</p>

## How an order works

1. The client asks an artist about a service or a piece, and they talk in the chat.
2. The artist sends a quote and the client pays a deposit.
3. The client sees the preview and authorizes the balance, which is only charged when they approve the work.
4. If something goes wrong, either side can open a dispute and a moderator decides how the money is split.

Events and finished pieces use the same order engine, with their own payment steps.

## Features

- **Payments:** deposits, authorizations, captures and refunds with 3D Secure. Retries use idempotency keys, webhooks are stored once and reconciled against the payment gateway, and every movement goes to an append-only ledger.
- **Order state machine:** pure business rules, separate from the database and HTTP, with row locks on every change.
- **Social side:** posts, follows, comments, reviews, search, and a feed of followed artists in chronological order.
- **AI for review only:** Gemini flags possible AI images and copies, and finds similar styles with pgvector. It never removes anything; a person decides.
- **Moderation panel:** reports, disputes, accounts, payment errors and analytics with CSV export.
- **Background work:** a PostgreSQL job queue with retries, and a periodic task for expired authorizations and deadlines.
- **Tests:** 878 backend tests that run on GitHub Actions with the linter and the migrations.

## Architecture

```mermaid
flowchart LR
    app["Mobile app<br/>React Native + Expo"] --> api["API<br/>FastAPI"]
    panel["Moderation panel<br/>React + Vite"] --> api
    api --> db[("PostgreSQL<br/>pgvector")]
    worker["Worker<br/>job queue"] --> db
    api --> pay["Payment gateway<br/>ONVO Pay or simulated"]
    api --> storage["Image storage<br/>Supabase or simulated"]
    worker --> ai["Image analysis<br/>Gemini or simulated"]
```

Users sign in with Supabase Auth and the API checks each token against its public keys. The app and the panel never read the database directly.

Each external service sits behind an interface with a real and a simulated version. The demo deployment uses the simulated gateway, so it never moves real money.

## Getting started

Requires Docker. This starts PostgreSQL, the API and the worker, and applies the migrations:

```bash
git clone https://github.com/esteban-jgs/artistica-app.git
cd artistica-app
docker compose up --build
```

- API: <http://localhost:8000>
- Swagger UI: <http://localhost:8000/docs>

Payments, storage and image analysis run simulated by default. The endpoints that need a session also need a Supabase project: put its address in `SUPABASE_URL`, in `docker-compose.yml`.

### Mobile app

Requires Node.js. With the variables empty, the app opens with an offline demo account:

```bash
cd mobile
cp .env.example .env
npm install
npm run start
```

### Moderation panel

Requires a Supabase project and an account with the `admin` role:

```bash
cd admin
cp .env.example .env.local
npm install
npm run dev
```

### Tests

They need a migrated PostgreSQL database with pgvector. The setup is in the [backend guide](backend/README.md), in Spanish.

```bash
cd backend
pip install -e ".[dev]"
alembic upgrade head
pytest
```

## Project structure

```text
artistica-app/
├── backend/
│   ├── src/
│   │   ├── api/        # HTTP routes
│   │   ├── services/   # use cases and transactions
│   │   ├── domain/     # business rules, without database or HTTP
│   │   ├── models/     # SQLAlchemy tables
│   │   ├── payments/   # payment gateways
│   │   ├── storage/    # image storage
│   │   ├── ia/         # image analysis
│   │   ├── workers/    # job queue
│   │   └── tareas/     # periodic task
│   ├── alembic/        # migrations
│   └── tests/
├── mobile/             # React Native app
├── admin/              # moderation panel
└── docs/               # manuals, data model and flows
```

## Documentation

All in Spanish:

- [Technical manual](docs/ArtisTica_Manual_Tecnico.md): architecture, configuration and deployment
- [Data model](docs/modelo-de-datos.md): tables, relationships and design decisions
- [Flows](docs/flujos.md): publishing, comments, chat and a full commission, step by step
- [User manual](docs/ArtisTica_Manual_Usuario.md)
- [How we work](CONTRIBUTING.md): branches, commits and pull requests

## Academic context

- **Course:** Global Computer Applications (EIF409), Universidad Nacional de Costa Rica, II 2026
- **Authors:**
  - [Esteban Granados Sibaja](https://github.com/esteban-jgs): backend, database and deployment
  - [Brian Zeledón Esquivel](https://github.com/Z3E-Brian): mobile app and moderation panel
