"""Database tables (public schema). Changes go through Alembic migrations.

Users live in Supabase Auth (auth.users); `profiles.id` is the same id.
Secrets are never stored in plain text:
- camera RTSP URL / username / password: Fernet-encrypted (CAMERA_CREDENTIALS_KEY);
- Supabase session tokens kept for 2FA steps: Fernet-encrypted (SESSION_ENCRYPTION_KEY);
- our own session, link, stream and machine tokens: only their SHA-256 hash.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Identity,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    false,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app import clock


class Base(DeclarativeBase):
    pass


def _uuid() -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


def _ts(nullable: bool = False) -> Mapped[Any]:
    return mapped_column(DateTime(timezone=True), nullable=nullable, default=None if nullable else clock.now)


class Profile(Base):
    """One row per Supabase Auth user (same id)."""

    __tablename__ = "profiles"
    __table_args__ = (
        CheckConstraint("role in ('Administrator','Homeowner')", name="role_valid"),
        CheckConstraint("status in ('invited','active','deactivated')", name="status_valid"),
        CheckConstraint("email = lower(email)", name="email_lowercase"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    role: Mapped[str] = mapped_column(String(20))
    full_name: Mapped[str] = mapped_column(String(100))
    email: Mapped[str] = mapped_column(String(254), unique=True)
    phone: Mapped[str] = mapped_column(String(25), default="")
    status: Mapped[str] = mapped_column(String(20), default="invited")
    password_set_at: Mapped[datetime | None] = _ts(nullable=True)
    totp_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    # Supabase MFA factor ids (verified one, and one waiting for its first code).
    totp_factor_id: Mapped[str | None] = mapped_column(String(64), default=None)
    totp_pending_factor_id: Mapped[str | None] = mapped_column(String(64), default=None)
    failed_login_count: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = _ts(nullable=True)
    created_at: Mapped[datetime] = _ts()
    updated_at: Mapped[datetime] = _ts()

    preferences: Mapped["UserPreferences"] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan", lazy="joined"
    )


class UserPreferences(Base):
    """LM-06: settings that follow the user across logins and devices."""

    __tablename__ = "user_preferences"
    __table_args__ = (CheckConstraint("live_layout in ('1x1','2x2')", name="live_layout_valid"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    live_layout: Mapped[str] = mapped_column(String(3), default="2x2")
    user: Mapped[Profile] = relationship(back_populates="preferences")


class UserSession(Base):
    """A signed-in browser: 15-minute access token + 7-day refresh token (hashes only)."""

    __tablename__ = "user_sessions"

    id: Mapped[uuid.UUID] = _uuid()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    access_token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    refresh_token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    access_expires_at: Mapped[datetime] = _ts()
    refresh_expires_at: Mapped[datetime] = _ts()
    # The matching Supabase session (needed for 2FA setup), encrypted.
    supabase_access_enc: Mapped[bytes | None] = mapped_column(LargeBinary, default=None)
    supabase_refresh_enc: Mapped[bytes | None] = mapped_column(LargeBinary, default=None)
    supabase_expires_at: Mapped[datetime | None] = _ts(nullable=True)
    created_at: Mapped[datetime] = _ts()


class MfaChallenge(Base):
    """Login step 2 (UP-10): password was right, waiting for the 2FA code. 5 minutes."""

    __tablename__ = "mfa_challenges"

    id: Mapped[uuid.UUID] = _uuid()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    factor_id: Mapped[str] = mapped_column(String(64))
    supabase_access_enc: Mapped[bytes] = mapped_column(LargeBinary)
    supabase_refresh_enc: Mapped[bytes] = mapped_column(LargeBinary)
    expires_at: Mapped[datetime] = _ts()


class PasswordLink(Base):
    """UP-02 / UP-07 set-password and reset links: single use, 15 minutes."""

    __tablename__ = "password_links"
    __table_args__ = (CheckConstraint("purpose in ('set','reset')", name="purpose_valid"),)

    id: Mapped[uuid.UUID] = _uuid()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    purpose: Mapped[str] = mapped_column(String(10))
    # Supabase verification type for the token ("invite" or "recovery").
    supabase_type: Mapped[str] = mapped_column(String(20))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    # Asked for with "Forgot password": these rows are what its limits count (see mailer.py).
    from_forgot: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    expires_at: Mapped[datetime] = _ts()
    used_at: Mapped[datetime | None] = _ts(nullable=True)
    created_at: Mapped[datetime] = _ts()


class OutboxEmail(Base):
    """Captured outgoing email. Used only with EMAIL_MODE=outbox; with smtp nothing is stored here."""

    __tablename__ = "outbox_emails"

    id: Mapped[uuid.UUID] = _uuid()
    to_email: Mapped[str] = mapped_column(String(254))
    subject: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text)
    link: Mapped[str] = mapped_column(Text)
    sent_at: Mapped[datetime] = _ts()


class LoginAttempt(Base):
    """Every sign-in attempt (UP-08). The lock itself is on the profile."""

    __tablename__ = "login_attempts"

    id: Mapped[uuid.UUID] = _uuid()
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("profiles.id", ondelete="CASCADE"), default=None, index=True
    )
    email: Mapped[str] = mapped_column(String(254))
    step: Mapped[str] = mapped_column(String(10))  # "password" or "totp"
    success: Mapped[bool] = mapped_column(Boolean)
    reason: Mapped[str] = mapped_column(String(40), default="")
    ip: Mapped[str] = mapped_column(String(64), default="")
    at: Mapped[datetime] = _ts()


class AuditEntry(Base):
    __tablename__ = "audit_log"

    id: Mapped[uuid.UUID] = _uuid()
    at: Mapped[datetime] = _ts()
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("profiles.id", ondelete="SET NULL"), default=None
    )
    actor_name: Mapped[str] = mapped_column(String(100))
    action: Mapped[str] = mapped_column(String(40))
    target_type: Mapped[str] = mapped_column(String(20))
    target_id: Mapped[str | None] = mapped_column(String(64), default=None, index=True)
    target_label: Mapped[str] = mapped_column(String(400))
    details: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)


class PlatformSettings(Base):
    """UP-06: a single row (id = 1). Ranges are also enforced by the database."""

    __tablename__ = "platform_settings"
    __table_args__ = (
        CheckConstraint("id = 1", name="single_row"),
        CheckConstraint("retention_days between 7 and 90", name="retention_range"),
        CheckConstraint("session_idle_timeout_minutes between 15 and 120", name="idle_range"),
        CheckConstraint("alert_cooldown_minutes between 1 and 30", name="cooldown_range"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    retention_days: Mapped[int] = mapped_column(Integer, default=30)
    session_idle_timeout_minutes: Mapped[int] = mapped_column(Integer, default=30)
    alert_cooldown_minutes: Mapped[int] = mapped_column(Integer, default=5)
    updated_at: Mapped[datetime] = _ts()
    updated_by: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("profiles.id", ondelete="SET NULL"), default=None
    )


class Property(Base):
    __tablename__ = "properties"

    id: Mapped[uuid.UUID] = _uuid()
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    address: Mapped[str] = mapped_column(String(200))
    city: Mapped[str] = mapped_column(String(60))
    created_at: Mapped[datetime] = _ts()
    updated_at: Mapped[datetime] = _ts()


class Camera(Base):
    __tablename__ = "cameras"
    __table_args__ = (
        CheckConstraint("status in ('online','offline','error')", name="status_valid"),
        CheckConstraint(
            "error_reason is null or error_reason in ('no_response','wrong_password')",
            name="error_reason_valid",
        ),
    )

    id: Mapped[uuid.UUID] = _uuid()
    property_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("properties.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(60))
    location_label: Mapped[str | None] = mapped_column(String(40), default=None)
    # Reported by the on-premises machine (CM-04, CM-10).
    status: Mapped[str] = mapped_column(String(10), default="offline")
    # Last time video was received.
    last_seen_at: Mapped[datetime | None] = _ts(nullable=True)
    # Last time a machine reported anything about this camera. Status and reason are only valid
    # for a short time after it: read them with cameras.current_status(), never directly.
    last_report_at: Mapped[datetime | None] = _ts(nullable=True)
    error_reason: Mapped[str | None] = mapped_column(String(20), default=None)
    # What the camera sends instead of H.264, e.g. "H.265". Then the status is "error" without a reason.
    unsupported_codec: Mapped[str | None] = mapped_column(String(20), default=None)
    privacy_mode: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = _ts()
    updated_at: Mapped[datetime] = _ts()

    property: Mapped[Property] = relationship(lazy="joined")
    credentials: Mapped["CameraCredentials | None"] = relationship(
        cascade="all, delete-orphan", uselist=False, lazy="joined"
    )
    ai: Mapped["AiSettings"] = relationship(cascade="all, delete-orphan", uselist=False, lazy="joined")


class CameraCredentials(Base):
    """CM-01: encrypted with Fernet. Never returned by any endpoint for web or mobile."""

    __tablename__ = "camera_credentials"

    camera_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cameras.id", ondelete="CASCADE"), primary_key=True)
    rtsp_url_enc: Mapped[bytes] = mapped_column(LargeBinary)
    username_enc: Mapped[bytes] = mapped_column(LargeBinary)
    password_enc: Mapped[bytes] = mapped_column(LargeBinary)
    updated_at: Mapped[datetime] = _ts()


class AiSettings(Base):
    """CM-05: the four AI switches (entry and suspicious activity need person tracking), and
    PD-04 / SA-08: sensitivity and the face-obscured indicator."""

    __tablename__ = "ai_settings"
    __table_args__ = (
        CheckConstraint(
            "person_tracking or (not unauthorized_entry and not suspicious_activity)",
            name="needs_person_tracking",
        ),
        CheckConstraint("sensitivity in ('low','medium','high')", name="sensitivity_valid"),
    )

    camera_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cameras.id", ondelete="CASCADE"), primary_key=True)
    person_tracking: Mapped[bool] = mapped_column(Boolean, default=True)
    unauthorized_entry: Mapped[bool] = mapped_column(Boolean, default=True)
    suspicious_activity: Mapped[bool] = mapped_column(Boolean, default=True)
    fire_smoke: Mapped[bool] = mapped_column(Boolean, default=True)
    sensitivity: Mapped[str] = mapped_column(String(10), default="medium", server_default="medium")
    face_obscured: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())


class Zone(Base):
    """An area or boundary line drawn on one camera's image. Points are fractions (0-1) of the image."""

    __tablename__ = "zones"
    __table_args__ = (
        CheckConstraint("kind in ('restricted','line','loitering','exclusion')", name="kind_valid"),
        CheckConstraint(
            "case when kind = 'line' then direction is not null and direction in ('in','out','both') "
            "else direction is null end", name="direction_valid"),
        CheckConstraint(
            "case when kind = 'line' then jsonb_array_length(points) = 2 "
            "else jsonb_array_length(points) between 3 and 20 end", name="points_count_valid"),
        # Two requests at the same moment cannot both save the same name.
        Index("uq_zones_camera_name", "camera_id", text("lower(name)"), unique=True),
    )

    id: Mapped[uuid.UUID] = _uuid()
    camera_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cameras.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(60))
    kind: Mapped[str] = mapped_column(String(20))
    points: Mapped[list[list[float]]] = mapped_column(JSONB)
    direction: Mapped[str | None] = mapped_column(String(10), default=None)
    created_at: Mapped[datetime] = _ts()
    updated_at: Mapped[datetime] = _ts()


class CameraJob(Base):
    """CM-03 connection test or CM-06 connection change, done by the on-premises machine."""

    __tablename__ = "camera_jobs"
    __table_args__ = (
        CheckConstraint("kind in ('test','connection_change')", name="kind_valid"),
        CheckConstraint("status in ('pending','success','failed')", name="status_valid"),
    )

    id: Mapped[uuid.UUID] = _uuid()
    camera_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cameras.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(10), default="pending")
    message: Mapped[str] = mapped_column(String(300), default="")
    # CM-06 only: the new details, encrypted, deleted once the test is done.
    candidate_rtsp_url_enc: Mapped[bytes | None] = mapped_column(LargeBinary, default=None)
    candidate_username_enc: Mapped[bytes | None] = mapped_column(LargeBinary, default=None)
    candidate_password_enc: Mapped[bytes | None] = mapped_column(LargeBinary, default=None)
    requested_at: Mapped[datetime] = _ts()
    completed_at: Mapped[datetime | None] = _ts(nullable=True)


class StreamToken(Base):
    """LM-04: 5-minute live-view token for one camera and one viewer."""

    __tablename__ = "stream_tokens"

    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    camera_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cameras.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    # The token ends with this sign-in (sign-out deletes the row, and this one with it).
    session_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("user_sessions.id", ondelete="CASCADE"), index=True, default=None
    )
    expires_at: Mapped[datetime] = _ts()


class OnPremMachine(Base):
    """The on-premises machine of one property. Signs its calls with a token (hash stored)."""

    __tablename__ = "onprem_machines"

    id: Mapped[uuid.UUID] = _uuid()
    property_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("properties.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(60))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    last_seen_at: Mapped[datetime | None] = _ts(nullable=True)
    # What the machine says it runs. NULL: it never said.
    software_version: Mapped[str | None] = mapped_column(String(40), default=None)
    # Where browsers get live video, e.g. "https://home.example.ts.net". NULL: not in its last status report.
    viewing_url: Mapped[str | None] = mapped_column(String(200), default=None)
    created_at: Mapped[datetime] = _ts()


class EvidenceFile(Base):
    """A snapshot or short clip in the private Storage bucket; events point to it."""

    __tablename__ = "evidence_files"
    __table_args__ = (CheckConstraint("kind in ('snapshot','clip')", name="kind_valid"),)

    id: Mapped[uuid.UUID] = _uuid()
    camera_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cameras.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(10))
    storage_path: Mapped[str] = mapped_column(String(300), unique=True)
    content_type: Mapped[str] = mapped_column(String(40))
    captured_at: Mapped[datetime] = _ts()


class CleanupRun(Base):
    """One finished run of the daily evidence cleanup, also when it failed."""

    __tablename__ = "cleanup_runs"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    started_at: Mapped[datetime] = _ts()
    finished_at: Mapped[datetime] = _ts()
    ok: Mapped[bool] = mapped_column(Boolean)
    files_deleted: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class Event(Base):
    """Something the AI on the on-premises machine flagged as potential; the Homeowner reviews it.

    It stays after its camera, zone or evidence file is deleted: the link becomes NULL, the saved
    names stay. `evidence_kind` without `evidence_id` means that the file was deleted."""

    __tablename__ = "events"
    __table_args__ = (
        CheckConstraint(
            "type in ('person','zone_entry','line_crossing','loitering','face_obscured','fire_smoke')",
            name="type_valid"),
        CheckConstraint("confidence between 0 and 1", name="confidence_range"),
        CheckConstraint(
            "case when type in ('zone_entry','line_crossing','loitering') then zone_name is not null "
            "else zone_name is null and zone_id is null end", name="zone_matches_type"),
        CheckConstraint(
            "case when type = 'loitering' then loitering_seconds is not null and loitering_seconds >= 60 "
            "else loitering_seconds is null end", name="loitering_seconds_valid"),
        CheckConstraint(
            "case when evidence_kind is null then evidence_id is null and clip_seconds is null "
            "when evidence_kind = 'clip' then clip_seconds is not null and clip_seconds > 0 "
            "else evidence_kind = 'snapshot' and clip_seconds is null end", name="evidence_valid"),
        CheckConstraint("review_status in ('unreviewed','confirmed','false_alarm')", name="review_status_valid"),
        CheckConstraint(
            "(review_status = 'unreviewed') = (reviewed_at is null) "
            "and (review_status = 'false_alarm') = (review_reason is not null)", name="review_complete"),
        UniqueConstraint("property_id", "machine_event_id", name="uq_events_machine_event"),
        Index("ix_events_property_time", "property_id", "occurred_at"),
    )

    # Shown as "EVT-1001". Numbered by a database sequence.
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True, start=1001), primary_key=True)
    property_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("properties.id", ondelete="CASCADE"))
    machine_event_id: Mapped[uuid.UUID] = mapped_column()
    type: Mapped[str] = mapped_column(String(20))
    camera_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("cameras.id", ondelete="SET NULL"), index=True, default=None)
    camera_name: Mapped[str] = mapped_column(String(60))
    zone_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("zones.id", ondelete="SET NULL"), index=True, default=None)
    zone_name: Mapped[str | None] = mapped_column(String(60), default=None)
    occurred_at: Mapped[datetime] = _ts()
    received_at: Mapped[datetime] = _ts()
    confidence: Mapped[float] = mapped_column(Float)
    loitering_seconds: Mapped[int | None] = mapped_column(Integer, default=None)
    evidence_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("evidence_files.id", ondelete="SET NULL"), index=True, default=None)
    evidence_kind: Mapped[str | None] = mapped_column(String(10), default=None)
    clip_seconds: Mapped[int | None] = mapped_column(Integer, default=None)
    simulated: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    review_status: Mapped[str] = mapped_column(String(12), default="unreviewed", server_default="unreviewed")
    review_reason: Mapped[str | None] = mapped_column(String(60), default=None)
    review_note: Mapped[str | None] = mapped_column(String(500), default=None)
    reviewed_at: Mapped[datetime | None] = _ts(nullable=True)

    property: Mapped[Property] = relationship(lazy="joined")

    incident_link: Mapped["IncidentEvent | None"] = relationship(viewonly=True, uselist=False)
    evidence: Mapped[EvidenceFile | None] = relationship(viewonly=True)


class IncidentEvent(Base):
    """Which incident an event belongs to. The event is the key, so it can only be in one."""

    __tablename__ = "incident_events"

    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), primary_key=True)
    incident_id: Mapped[int] = mapped_column(ForeignKey("incidents.id", ondelete="CASCADE"), index=True)


class IncidentNote(Base):
    __tablename__ = "incident_notes"

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    incident_id: Mapped[int] = mapped_column(ForeignKey("incidents.id", ondelete="CASCADE"), index=True)
    at: Mapped[datetime] = _ts()
    by_name: Mapped[str] = mapped_column(String(100))
    text: Mapped[str] = mapped_column(String(1000))


class IncidentActivity(Base):
    """The history of an incident. Rows are only added, never changed."""

    __tablename__ = "incident_activity"
    __table_args__ = (
        CheckConstraint("kind in ('created','status','escalated','reopened','note')", name="kind_valid"),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    incident_id: Mapped[int] = mapped_column(ForeignKey("incidents.id", ondelete="CASCADE"), index=True)
    at: Mapped[datetime] = _ts()
    by_name: Mapped[str] = mapped_column(String(100))
    kind: Mapped[str] = mapped_column(String(10))
    text: Mapped[str] = mapped_column(String(300))


class Incident(Base):
    """A follow-up that the Homeowner started from an event."""

    __tablename__ = "incidents"
    __table_args__ = (
        CheckConstraint("status in ('open','under_review','closed')", name="status_valid"),
        CheckConstraint("severity in ('low','medium','critical')", name="severity_valid"),
        Index("ix_incidents_property_time", "property_id", "created_at"),
    )

    # Shown as "INC-1001". Numbered by a database sequence.
    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True, start=1001), primary_key=True)
    property_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("properties.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(String(12), default="open", server_default="open")
    severity: Mapped[str] = mapped_column(String(10))
    camera_name: Mapped[str] = mapped_column(String(60))
    created_at: Mapped[datetime] = _ts()
    updated_at: Mapped[datetime] = _ts()

    links: Mapped[list[IncidentEvent]] = relationship(viewonly=True, order_by=IncidentEvent.event_id)
    # Newest first.
    notes: Mapped[list[IncidentNote]] = relationship(viewonly=True, order_by=IncidentNote.id.desc())
    activity: Mapped[list[IncidentActivity]] = relationship(viewonly=True, order_by=IncidentActivity.id.desc())


class Notification(Base):
    """An in-app alert about one event. The event holds the type, camera, real time and "simulated"."""

    __tablename__ = "notifications"
    __table_args__ = (
        UniqueConstraint("event_id", name="uq_notifications_event"),
        Index("ix_notifications_user_time", "user_id", "created_at"),
        Index("ix_notifications_unread", "user_id", postgresql_where=text("read_at is null")),
    )

    id: Mapped[uuid.UUID] = _uuid()
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"))
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = _ts()
    read_at: Mapped[datetime | None] = _ts(nullable=True)

    event: Mapped[Event] = relationship(lazy="joined", innerjoin=True)


class NotificationSettings(Base):
    """Which alerts a user wants. No row, or a missing type or camera, means: on."""

    __tablename__ = "notification_settings"
    __table_args__ = (
        CheckConstraint("jsonb_typeof(by_type) = 'object' and jsonb_typeof(by_camera) = 'object'", name="are_objects"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), primary_key=True)
    by_type: Mapped[dict[str, bool]] = mapped_column(JSONB)
    by_camera: Mapped[dict[str, bool]] = mapped_column(JSONB)
    updated_at: Mapped[datetime] = _ts()


class AlertCooldown(Base):
    """When the last alert was made for a camera and event type, by the server's clock."""

    __tablename__ = "alert_cooldowns"
    __table_args__ = (
        CheckConstraint(
            "event_type in ('person','zone_entry','line_crossing','loitering','face_obscured','fire_smoke')",
            name="event_type_valid"),
    )

    camera_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cameras.id", ondelete="CASCADE"), primary_key=True)
    event_type: Mapped[str] = mapped_column(String(20), primary_key=True)
    last_alert_at: Mapped[datetime] = _ts()
