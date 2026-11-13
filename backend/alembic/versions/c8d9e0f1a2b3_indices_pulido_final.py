"""indices de claves foraneas consultadas, del barrido y de la cola

Revision ID: c8d9e0f1a2b3
Revises: b7c8d9e0f1a2
Create Date: 2026-11-12 10:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c8d9e0f1a2b3"
down_revision: str | None = "b7c8d9e0f1a2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (nombre, tabla, columna, condicion del indice parcial o None)
INDICES: tuple[tuple[str, str, str, str | None], ...] = (
    # eliminacion: retira los comentarios de la cuenta; cuentas: reportes recibidos
    ("ix_comentarios_profile_id", "comentarios", "profile_id", None),
    # El ~exists() que protege los entregables en medios, pedidos y eliminacion
    ("ix_entregables_media_asset_id", "entregables", "media_asset_id", None),
    # eliminacion: borra los me gusta de la cuenta
    ("ix_me_gusta_comentarios_profile_id", "me_gusta_comentarios", "profile_id", None),
    # eliminacion: borra las vistas de la cuenta
    ("ix_post_views_profile_id", "post_views", "profile_id", None),
    # medios.eliminar y tomar_medios_sueltos: si el medio es la foto de alguien
    ("ix_profiles_avatar_medio_id", "profiles", "avatar_medio_id", None),
    # eliminacion: borra las reacciones de la cuenta
    ("ix_reacciones_profile_id", "reacciones", "profile_id", None),
    # cuentas: reportes recibidos sobre las resenas que escribio la cuenta
    ("ix_resenas_autor_id", "resenas", "autor_id", None),
    # worker: tomar el pendiente mas viejo con run_after vencido, sin ordenar
    ("ix_jobs_created_at_pendiente", "jobs", "created_at", "status = 'pending'"),
    # worker: recuperar los jobs que quedaron colgados en processing
    ("ix_jobs_locked_at_procesando", "jobs", "locked_at", "status = 'processing'"),
    # barrido, completar_vencidos: ventana de disputa vencida
    (
        "ix_pedidos_disputable_hasta_saldo_pagado",
        "pedidos",
        "disputable_hasta",
        "estado = 'saldo_pagado'",
    ),
    # barrido, eventos impagos: fecha del evento pasada con solo el anticipo
    (
        "ix_pedidos_fecha_evento_anticipo_pagado",
        "pedidos",
        "fecha_evento",
        "tipo = 'evento' AND estado = 'anticipo_pagado'",
    ),
    # barrido, autorizaciones vencidas
    (
        "ix_cobros_autorizado_hasta_autorizado",
        "cobros",
        "autorizado_hasta",
        "estado = 'autorizado'",
    ),
    # barrido, reautorizaciones vencidas del saldo
    (
        "ix_cobros_autorizado_hasta_saldo_sin_autorizar",
        "cobros",
        "autorizado_hasta",
        "tipo = 'saldo' AND estado IN ('vencido', 'pendiente')",
    ),
    # barrido, intentos en espera del 3DS y La quiero abandonados
    (
        "ix_cobros_updated_at_en_espera",
        "cobros",
        "updated_at",
        "estado = 'pendiente' AND referencia_pasarela IS NOT NULL",
    ),
    # barrido, retirar_subidas_vencidas: subidas nunca confirmadas
    (
        "ix_media_assets_created_at_sin_subir",
        "media_assets",
        "created_at",
        "subido_en IS NULL AND deleted_at IS NULL",
    ),
)


def upgrade() -> None:
    for nombre, tabla, columna, condicion in INDICES:
        op.create_index(
            nombre,
            tabla,
            [columna],
            postgresql_where=None if condicion is None else sa.text(condicion),
        )


def downgrade() -> None:
    for nombre, tabla, _, _ in reversed(INDICES):
        op.drop_index(nombre, table_name=tabla)
