"""reportes completos: original de un plagio y resenas retirables

Revision ID: a6b7c8d9e0f1
Revises: f5a6b7c8d9e0
Create Date: 2026-11-11 14:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a6b7c8d9e0f1"
down_revision: str | None = "f5a6b7c8d9e0"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

FK_ORIGINAL_PERFIL = "fk_reportes_original_perfil_id_profiles"
FK_ORIGINAL_OBRA = "fk_reportes_original_obra_id_obras"


def upgrade() -> None:
    op.add_column("reportes", sa.Column("original_perfil_id", sa.UUID(), nullable=True))
    op.create_foreign_key(
        FK_ORIGINAL_PERFIL,
        "reportes",
        "profiles",
        ["original_perfil_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column("reportes", sa.Column("original_obra_id", sa.UUID(), nullable=True))
    op.create_foreign_key(
        FK_ORIGINAL_OBRA,
        "reportes",
        "obras",
        ["original_obra_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.add_column(
        "resenas", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.drop_column("resenas", "deleted_at")
    op.drop_constraint(FK_ORIGINAL_OBRA, "reportes", type_="foreignkey")
    op.drop_column("reportes", "original_obra_id")
    op.drop_constraint(FK_ORIGINAL_PERFIL, "reportes", type_="foreignkey")
    op.drop_column("reportes", "original_perfil_id")
