"""resenas, etiqueta al responder y reportes sin duplicados

Revision ID: f5a6b7c8d9e0
Revises: e4f5a6b7c8d9
Create Date: 2026-11-11 10:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f5a6b7c8d9e0"
down_revision: str | None = "e4f5a6b7c8d9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

INDICE_RESENAS = "ix_resenas_destinatario_id_created_at"
INDICE_REPORTES = "uq_reportes_pendiente_por_persona"
FK_AVATAR = "fk_profiles_avatar_medio_id_media_assets"
FK_RESPONDIENDO_A = "fk_comentarios_respondiendo_a_id_profiles"


def upgrade() -> None:
    op.add_column("profiles", sa.Column("avatar_medio_id", sa.UUID(), nullable=True))
    op.create_foreign_key(
        FK_AVATAR,
        "profiles",
        "media_assets",
        ["avatar_medio_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column(
        "profiles",
        sa.Column("suspendido_en", sa.DateTime(timezone=True), nullable=True),
    )

    op.add_column(
        "comentarios", sa.Column("respondiendo_a_id", sa.UUID(), nullable=True)
    )
    op.create_foreign_key(
        FK_RESPONDIENDO_A,
        "comentarios",
        "profiles",
        ["respondiendo_a_id"],
        ["id"],
        ondelete="SET NULL",
    )

    op.create_index(INDICE_RESENAS, "resenas", ["destinatario_id", "created_at", "id"])

    # DT38: dos pendientes iguales de la misma persona no pueden coexistir. Si
    # ya hubiera repetidos en una base real, se descartan los mas nuevos para
    # que el indice se pueda crear
    op.execute(
        """
        UPDATE reportes SET estado = 'descartado'
        WHERE id IN (
            SELECT id FROM (
                SELECT id, row_number() OVER (
                    PARTITION BY reportante_id, objetivo_tipo, objetivo_id
                    ORDER BY created_at, id
                ) AS posicion
                FROM reportes
                WHERE estado = 'pendiente' AND reportante_id IS NOT NULL
            ) AS numerados
            WHERE posicion > 1
        )
        """
    )
    op.create_index(
        INDICE_REPORTES,
        "reportes",
        ["reportante_id", "objetivo_tipo", "objetivo_id"],
        unique=True,
        postgresql_where=sa.text("estado = 'pendiente' AND reportante_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index(INDICE_REPORTES, table_name="reportes")
    op.drop_index(INDICE_RESENAS, table_name="resenas")

    op.drop_constraint(FK_RESPONDIENDO_A, "comentarios", type_="foreignkey")
    op.drop_column("comentarios", "respondiendo_a_id")

    op.drop_column("profiles", "suspendido_en")
    op.drop_constraint(FK_AVATAR, "profiles", type_="foreignkey")
    op.drop_column("profiles", "avatar_medio_id")
