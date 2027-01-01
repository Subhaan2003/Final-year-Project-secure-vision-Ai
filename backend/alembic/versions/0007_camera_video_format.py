"""the video format of a camera that does not send H.264

Only adds one column that may stay empty. Nothing that exists changes and there is no new table, so
the old API keeps working for the short time it still runs during a deploy. Row Level Security on
`cameras` has been on since 0001 and also covers the new column.

Revision ID: 0007
Revises: 0006
Create Date: 2027-01-02 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0007'
down_revision: str | None = '0006'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # What the camera sends instead of H.264, e.g. "H.265". Empty: no such problem.
    op.add_column('cameras', sa.Column('unsupported_codec', sa.String(length=20), nullable=True))


def downgrade() -> None:
    op.drop_column('cameras', 'unsupported_codec')
