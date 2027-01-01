"""What the service knows about a camera. Everything comes from the backend and stays in memory."""

from dataclasses import dataclass, field
from typing import Any, Literal
from urllib.parse import quote, urlsplit, urlunsplit

Health = Literal["ok", "no_response", "auth_failed"]


@dataclass(frozen=True, repr=False)
class Connection:
    """Address and login of a camera. Never log it: even `repr` shows nothing."""

    url: str
    username: str
    password: str

    def __repr__(self) -> str:
        return "Connection(hidden)"

    def url_with_login(self) -> str:
        """For the video library only. Special characters in the password are escaped."""
        parts = urlsplit(self.url)
        host = parts.netloc.rpartition("@")[2]
        login = f"{quote(self.username, safe='')}:{quote(self.password, safe='')}"
        return urlunsplit((parts.scheme, f"{login}@{host}", parts.path, parts.query, ""))


@dataclass(frozen=True)
class Zone:
    id: str
    name: str
    kind: str
    # Fractions (0-1) of the picture's width and height.
    points: tuple[tuple[float, float], ...]
    direction: str | None


@dataclass(frozen=True)
class CameraSettings:
    """All the AI needs to know about a camera. Has no address and no password."""

    id: str
    name: str
    ai_features: dict[str, bool]
    sensitivity: str
    face_obscured: bool
    zones: tuple[Zone, ...]


@dataclass(frozen=True)
class Camera:
    settings: CameraSettings
    privacy_mode: bool
    connection: Connection = field(repr=False)

    @classmethod
    def from_api(cls, item: dict[str, Any]) -> "Camera":
        """Unknown extra fields are ignored, so a newer backend keeps working."""
        zones = tuple(Zone(z["id"], z["name"], z["kind"], tuple((float(x), float(y)) for x, y in z["points"]),
                           z.get("direction")) for z in item.get("zones", []))
        settings = CameraSettings(str(item["id"]), str(item["name"]), dict(item.get("ai_features", {})),
                                  str(item.get("sensitivity", "medium")), bool(item.get("face_obscured", False)), zones)
        return cls(settings, bool(item["privacy_mode"]), connection_from_api(item))


def connection_from_api(item: dict[str, Any]) -> Connection:
    return Connection(str(item["rtsp_url"]), str(item["username"]), str(item["password"]))


@dataclass(frozen=True)
class Job:
    """A connection test, or new connection details to try."""

    id: str
    camera_id: str
    kind: str
    connection: Connection = field(repr=False)


@dataclass(frozen=True)
class Finding:
    """What we found out about a camera. `detail` is for the window and log on this computer: plain
    words, never an address or a password."""

    health: Health
    detail: str
    # What the camera sends instead of H.264. Only with "no_response".
    unsupported_codec: str | None = None


OK = Finding("ok", "Receiving video")
