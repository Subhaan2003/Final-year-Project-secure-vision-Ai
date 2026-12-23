"""password_links.from_forgot: which links count toward the forgot-password limits (UP-07)

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-23 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0002'
down_revision: str | None = '0001'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column('password_links',
                  sa.Column('from_forgot', sa.Boolean(), server_default=sa.false(), nullable=False))
    # Reset links only ever come from "Forgot password".
    op.execute("UPDATE password_links SET from_forgot = true WHERE purpose = 'reset'")


def downgrade() -> None:
    op.drop_column('password_links', 'from_forgot')
