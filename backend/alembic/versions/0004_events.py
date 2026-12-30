"""security events and their review

Only adds one new table. No existing table changes, so the old API keeps working for the short
time it still runs during a deploy.

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-30 20:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = '0004'
down_revision: str | None = '0003'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table('events',
    # The number in "EVT-1001". It comes from a database sequence, so two events saved at the
    # same moment can never get the same number.
    sa.Column('id', sa.BigInteger(), sa.Identity(always=True, start=1001), nullable=False),
    sa.Column('property_id', sa.UUID(), nullable=False),
    # Made by the machine. A retry sends the same id, so it never creates a second event.
    sa.Column('machine_event_id', sa.UUID(), nullable=False),
    sa.Column('type', sa.String(length=20), nullable=False),
    # The links are emptied when the camera, zone or evidence file is deleted; the names stay.
    sa.Column('camera_id', sa.UUID(), nullable=True),
    sa.Column('camera_name', sa.String(length=60), nullable=False),
    sa.Column('zone_id', sa.UUID(), nullable=True),
    sa.Column('zone_name', sa.String(length=60), nullable=True),
    sa.Column('occurred_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('received_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('confidence', sa.Float(), nullable=False),
    sa.Column('loitering_seconds', sa.Integer(), nullable=True),
    sa.Column('evidence_id', sa.UUID(), nullable=True),
    # Kept after the file is deleted, so the event can say that it had evidence.
    sa.Column('evidence_kind', sa.String(length=10), nullable=True),
    sa.Column('clip_seconds', sa.Integer(), nullable=True),
    sa.Column('simulated', sa.Boolean(), server_default=sa.false(), nullable=False),
    sa.Column('review_status', sa.String(length=12), server_default='unreviewed', nullable=False),
    sa.Column('review_reason', sa.String(length=60), nullable=True),
    sa.Column('review_note', sa.String(length=500), nullable=True),
    sa.Column('reviewed_at', sa.DateTime(timezone=True), nullable=True),
    sa.CheckConstraint(
        "type in ('person','zone_entry','line_crossing','loitering','face_obscured','fire_smoke')",
        name='type_valid'),
    sa.CheckConstraint('confidence between 0 and 1', name='confidence_range'),
    sa.CheckConstraint(
        "case when type in ('zone_entry','line_crossing','loitering') then zone_name is not null "
        "else zone_name is null and zone_id is null end", name='zone_matches_type'),
    sa.CheckConstraint(
        "case when type = 'loitering' then loitering_seconds is not null and loitering_seconds >= 60 "
        "else loitering_seconds is null end", name='loitering_seconds_valid'),
    sa.CheckConstraint(
        "case when evidence_kind is null then evidence_id is null and clip_seconds is null "
        "when evidence_kind = 'clip' then clip_seconds is not null and clip_seconds > 0 "
        "else evidence_kind = 'snapshot' and clip_seconds is null end", name='evidence_valid'),
    sa.CheckConstraint("review_status in ('unreviewed','confirmed','false_alarm')", name='review_status_valid'),
    sa.CheckConstraint(
        "(review_status = 'unreviewed') = (reviewed_at is null) "
        "and (review_status = 'false_alarm') = (review_reason is not null)", name='review_complete'),
    sa.ForeignKeyConstraint(['property_id'], ['properties.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['camera_id'], ['cameras.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['zone_id'], ['zones.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['evidence_id'], ['evidence_files.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('property_id', 'machine_event_id', name='uq_events_machine_event')
    )
    op.create_index('ix_events_property_time', 'events', ['property_id', 'occurred_at'])
    # Also used when a camera, zone or evidence file is deleted.
    op.create_index('ix_events_camera_id', 'events', ['camera_id'])
    op.create_index('ix_events_zone_id', 'events', ['zone_id'])
    op.create_index('ix_events_evidence_id', 'events', ['evidence_id'])

    # Same as in 0001: Row Level Security on, no policies, nothing for the Supabase Data API roles.
    op.execute("ALTER TABLE public.events ENABLE ROW LEVEL SECURITY")
    op.execute(
        """
        DO $$
        DECLARE r text;
        BEGIN
          FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
              EXECUTE format('REVOKE ALL ON TABLE public.events FROM %I', r);
              EXECUTE format('REVOKE ALL ON SEQUENCE public.events_id_seq FROM %I', r);
            END IF;
          END LOOP;
        END $$;
        """
    )


def downgrade() -> None:
    op.drop_table('events')
