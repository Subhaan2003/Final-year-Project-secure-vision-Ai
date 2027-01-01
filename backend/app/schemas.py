"""Request and response models. They mirror web/src/lib/api/types.ts and the
web's validation messages (web/src/lib/validation/*), so both modes behave the same.

Security rule: no response model contains an RTSP URL or camera credentials.
"""

import re
import uuid
from typing import Annotated, Any, Literal, get_args
from urllib.parse import urlsplit

from email_validator import EmailNotValidError, validate_email
from pydantic import AfterValidator, AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, StrictBool

# ---------------------------------------------------------------------------
# Field rules (same messages as the web forms)
# ---------------------------------------------------------------------------


def _text(value: Any) -> str:
    if not isinstance(value, str):
        raise ValueError("Enter text.")
    return value


def _length(value: str, low: int, high: int, short: str, long: str | None = None) -> str:
    if len(value) < low:
        raise ValueError(short)
    if len(value) > high:
        raise ValueError(long or f"Use at most {high} characters.")
    return value


def full_name(value: Any) -> str:
    return _length(_text(value).strip(), 2, 100, "Enter the full name (at least 2 characters).")


def email(value: Any) -> str:
    v = _text(value).strip()
    if not v:
        raise ValueError("Enter an email address.")
    if len(v) > 254:
        raise ValueError("Use at most 254 characters.")
    try:
        validate_email(v, check_deliverability=False)
    except EmailNotValidError as exc:
        raise ValueError("Enter a valid email address.") from exc
    return v.lower()


_PHONE = re.compile(r"^\+?[0-9][0-9\s-]{6,19}$")


def phone(value: Any) -> str:
    v = _text(value).strip()
    if not v:
        raise ValueError("Enter a phone number.")
    if not _PHONE.match(v):
        raise ValueError("Enter a valid phone number, e.g. +92 300 1234567.")
    return v


def optional_phone(value: Any) -> str:
    v = _text(value).strip()
    return "" if v == "" else phone(v)


def password_problem(value: Any) -> str | None:
    """Password policy: 8-128 characters, at least one letter and one number."""
    if not isinstance(value, str) or len(value) < 8:
        return "Use at least 8 characters."
    if len(value) > 128:
        return "Use at most 128 characters."
    if not re.search(r"[A-Za-z]", value):
        return "Include at least one letter."
    if not re.search(r"\d", value):
        return "Include at least one number."
    return None


def property_name(value: Any) -> str:
    return _length(_text(value).strip(), 2, 100, "Enter a name (at least 2 characters), e.g. “Home”.")


def address(value: Any) -> str:
    return _length(_text(value).strip(), 5, 200, "Enter the street address.")


def city(value: Any) -> str:
    return _length(_text(value).strip(), 2, 60, "Enter the city.")


def camera_name(value: Any) -> str:
    return _length(
        _text(value).strip(), 2, 60, "Enter a camera name (at least 2 characters), e.g. “Front gate”."
    )


def location_label(value: Any) -> str:
    return _length(_text(value).strip(), 0, 40, "")


def rtsp_url(value: Any) -> str:
    v = _text(value).strip()
    if not v:
        raise ValueError("Enter the camera's RTSP address.")
    if len(v) > 500:
        raise ValueError("Use at most 500 characters.")
    try:
        parts = urlsplit(v)
        host = parts.hostname
        _ = parts.port  # raises on a bad port
    except ValueError as exc:
        raise ValueError("Enter a valid address, e.g. rtsp://<camera-ip>:554/stream1.") from exc
    if not parts.scheme or "://" not in v:
        raise ValueError("Enter a valid address, e.g. rtsp://<camera-ip>:554/stream1.")
    if parts.scheme.lower() not in ("rtsp", "rtsps"):
        raise ValueError("The address must start with rtsp:// or rtsps://.")
    if not host:
        raise ValueError("The address must include the camera's IP or host name.")
    if parts.username or parts.password:
        raise ValueError("Remove the username and password from the address and enter them in their own fields.")
    return v


def normalize_rtsp_url(value: str) -> str:
    """CM-08: canonical form for duplicate checks (same rules as the web's normalizeRtspUrl)."""
    parts = urlsplit(value.strip())
    scheme = parts.scheme.lower()
    port = parts.port or (322 if scheme == "rtsps" else 554)
    path = parts.path.rstrip("/") or "/"
    query = f"?{parts.query}" if parts.query else ""
    return f"{scheme}://{(parts.hostname or '').lower()}:{port}{path}{query}"


def camera_username(value: Any) -> str:
    return _length(_text(value).strip(), 1, 64, "Enter the camera's username.")


def camera_password(value: Any) -> str:
    return _length(_text(value), 1, 128, "Enter the camera's password.")


def chosen_property(value: Any) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Choose the property where this camera is installed.")
    return value.strip()


def zone_name(value: Any) -> str:
    return _length(_text(value).strip(), 1, 60, "Enter a name.", "Use 60 characters or fewer.")


def zone_points(value: Any) -> list[tuple[float, float]]:
    """Fractions of the camera image, so zones fit any resolution. How many are needed depends on the kind."""

    def inside(v: Any) -> bool:
        return isinstance(v, int | float) and not isinstance(v, bool) and 0 <= v <= 1

    if not isinstance(value, list) or not all(
        isinstance(p, list) and len(p) == 2 and all(inside(v) for v in p) for p in value
    ):
        raise ValueError("Draw the shape inside the camera image.")
    return [(float(x), float(y)) for x, y in value]


def _choice(message: str, *allowed: str) -> Any:
    def check(value: Any) -> str:
        if not isinstance(value, str) or value not in allowed:
            raise ValueError(message)
        return value

    return check


def _on_off(value: Any) -> bool:
    if not isinstance(value, bool):
        raise ValueError("Choose on or off.")
    return value


def _setting(low: int, high: int, unit: str) -> Any:
    message = f"Enter a whole number from {low} to {high} {unit}."

    def check(value: Any) -> int:
        if isinstance(value, bool):
            raise ValueError(message)
        try:
            number = float(value)
        except (TypeError, ValueError) as exc:
            raise ValueError(message) from exc
        if not number.is_integer() or not low <= number <= high:
            raise ValueError(message)
        return int(number)

    return check


FullName = Annotated[str, BeforeValidator(full_name)]
Email = Annotated[str, BeforeValidator(email)]
Phone = Annotated[str, BeforeValidator(phone)]
PropertyName = Annotated[str, BeforeValidator(property_name)]
Address = Annotated[str, BeforeValidator(address)]
City = Annotated[str, BeforeValidator(city)]
CameraName = Annotated[str, BeforeValidator(camera_name)]
LocationLabel = Annotated[str, BeforeValidator(location_label)]
RtspUrl = Annotated[str, BeforeValidator(rtsp_url)]
CameraUsername = Annotated[str, BeforeValidator(camera_username)]
CameraPassword = Annotated[str, BeforeValidator(camera_password)]


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ---------------------------------------------------------------------------
# Users and auth
# ---------------------------------------------------------------------------

Role = Literal["Administrator", "Homeowner"]
AccountStatus = Literal["invited", "active", "deactivated"]


class User(BaseModel):
    id: str
    role: Role
    full_name: str
    email: str
    phone: str
    status: AccountStatus
    totp_enabled: bool
    created_at: str


class Homeowner(User):
    locked_until: str | None


class Preferences(BaseModel):
    live_layout: Literal["1x1", "2x2"]


class MeResponse(BaseModel):
    user: User
    preferences: Preferences
    session_idle_timeout_minutes: int


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"  # noqa: S105
    expires_in: int


class LoginOk(TokenResponse):
    status: Literal["ok"] = "ok"
    user: User


class LoginTotpRequired(BaseModel):
    status: Literal["totp_required"] = "totp_required"
    mfa_token: str


class LoginRequest(BaseModel):
    email: str = ""
    password: str = ""


class TotpLoginRequest(BaseModel):
    mfa_token: str = ""
    code: str = ""


class ForgotPasswordRequest(BaseModel):
    email: str = ""


class TokenRequest(BaseModel):
    token: str = ""


class ResetPasswordRequest(BaseModel):
    token: str = ""
    new_password: Any = None


class PasswordTokenInfo(BaseModel):
    purpose: Literal["reset", "set"]
    email: str


class ChangePasswordRequest(BaseModel):
    current_password: Any = None
    new_password: Any = None


class TotpSetupResponse(BaseModel):
    secret: str
    otpauth_uri: str


class TotpCodeRequest(BaseModel):
    code: str = ""


class DisableTotpRequest(BaseModel):
    password: str = ""
    code: str = ""


class PreferencesRequest(BaseModel):
    live_layout: Any = None


# ---------------------------------------------------------------------------
# Administrator: Homeowners, audit log, settings
# ---------------------------------------------------------------------------


class CreateHomeownerRequest(BaseModel):
    full_name: FullName
    email: Email
    phone: Phone


class UpdateHomeownerRequest(BaseModel):
    full_name: FullName | None = None
    email: Email | None = None
    phone: Phone | None = None


class AuditEntryOut(BaseModel):
    id: str
    at: str
    actor_id: str
    actor_name: str
    action: str
    target_type: Literal["user", "settings", "camera"]
    target_id: str | None
    target_label: str
    details: dict[str, Any]


class HomeownerPage(BaseModel):
    items: list[Homeowner]
    total: int
    page: int
    page_size: int


class AuditPage(BaseModel):
    items: list[AuditEntryOut]
    total: int
    page: int
    page_size: int


class PlatformSettingsOut(BaseModel):
    retention_days: int
    session_idle_timeout_minutes: int
    alert_cooldown_minutes: int
    updated_at: str
    updated_by_name: str | None


class UpdateSettingsRequest(Strict):
    retention_days: Annotated[int, BeforeValidator(_setting(7, 90, "days"))] | None = None
    session_idle_timeout_minutes: Annotated[int, BeforeValidator(_setting(15, 120, "minutes"))] | None = None
    alert_cooldown_minutes: Annotated[int, BeforeValidator(_setting(1, 30, "minutes"))] | None = None


# ---------------------------------------------------------------------------
# Properties and cameras
# ---------------------------------------------------------------------------


class PropertyOut(BaseModel):
    id: str
    name: str
    address: str
    city: str
    created_at: str
    updated_at: str


class PropertyList(BaseModel):
    items: list[PropertyOut]


class PropertyRequest(Strict):
    name: PropertyName
    address: Address
    city: City


class PropertyPatch(Strict):
    name: PropertyName | None = None
    address: Address | None = None
    city: City | None = None


class AiFeatures(Strict):
    person_tracking: bool
    unauthorized_entry: bool
    suspicious_activity: bool
    fire_smoke: bool


Sensitivity = Literal["low", "medium", "high"]


class AiSettingsRequest(Strict):
    sensitivity: Annotated[Sensitivity, BeforeValidator(
        _choice("Choose Low, Medium or High.", "low", "medium", "high"))]
    face_obscured: Annotated[bool, BeforeValidator(_on_off)]


class Pipeline(BaseModel):
    """PD-06. Only a machine's own AI report may ever say "running"; none exists yet."""

    status: Literal["not_set_up", "stopped"]
    message: str
    since: str | None


class AiSettingsOut(BaseModel):
    camera_id: str
    sensitivity: Sensitivity
    face_obscured: bool
    pipeline: Pipeline


ZoneKind = Literal["restricted", "line", "loitering", "exclusion"]
LineDirection = Literal["in", "out", "both"]
Points = Annotated[list[tuple[float, float]], BeforeValidator(zone_points)]


class ZoneOut(BaseModel):
    id: str
    camera_id: str
    name: str
    kind: ZoneKind
    points: list[tuple[float, float]]
    direction: LineDirection | None
    created_at: str
    updated_at: str


class ZoneList(BaseModel):
    items: list[ZoneOut]


class ZoneFields(Strict):
    name: Annotated[str, BeforeValidator(zone_name)]
    kind: Annotated[ZoneKind, BeforeValidator(
        _choice("Choose a type.", "restricted", "line", "loitering", "exclusion"))]
    points: Points
    # "in", "out" or "both"; used and checked for lines only.
    direction: str | None = None


class CreateZoneRequest(ZoneFields):
    camera_id: str


class CameraTestResult(BaseModel):
    status: Literal["pending", "success", "failed"]
    message: str
    requested_at: str
    completed_at: str | None


class ConnectionChange(BaseModel):
    status: Literal["pending", "applied", "rejected"]
    message: str
    requested_at: str
    completed_at: str | None


class CameraOut(BaseModel):
    """What web and mobile receive. Deliberately has no rtsp_url, username or password."""

    id: str
    property_id: str
    property_name: str
    name: str
    location_label: str | None
    has_credentials: bool
    status: Literal["online", "offline", "error"]
    last_seen_at: str | None
    # machine_offline: reports stopped. waiting_for_machine: this camera was never checked.
    error_reason: Literal["no_response", "wrong_password", "machine_offline", "waiting_for_machine"] | None
    # The camera answers but sends this video format (e.g. "H.265") instead of H.264. Kept apart from
    # error_reason, because released mobile apps know only the four reasons above.
    unsupported_codec: str | None
    last_test: CameraTestResult | None
    ai_features: AiFeatures
    privacy_mode: bool
    ai_active: bool
    connection_change: ConnectionChange | None
    created_at: str
    updated_at: str


class CameraList(BaseModel):
    items: list[CameraOut]


class CreateCameraRequest(Strict):
    property_id: Annotated[str, BeforeValidator(chosen_property)]
    name: CameraName
    location_label: LocationLabel | None = None
    rtsp_url: RtspUrl
    username: CameraUsername
    password: CameraPassword


class UpdateCameraRequest(Strict):
    name: CameraName | None = None
    location_label: LocationLabel | None = None
    property_id: str | None = None


class ConnectionChangeRequest(Strict):
    rtsp_url: RtspUrl
    username: CameraUsername
    password: CameraPassword


class PrivacyRequest(BaseModel):
    enabled: Any = None


# ---------------------------------------------------------------------------
# Events and their review
# ---------------------------------------------------------------------------

EventType = Literal["person", "zone_entry", "line_crossing", "loitering", "face_obscured", "fire_smoke"]
EVENT_TYPES: tuple[EventType, ...] = get_args(EventType)


class NoMedia(BaseModel):
    """The machine sent no snapshot or clip with this event."""

    kind: Literal["none"] = "none"


class SnapshotMedia(BaseModel):
    kind: Literal["snapshot"] = "snapshot"
    # null: the file was deleted (retention period, or its camera was removed).
    evidence_id: str | None


class ClipMedia(BaseModel):
    kind: Literal["clip"] = "clip"
    seconds: int
    evidence_id: str | None


class EventReview(BaseModel):
    status: Literal["unreviewed", "confirmed", "false_alarm"]
    reason: str | None
    note: str | None
    reviewed_at: str | None


class EventOut(BaseModel):
    id: str
    type: EventType
    # null: the camera was removed. Its name, and the zone's, are the ones at the time of the event.
    camera_id: str | None
    camera_name: str
    property_name: str
    zone_id: str | None
    zone_name: str | None
    occurred_at: str
    confidence: float
    loitering_seconds: int | None
    media: Annotated[NoMedia | SnapshotMedia | ClipMedia, Field(discriminator="kind")]
    review: EventReview
    incident_id: str | None
    simulated: bool
    # The daily cleanup deletes the snapshot or clip after this time. null: there is none (any more).
    evidence_delete_at: str | None


class EventPage(BaseModel):
    items: list[EventOut]
    total: int
    # How many of `total` are test data from the simulator.
    simulated: int
    page: int
    page_size: int


def review_note(value: Any) -> str:
    return _length(_text(value).strip(), 0, 500, "", "Use 500 characters or fewer.")


class ReviewRequest(Strict):
    status: Annotated[Literal["confirmed", "false_alarm"], BeforeValidator(
        _choice("Choose confirm or false alarm.", "confirmed", "false_alarm"))]
    # Checked for false alarms only; the allowed reasons depend on the event type.
    reason: str | None = None
    note: Annotated[str, BeforeValidator(review_note)] = ""


# ---------------------------------------------------------------------------
# Incidents
# ---------------------------------------------------------------------------

IncidentStatus = Literal["open", "under_review", "closed"]
Severity = Literal["low", "medium", "critical"]


class IncidentNoteOut(BaseModel):
    id: str
    text: str
    by: str
    at: str


class IncidentActivityOut(BaseModel):
    at: str
    by: str
    kind: Literal["created", "status", "escalated", "reopened", "note"]
    text: str


class IncidentOut(BaseModel):
    id: str
    title: str
    status: IncidentStatus
    severity: Severity
    camera_name: str
    event_ids: list[str]
    # Both newest first.
    notes: list[IncidentNoteOut]
    activity: list[IncidentActivityOut]
    created_at: str
    updated_at: str


class IncidentList(BaseModel):
    items: list[IncidentOut]


def incident_title(value: Any) -> str:
    return _length(_text(value).strip(), 3, 80, "Use 3 to 80 characters.", "Use 3 to 80 characters.")


def note_text(value: Any) -> str:
    return _length(_text(value).strip(), 1, 1000, "Write a note.", "Use 1000 characters or fewer.")


class CreateIncidentRequest(Strict):
    title: Annotated[str, BeforeValidator(incident_title)]
    severity: Annotated[Severity, BeforeValidator(_choice("Choose a severity.", "low", "medium", "critical"))]
    event_id: str


class IncidentStatusRequest(Strict):
    status: Annotated[IncidentStatus, BeforeValidator(
        _choice("Choose a status.", "open", "under_review", "closed"))]
    # Needed only to reopen a closed incident.
    reason: str = ""


class EscalateRequest(Strict):
    reason: str = ""


class NoteRequest(Strict):
    text: Annotated[str, BeforeValidator(note_text)]


# ---------------------------------------------------------------------------
# Notifications (in-app only)
# ---------------------------------------------------------------------------


class NotificationOut(BaseModel):
    id: str
    event_id: str
    event_type: EventType
    camera_name: str
    title: str
    # When it really happened. `created_at` is when the server received it, which can be much later.
    occurred_at: str
    created_at: str
    simulated: bool
    read: bool


class NotificationPage(BaseModel):
    items: list[NotificationOut]
    total: int
    page: int
    page_size: int
    # All unread ones, whatever the filter.
    unread: int


class ReadRequest(Strict):
    read: StrictBool = True


class NotificationSettingsOut(BaseModel):
    by_type: dict[EventType, bool]
    # Camera id -> on/off. Cameras missing here are on.
    by_camera: dict[str, bool]
    # Set by the Administrator for the whole platform.
    cooldown_minutes: int


class NotificationSettingsRequest(Strict):
    by_type: dict[EventType, StrictBool]
    by_camera: dict[str, StrictBool]


# ---------------------------------------------------------------------------
# Analytics, evidence retention and system health
# ---------------------------------------------------------------------------


class AnalyticsDay(BaseModel):
    # A day in the time zone that was asked for (YYYY-MM-DD).
    date: str
    total: int
    simulated: int
    by_type: dict[EventType, int]


class AnalyticsCamera(BaseModel):
    # null: the camera was removed. Its events still count, under the name saved with them.
    camera_id: str | None
    camera_name: str
    property_name: str
    count: int


class AnalyticsReview(BaseModel):
    confirmed: int
    false_alarm: int
    unreviewed: int


class AnalyticsOut(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    time_zone: str
    # From the start of the first day up to the end of today (exclusive).
    from_: str = Field(alias="from")
    to: str
    total: int
    # How many of `total` are test data from the simulator.
    simulated: int
    days: list[AnalyticsDay]
    by_type: dict[EventType, int]
    by_camera: list[AnalyticsCamera]
    review: AnalyticsReview


class RetentionOut(BaseModel):
    retention_days: int
    total_items: int
    oldest_at: str | None
    # Reaches the end of the retention period within 7 days, or already did.
    expiring_soon: int


HealthState = Literal["healthy", "degraded", "down", "unknown"]


class DatabaseHealth(BaseModel):
    state: HealthState
    response_ms: float
    connections: int
    max_connections: int


class MachineHealth(BaseModel):
    id: str
    name: str
    owner_name: str
    property_name: str
    state: HealthState
    # null: it has never contacted the server.
    last_contact_at: str | None
    cameras_total: int
    cameras_online: int
    # null: the machine never reported it.
    software_version: str | None
    message: str | None


class CleanupHealth(BaseModel):
    state: HealthState
    # false: MAINTENANCE_TOKEN is not set.
    enabled: bool
    last_run_at: str | None
    last_success_at: str | None
    # By the last run.
    files_deleted: int | None
    message: str | None


class SystemHealthOut(BaseModel):
    checked_at: str
    api_version: str
    database: DatabaseHealth
    cleanup: CleanupHealth
    machines: list[MachineHealth]


class CleanupResponse(BaseModel):
    files_deleted: int


class StreamSession(BaseModel):
    """`gateway_url` is at the on-premises machine, never the camera's own address. With a `problem`
    there is no video now, and the token and the address are empty."""

    token: str
    expires_in: int
    expires_at: str
    gateway_url: str
    protocol: Literal["hls"] = "hls"
    # machine_offline: no machine of this property reported in the last 2 minutes.
    # no_video_address: a machine reports, but not where its video is.
    problem: Literal["machine_offline", "no_video_address"] | None = None


class Health(BaseModel):
    status: Literal["ok"] = "ok"


# ---------------------------------------------------------------------------
# On-premises machine (not used by web or mobile)
# ---------------------------------------------------------------------------

CameraHealth = Literal["ok", "no_response", "auth_failed"]
# Only together with the health "no_response": the camera answers, but its video is not H.264.
VideoCodec = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9 ._+/-]{0,19}$")]


class MachineZone(BaseModel):
    id: str
    name: str
    kind: ZoneKind
    points: list[tuple[float, float]]
    direction: LineDirection | None


class MachineCamera(BaseModel):
    """For the on-premises machine ONLY (authenticated with its machine token)."""

    id: str
    name: str
    privacy_mode: bool
    ai_features: AiFeatures
    sensitivity: Sensitivity
    face_obscured: bool
    zones: list[MachineZone]
    rtsp_url: str
    username: str
    password: str


class MachineCameraList(BaseModel):
    items: list[MachineCamera]
    # The only website that may play live video (the machine allows no other origin).
    web_origin: str


class MachineJob(BaseModel):
    id: str
    camera_id: str
    kind: Literal["test", "connection_change"]
    rtsp_url: str
    username: str
    password: str


class MachineJobList(BaseModel):
    items: list[MachineJob]


class JobResultRequest(BaseModel):
    health: CameraHealth
    unsupported_codec: VideoCodec | None = None


class StatusReport(BaseModel):
    camera_id: str
    health: CameraHealth
    unsupported_codec: VideoCodec | None = None


def video_address(value: str) -> str:
    """Only `https://name` with a real host name: no IP address, login, path or query."""
    if len(value) <= 200 and re.fullmatch(
            r"https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::[1-9][0-9]{1,4})?", value):
        return value
    raise ValueError("Send an https address with a host name only, e.g. https://home.example.ts.net.")


class StatusReportRequest(BaseModel):
    cameras: list[StatusReport]
    # Shown to Administrators on System health.
    software_version: Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$")] | None = None
    # Where browsers can get live video from this machine. Left out: nowhere at the moment.
    viewing_url: Annotated[str, AfterValidator(video_address)] | None = None


class StatusReportResponse(BaseModel):
    updated: int
    ignored: int


class StreamAccessRequest(Strict):
    token: Annotated[str, Field(max_length=200)]
    camera_id: str


class StreamAccess(BaseModel):
    """May this live-view token open this camera right now?"""

    allowed: bool
    reason: Literal["invalid", "privacy"] | None = None
    # Seconds, not a time: the clock of the machine may be wrong.
    expires_in: int = 0
    # The same for all tokens of one signed-in browser or phone, to count viewers.
    viewer: str | None = None


class UploadUrlRequest(BaseModel):
    camera_id: str
    kind: Literal["snapshot", "clip"]
    content_type: Literal["image/jpeg", "image/png", "video/mp4"]


class UploadUrlResponse(BaseModel):
    evidence_id: str
    path: str
    upload_url: str


class MachineEventRequest(Strict):
    """One detection. `event_id` is made by the machine and stays the same when it sends the event again."""

    event_id: uuid.UUID
    type: EventType
    camera_id: str
    # When it happened (with a time zone), not when it was sent.
    occurred_at: AwareDatetime
    confidence: Annotated[float, Field(ge=0, le=1, allow_inf_nan=False)]
    # Needed for zone_entry, line_crossing and loitering; not allowed for the others.
    zone_id: str | None = None
    # Needed for loitering; not allowed for the others.
    loitering_seconds: Annotated[int, Field(ge=60, le=86_400)] | None = None
    # From POST /machine/evidence/upload-url. `clip_seconds` is needed for clips only.
    evidence_id: str | None = None
    clip_seconds: Annotated[int, Field(ge=1, le=300)] | None = None
    # Test data from the simulator. The web app labels it.
    simulated: bool = False


class MachineEventResponse(BaseModel):
    id: str
    # True: this event was already saved by an earlier request.
    duplicate: bool


class ViewUrlResponse(BaseModel):
    url: str
    expires_in: int
    expires_at: str


class EvidenceUrl(BaseModel):
    evidence_id: str
    # null: the file was registered but never uploaded.
    url: str | None


class ViewUrlsResponse(BaseModel):
    items: list[EvidenceUrl]
    expires_in: int
