"""文書の改訂の関係（specs/057）

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-24 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0013"
down_revision: str | Sequence[str] | None = "0012"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "documents", sa.Column("superseded_by", postgresql.UUID(as_uuid=True), nullable=True), schema="app"
    )
    op.add_column(
        "documents", sa.Column("superseded_at", sa.DateTime(timezone=True), nullable=True), schema="app"
    )
    op.add_column(
        "documents",
        sa.Column("not_revision", sa.Boolean(), nullable=False, server_default=sa.false()),
        schema="app",
    )
    op.create_foreign_key(
        "fk_documents_superseded_by",
        "documents",
        "documents",
        ["superseded_by"],
        ["id"],
        source_schema="app",
        referent_schema="app",
        ondelete="SET NULL",
    )
    op.create_unique_constraint("uq_documents_superseded_by", "documents", ["superseded_by"], schema="app")


def downgrade() -> None:
    op.drop_constraint("uq_documents_superseded_by", "documents", schema="app", type_="unique")
    op.drop_constraint("fk_documents_superseded_by", "documents", schema="app", type_="foreignkey")
    op.drop_column("documents", "not_revision", schema="app")
    op.drop_column("documents", "superseded_at", schema="app")
    op.drop_column("documents", "superseded_by", schema="app")
