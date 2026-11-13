"""Reglas de la configuracion al cargar. Nunca toca el settings global."""

import pytest
import sentry_sdk
from pydantic import ValidationError

from src.core.config import Settings, settings
from src.core.database import engine
from src.core.sentry import configurar_sentry
from src.ia.fabrica import construir_proveedor_ia
from src.ia.falsa import ProveedorIAFalso

OBLIGATORIAS = {
    "DATABASE_URL": "postgresql+psycopg://u:p@localhost:5432/artistica",
    "ALEMBIC_DATABASE_URL": "postgresql+psycopg://u:p@localhost:5432/artistica",
    "SUPABASE_URL": "http://supabase.local",
}
REALES = {"PASARELA": "onvo", "ALMACENAMIENTO": "supabase"}


def _settings(**valores) -> Settings:
    # _env_file=None: no lee el .env local
    return Settings(_env_file=None, **OBLIGATORIAS, **valores)


def _falla(**valores) -> str:
    with pytest.raises(ValidationError) as exc:
        _settings(**valores)
    return str(exc.value)


def test_01_defectos_en_dev_cargan():
    s = _settings(ENVIRONMENT="dev")
    assert s.WORKERS == 1
    assert s.ESTUDIO_AUTOSERVICIO is True


def test_02_produccion_rechaza_pasarela_falsa():
    for valor in ("falsa", " Falsa "):
        mensaje = _falla(
            ENVIRONMENT="production",
            PASARELA=valor,
            ALMACENAMIENTO="supabase",
            ESTUDIO_AUTOSERVICIO=False,
        )
        assert "PASARELA" in mensaje


def test_03_produccion_rechaza_almacenamiento_falso():
    mensaje = _falla(
        ENVIRONMENT="prod",
        PASARELA="onvo",
        ALMACENAMIENTO="falso",
        ESTUDIO_AUTOSERVICIO=False,
    )
    assert "ALMACENAMIENTO" in mensaje


def test_04_produccion_exige_estudio_sin_autoservicio():
    mensaje = _falla(ENVIRONMENT="production", ESTUDIO_AUTOSERVICIO=True, **REALES)
    assert "ESTUDIO_AUTOSERVICIO" in mensaje

    s = _settings(ENVIRONMENT="production", ESTUDIO_AUTOSERVICIO=False, **REALES)
    assert s.ESTUDIO_AUTOSERVICIO is False


def test_05_varios_workers_solo_sin_adaptadores_falsos():
    for falsos in ({"PASARELA": "falsa"}, {"ALMACENAMIENTO": "falso"}):
        valores = {**REALES, **falsos}
        assert "WORKERS" in _falla(WORKERS=2, **valores)

    assert _settings(WORKERS=2, **REALES).WORKERS == 2
    assert "WORKERS" in _falla(WORKERS=0)


def test_06_demo_con_adaptadores_falsos_carga():
    s = _settings(
        ENVIRONMENT="demo",
        PASARELA="falsa",
        ALMACENAMIENTO="falso",
        WORKERS=1,
        ESTUDIO_AUTOSERVICIO=True,
    )
    assert s.ENVIRONMENT == "demo"


def _llamadas_a_init(monkeypatch) -> list[dict]:
    llamadas: list[dict] = []
    monkeypatch.setattr(sentry_sdk, "init", lambda **kw: llamadas.append(kw))
    return llamadas


def test_6d_01_sin_dsn_sentry_no_arranca(monkeypatch):
    llamadas = _llamadas_a_init(monkeypatch)
    assert configurar_sentry(_settings(SENTRY_DSN=None)) is False
    assert llamadas == []


def test_6d_02_con_dsn_sentry_arranca_sin_datos_sensibles(monkeypatch):
    llamadas = _llamadas_a_init(monkeypatch)
    config = _settings(
        SENTRY_DSN="https://clave@sentry.local/1", SENTRY_TRACES_SAMPLE_RATE=0.25
    )
    assert configurar_sentry(config) is True
    assert len(llamadas) == 1
    assert llamadas[0]["send_default_pii"] is False
    assert llamadas[0]["include_local_variables"] is False
    assert llamadas[0]["traces_sample_rate"] == 0.25
    assert llamadas[0]["dsn"] == "https://clave@sentry.local/1"


def test_6d_03_muestreo_de_trazas_fuera_de_rango_no_carga():
    for valor in (-0.1, 1.5):
        assert "SENTRY_TRACES_SAMPLE_RATE" in _falla(SENTRY_TRACES_SAMPLE_RATE=valor)
    assert _settings().SENTRY_TRACES_SAMPLE_RATE == 0.1


# Lote 9. Vencimientos, barrido y worker


def test_9_defectos_de_vencimientos():
    s = _settings()
    assert s.DIAS_REAUTORIZACION_SALDO == 7
    assert s.MINUTOS_ABANDONO_3DS == 30
    assert s.BARRIDO_ACTIVO is True
    assert s.BARRIDO_INTERVALO_SEGUNDOS == 60
    assert s.JOB_TIEMPO_MAXIMO_MINUTOS == 15


@pytest.mark.parametrize(
    ("variable", "fuera", "minimo"),
    [
        ("DIAS_REAUTORIZACION_SALDO", 0, 1),
        ("MINUTOS_ABANDONO_3DS", 4, 5),
        ("BARRIDO_INTERVALO_SEGUNDOS", 9, 10),
        ("JOB_TIEMPO_MAXIMO_MINUTOS", 0, 1),
    ],
)
def test_9_vencimientos_fuera_de_rango_no_cargan(variable, fuera, minimo):
    assert variable in _falla(**{variable: fuera})
    assert getattr(_settings(**{variable: minimo}), variable) == minimo


def test_9_el_barrido_se_puede_apagar():
    assert _settings(BARRIDO_ACTIVO=False).BARRIDO_ACTIVO is False
    assert "BARRIDO_ACTIVO" in _falla(BARRIDO_ACTIVO="talvez")


def test_10_jobs_en_proceso_no_se_permite_con_varios_workers():
    assert "JOBS_EN_PROCESO" in _falla(JOBS_EN_PROCESO=True, WORKERS=2, **REALES)
    s = _settings(JOBS_EN_PROCESO=True, WORKERS=1)
    assert s.JOBS_EN_PROCESO is True
    assert _settings().JOBS_EN_PROCESO is False


def test_10_url_publica_de_la_api_es_opcional_y_valida():
    assert _settings().URL_PUBLICA_API is None
    s = _settings(URL_PUBLICA_API="https://artistica-api.onrender.com")
    assert s.URL_PUBLICA_API is not None
    assert "URL_PUBLICA_API" in _falla(URL_PUBLICA_API="no es una url")


def test_11_intentos_de_ia_y_umbral_de_duplicado_tienen_defecto_y_limites():
    s = _settings()
    assert s.IA_INTENTOS_MAXIMOS == 8
    assert s.UMBRAL_HASH_DUPLICADO == 8
    assert "IA_INTENTOS_MAXIMOS" in _falla(IA_INTENTOS_MAXIMOS=0)
    assert "UMBRAL_HASH_DUPLICADO" in _falla(UMBRAL_HASH_DUPLICADO=33)
    assert "UMBRAL_HASH_DUPLICADO" in _falla(UMBRAL_HASH_DUPLICADO=-1)
    assert _settings(UMBRAL_HASH_DUPLICADO=0).UMBRAL_HASH_DUPLICADO == 0


def test_12_la_fabrica_de_ia_rechaza_la_falsa_en_produccion(monkeypatch):
    for entorno in ("production", "prod"):
        monkeypatch.setattr(settings, "ENVIRONMENT", entorno)
        with pytest.raises(ValueError, match="produccion"):
            construir_proveedor_ia("falsa")

    for entorno in ("dev", "demo"):
        monkeypatch.setattr(settings, "ENVIRONMENT", entorno)
        assert isinstance(construir_proveedor_ia("falsa"), ProveedorIAFalso)


def test_13_el_motor_prueba_y_renueva_las_conexiones():
    # Supavisor cierra conexiones ociosas: ninguna solicitud recibe una muerta
    assert engine.pool._pre_ping is True
    assert engine.pool._recycle == 300


def test_14_subidas_pendientes_tienen_plazo_mayor_que_la_firma():
    assert _settings().MEDIOS_PENDIENTES_HORAS == 24
    assert _settings(MEDIOS_PENDIENTES_HORAS=3).MEDIOS_PENDIENTES_HORAS == 3
    assert "MEDIOS_PENDIENTES_HORAS" in _falla(MEDIOS_PENDIENTES_HORAS=2)
