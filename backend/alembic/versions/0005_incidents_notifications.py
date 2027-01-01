"""incidents, notifications and the alert cooldown

Only adds new tables. No existing table changes, so the old API keeps working for the short
time it still runs during a deploy.

Revision ID: 0005
Revises: 0004
Create Date: 2026-12-30 22:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = '0005'
down_revision: str | None = '0004'
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ('incidents', 'incident_events', 'incident_notes', 'incident_activity', 'notifications',
          'notification_settings', 'alert_cooldowns')


def upgrade() -> None:
    op.create_table('incidents',
    # The number in "INC-1001". It comes from a database sequence, like the event numbers.
    sa.Column('id', sa.BigInteger(), sa.Identity(always=True, start=1001), nullable=False),
    sa.Column('property_id', sa.UUID(), nullable=False),
    sa.Column('title', sa.String(length=80), nullable=False),
    sa.Column('status', sa.String(length=12), server_default='open', nullable=False),
    sa.Column('severity', sa.String(length=10), nullable=False),
    sa.Column('camera_name', sa.String(length=60), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("status in ('open','under_review','closed')", name='status_valid'),
    sa.CheckConstraint("severity in ('low','medium','critical')", name='severity_valid'),
    sa.ForeignKeyConstraint(['property_id'], ['properties.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_incidents_property_time', 'incidents', ['property_id', 'created_at'])

    op.create_table('incident_events',
    # The event is the primary key: the database itself refuses a second incident for one event.
    sa.Column('event_id', sa.BigInteger(), nullable=False),
    sa.Column('incident_id', sa.BigInteger(), nullable=False),
    sa.ForeignKeyConstraint(['event_id'], ['events.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['incident_id'], ['incidents.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('event_id')
    )
    op.create_index('ix_incident_events_incident_id', 'incident_events', ['incident_id'])

    # Notes and history keep the name of the person at that time. They are only ever added.
    op.create_table('incident_notes',
    sa.Column('id', sa.BigInteger(), sa.Identity(always=True), nullable=False),
    sa.Column('incident_id', sa.BigInteger(), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('by_name', sa.String(length=100), nullable=False),
    sa.Column('text', sa.String(length=1000), nullable=False),
    sa.ForeignKeyConstraint(['incident_id'], ['incidents.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_incident_notes_incident_id', 'incident_notes', ['incident_id'])

    op.create_table('incident_activity',
    sa.Column('id', sa.BigInteger(), sa.Identity(always=True), nullable=False),
    sa.Column('incident_id', sa.BigInteger(), nullable=False),
    sa.Column('at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('by_name', sa.String(length=100), nullable=False),
    sa.Column('kind', sa.String(length=10), nullable=False),
    sa.Column('text', sa.String(length=300), nullable=False),
    sa.CheckConstraint("kind in ('created','status','escalated','reopened','note')", name='kind_valid'),
    sa.ForeignKeyConstraint(['incident_id'], ['incidents.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_incident_activity_incident_id', 'incident_activity', ['incident_id'])

    op.create_table('notifications',
    sa.Column('id', sa.UUID(), nullable=False),
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('event_id', sa.BigInteger(), nullable=False),
    # When the server received the event. The event itself knows when it really happened.
    sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('read_at', sa.DateTime(timezone=True), nullable=True),
    sa.ForeignKeyConstraint(['user_id'], ['profiles.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['event_id'], ['events.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id'),
    # A retried event can never create a second alert.
    sa.UniqueConstraint('event_id', name='uq_notifications_event')
    )
    op.create_index('ix_notifications_user_time', 'notifications', ['user_id', 'created_at'])
    # For the unread count in the menu.
    op.create_index('ix_notifications_unread', 'notifications', ['user_id'],
                    postgresql_where=sa.text('read_at is null'))

    # No row, or a type or camera that is missing in it, means: alerts are on.
    op.create_table('notification_settings',
    sa.Column('user_id', sa.UUID(), nullable=False),
    sa.Column('by_type', postgresql.JSONB(), nullable=False),
    sa.Column('by_camera', postgresql.JSONB(), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint("jsonb_typeof(by_type) = 'object' and jsonb_typeof(by_camera) = 'object'", name='are_objects'),
    sa.ForeignKeyConstraint(['user_id'], ['profiles.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('user_id')
    )

    # When the last alert was made, per camera and event type.
    op.create_table('alert_cooldowns',
    sa.Column('camera_id', sa.UUID(), nullable=False),
    sa.Column('event_type', sa.String(length=20), nullable=False),
    sa.Column('last_alert_at', sa.DateTime(timezone=True), nullable=False),
    sa.CheckConstraint(
        "event_type in ('person','zone_entry','line_crossing','loitering','face_obscured','fire_smoke')",
        name='event_type_valid'),
    sa.ForeignKeyConstraint(['camera_id'], ['cameras.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('camera_id', 'event_type')
    )

    # Same as in 0001: Row Level Security on, no policies, nothing for the Supabase Data API roles.
    for table in TABLES:
        op.execute(f'ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY')
    op.execute(
        """
        DO $$
        DECLARE r text;
        BEGIN
          FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
              EXECUTE format('REVOKE ALL ON TABLE public.incidents, public.incident_events, public.incident_notes, '
                             'public.incident_activity, public.notifications, public.notification_settings, '
                             'public.alert_cooldowns FROM %I', r);
              EXECUTE format('REVOKE ALL ON SEQUENCE public.incidents_id_seq, public.incident_notes_id_seq, '
                             'public.incident_activity_id_seq FROM %I', r);
            END IF;
          END LOOP;
        END $$;
        """
    )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
