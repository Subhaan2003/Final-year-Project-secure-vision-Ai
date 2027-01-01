"""live video: where a machine can be reached, and which sign-in a live-view token belongs to

Only adds two columns that may stay empty, and an index. Nothing that exists changes and there is no
new table, so the old API keeps working for the short time it still runs during a deploy. Row Level
Security on both tables has been on since 0001 and also covers the new columns.

Revision ID: 0008
Revises: 0007
Create Date: 2027-01-02 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0008'
down_revision: str | None = '0007'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # The https address where browsers get video from this machine, e.g. "https://home.example.ts.net".
    # Empty: it did not report one (older service, or Tailscale is not ready).
    op.add_column('onprem_machines', sa.Column('viewing_url', sa.String(length=200), nullable=True))

    # Live-view tokens end when their sign-in ends. Empty: a token of the old API (those live 5 minutes).
    op.add_column('stream_tokens', sa.Column('session_id', sa.Uuid(), nullable=True))
    op.create_index(op.f('ix_stream_tokens_session_id'), 'stream_tokens', ['session_id'], unique=False)
    op.create_foreign_key(op.f('fk_stream_tokens_session_id_user_sessions'), 'stream_tokens', 'user_sessions',
                          ['session_id'], ['id'], ondelete='CASCADE')


def downgrade() -> None:
    op.drop_constraint(op.f('fk_stream_tokens_session_id_user_sessions'), 'stream_tokens', type_='foreignkey')
    op.drop_index(op.f('ix_stream_tokens_session_id'), table_name='stream_tokens')
    op.drop_column('stream_tokens', 'session_id')
    op.drop_column('onprem_machines', 'viewing_url')
