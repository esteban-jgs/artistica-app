# Stage 1: Builder
FROM python:3.12-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml /app/
COPY src /app/src
RUN pip install --upgrade pip && \
    pip install --prefix=/install .

# Stage 2: Produccion
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libpq5 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /install /usr/local

COPY src /app/src
COPY alembic /app/alembic
COPY alembic.ini /app/

# Usuario no root por seguridad
RUN useradd -m appuser && chown -R appuser:appuser /app
USER appuser

HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD curl -f http://localhost:${PORT:-8000}/health || exit 1

# Por defecto 1 worker y puerto 8000. La plataforma indica el puerto en PORT.
# Con MIGRAR_AL_ARRANCAR=1 se migra antes de arrancar: si falla, no arranca.
ENV WORKERS=1
CMD ["sh", "-c", "if [ \"${MIGRAR_AL_ARRANCAR:-0}\" = \"1\" ]; then alembic upgrade head || exit 1; fi; exec uvicorn src.main:app --host 0.0.0.0 --port ${PORT:-8000} --workers ${WORKERS:-1} --proxy-headers"]
