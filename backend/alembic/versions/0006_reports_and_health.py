"""daily cleanup runs and the machine's software version

Only adds a new table and one new column that may stay empty. Nothing that exists changes, so the
old API keeps working for the short time it still runs during a deploy.

Revision ID: 0006
Revises: 0005
Create Date: 2026-12-31 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0006'
down_revision: str | None = '0005'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # One row per finished run of the evidence cleanup, also when it failed. Shown on System health.
    op.create_table('cleanup_runs',
    sa.Column('id', sa.BigInteger(), sa.Identity(always=True), nullable=False),
    sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('finished_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('ok', sa.Boolean(), nullable=False),
    sa.Column('files_deleted', sa.Integer(), server_default='0', nullable=False),
    sa.PrimaryKeyConstraint('id')
    )

    # What the machine says it runs. Empty means: it never said.
    op.add_column('onprem_machines', sa.Column('software_version', sa.String(length=40), nullable=True))

    # Same as in 0001: Row Level Security on, no policies, nothing for the Supabase Data API roles.
    op.execute('ALTER TABLE public.cleanup_runs ENABLE ROW LEVEL SECURITY')
    op.execute(
        """
        DO $$
        DECLARE r text;
        BEGIN
          FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
              EXECUTE format('REVOKE ALL ON TABLE public.cleanup_runs FROM %I', r);
              EXECUTE format('REVOKE ALL ON SEQUENCE public.cleanup_runs_id_seq FROM %I', r);
            END IF;
          END LOOP;
        END $$;
        """
    )


def downgrade() -> None:
    op.drop_column('onprem_machines', 'software_version')
    op.drop_table('cleanup_runs')
