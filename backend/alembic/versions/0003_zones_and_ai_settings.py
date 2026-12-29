"""zones, AI detection settings and the time of the last camera report

Only adds things, so the old API keeps working for the short time it still runs during a
deploy: every new required column on an existing table has a database default.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-30 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = '0003'
down_revision: str | None = '0002'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # --- AI settings: existing cameras get the defaults (medium, off) ---
    op.add_column('ai_settings',
                  sa.Column('sensitivity', sa.String(length=10), server_default='medium', nullable=False))
    op.add_column('ai_settings',
                  sa.Column('face_obscured', sa.Boolean(), server_default=sa.false(), nullable=False))
    op.create_check_constraint('sensitivity_valid', 'ai_settings', "sensitivity in ('low','medium','high')")
    # A camera without a settings row gets one, with the same switches as a new camera (all on).
    op.execute(
        """
        INSERT INTO ai_settings (camera_id, person_tracking, unauthorized_entry, suspicious_activity, fire_smoke)
        SELECT id, true, true, true, true FROM cameras
        ON CONFLICT (camera_id) DO NOTHING
        """
    )

    # --- Last report about each camera (NULL = no machine has ever reported it) ---
    op.add_column('cameras', sa.Column('last_report_at', sa.DateTime(timezone=True), nullable=True))
    # Best known time for existing cameras: when video was last seen, or, if it never was but a
    # problem was reported, when the camera last changed.
    op.execute(
        """
        UPDATE cameras SET last_report_at =
          COALESCE(last_seen_at, CASE WHEN error_reason IS NOT NULL THEN updated_at END)
        """
    )

    # --- Zones and boundary lines; deleted together with their camera ---
    op.create_table('zones',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('camera_id', sa.UUID(), nullable=False),
    sa.Column('name', sa.String(length=60), nullable=False),
    sa.Column('kind', sa.String(length=20), nullable=False),
    sa.Column('points', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
    sa.Column('direction', sa.String(length=10), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("kind in ('restricted','line','loitering','exclusion')", name='kind_valid'),
    sa.CheckConstraint(
        "case when kind = 'line' then direction is not null and direction in ('in','out','both') "
        "else direction is null end", name='direction_valid'),
    sa.CheckConstraint(
        "case when kind = 'line' then jsonb_array_length(points) = 2 "
        "else jsonb_array_length(points) between 3 and 20 end", name='points_count_valid'),
    sa.ForeignKeyConstraint(['camera_id'], ['cameras.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    # One name per camera, ignoring upper and lower case. Also serves lookups by camera.
    op.create_index('uq_zones_camera_name', 'zones', ['camera_id', sa.text('lower(name)')], unique=True)

    # Same as in 0001: Row Level Security on, no policies, nothing for the Supabase Data API roles.
    op.execute("ALTER TABLE public.zones ENABLE ROW LEVEL SECURITY")
    op.execute(
        """
        DO $$
        DECLARE r text;
        BEGIN
          FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
              EXECUTE format('REVOKE ALL ON TABLE public.zones FROM %I', r);
            END IF;
          END LOOP;
        END $$;
        """
    )


def downgrade() -> None:
    op.drop_table('zones')
    op.drop_column('cameras', 'last_report_at')
    op.drop_constraint('sensitivity_valid', 'ai_settings', type_='check')
    op.drop_column('ai_settings', 'face_obscured')
    op.drop_column('ai_settings', 'sensitivity')
