"""図チャンクが説明した原図の名前（specs/044 R1）

chunks に asset を足す。既存の図チャンクは NULL のまま（`cli rebuild-reports` が補う。R2）。

Revision ID: 0012
Revises: 0011
Create Date: 2026-12-06 18:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0012"
down_revision: str | Sequence[str] | None = "0011"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("chunks", sa.Column("asset", sa.String(64), nullable=True), schema="app")


def downgrade() -> None:
    op.drop_column("chunks", "asset", schema="app")
