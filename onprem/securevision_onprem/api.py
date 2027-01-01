"""The backend's machine API (`/api/v1/machine/...`). The token goes only into the Authorization header."""

import logging
import time
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlsplit

import httpx

from securevision_onprem import VERSION
from securevision_onprem.models import Camera, Finding, Job, connection_from_api

log = logging.getLogger(__name__)

TIMEOUT = 8.0
# An older backend refuses fields it does not know. After this long we ask again, because it may
# have been updated.
TRY_NEW_FIELDS_AGAIN_AFTER = 600.0


class ApiProblem(Exception):
    """Its text is safe to show: never an address, token or password."""


class TokenRejected(ApiProblem):
    def __init__(self) -> None:
        super().__init__("The backend does not accept the machine token. Run setup.cmd with a new token.")


class Unreachable(ApiProblem):
    pass


class Refused(ApiProblem):
    def __init__(self, status: int) -> None:
        super().__init__(f"The backend refused the request (error {status}).")
        self.status = status


def check_address(text: str) -> str:
    """The API address with /api/v1. The token may only travel over HTTPS (or stay on this computer)."""
    text = text.strip().rstrip("/")
    try:
        parts = urlsplit(text)
        host, _ = parts.hostname, parts.port
    except ValueError:
        host = None
    if not host or parts.username or parts.password or parts.query or parts.fragment:
        raise ValueError("This is not a valid address. Example: https://your-api.azurecontainerapps.io")
    if parts.scheme != "https" and not (parts.scheme == "http" and host in ("localhost", "127.0.0.1", "::1")):
        raise ValueError("The address must start with https://")
    return text if parts.path.endswith("/api/v1") else f"{text}/api/v1"


@dataclass(frozen=True)
class StreamAccess:
    """May a live-view token open a camera? `viewer` is the same for all tokens of one browser."""

    allowed: bool
    reason: str | None
    expires_in: float
    viewer: str | None


class BackendApi:
    def __init__(self, address: str, token: str, timeout: float = TIMEOUT) -> None:
        # Redirects are not followed, so the token never goes to another server.
        self._http = httpx.Client(base_url=check_address(address), headers={"Authorization": f"Bearer {token}"},
                                  timeout=timeout, follow_redirects=False)
        # How many of the newest fields to leave out, and until when.
        self._leave_out, self._leave_out_until = 0, 0.0
        # The website that may play live video. None: the backend did not say (`answered`: it is too old for it).
        self.web_origin: str | None = None
        self.answered = False

    def close(self) -> None:
        self._http.close()

    def _send(self, method: str, path: str, body: Mapping[str, Any] | None = None,
              timeout: float | None = None) -> httpx.Response:
        try:
            res = self._http.request(method, path, json=body, timeout=timeout or self._http.timeout)
        except httpx.HTTPError:
            raise Unreachable("The backend cannot be reached. Check the internet connection.") from None
        if res.status_code == 401:
            raise TokenRejected
        if res.status_code >= 500 or res.status_code == 429:
            raise Unreachable(f"The backend has a problem (error {res.status_code}).")
        if not res.is_success:
            raise Refused(res.status_code)
        return res

    def _json(self, method: str, path: str, body: Mapping[str, Any] | None = None,
              timeout: float | None = None) -> dict[str, Any]:
        try:
            data = self._send(method, path, body, timeout).json()
        except ValueError:
            data = None
        if not isinstance(data, dict):
            raise Unreachable("The answer does not come from the backend. Check the address in setup.cmd.")
        return data

    def _items(self, data: Mapping[str, Any]) -> list[Any]:
        items = data.get("items")
        if not isinstance(items, list):
            raise Unreachable("The answer does not come from the backend. Check the address in setup.cmd.")
        return items

    def cameras(self) -> list[Camera]:
        cameras = []
        data = self._json("GET", "/machine/cameras")
        items = self._items(data)
        self.web_origin, self.answered = str(data.get("web_origin") or "") or None, True
        for item in items:
            try:
                cameras.append(Camera.from_api(item))
            except (KeyError, TypeError, ValueError):  # one odd camera must not stop the others
                log.error("The backend sent a camera that cannot be read. It is left out.")
        return cameras

    def jobs(self) -> list[Job]:
        return [Job(str(i["id"]), str(i["camera_id"]), str(i["kind"]), connection_from_api(i))
                for i in self._items(self._json("GET", "/machine/jobs"))]

    def stream_access(self, token: str, camera_id: str) -> StreamAccess:
        """Quick, because a viewer waits for it."""
        a = self._json("POST", "/machine/stream-access", {"token": token, "camera_id": camera_id}, timeout=4)
        return StreamAccess(a.get("allowed") is True, a.get("reason"), float(a.get("expires_in") or 0), a.get("viewer"))

    def _post(self, path: str, *bodies: Mapping[str, Any]) -> None:
        """The same message with fewer and fewer new fields. An older backend may refuse a field that it does
        not know; then the message goes out without it, and for some minutes we start with that one."""
        if time.monotonic() >= self._leave_out_until:
            self._leave_out = 0
        bodies = tuple(b for i, b in enumerate(bodies) if i == 0 or b != bodies[i - 1])
        for number, body in enumerate(bodies):
            last = number == len(bodies) - 1
            if number < self._leave_out and not last:
                continue
            try:
                self._send("POST", path, body)
            except Refused as refused:
                if refused.status not in (400, 422) or last:
                    raise
            else:
                if number > self._leave_out:
                    self._leave_out, self._leave_out_until = number, time.monotonic() + TRY_NEW_FIELDS_AGAIN_AFTER
                    log.info("This backend refuses a new field, so it is left out.")
                return

    def report(self, findings: Mapping[str, Finding], viewing_url: str | None = None) -> None:
        """`viewing_url` (migration 0008) says where browsers find live video; left out: nowhere.
        `unsupported_codec` (0007): without it the camera is only "no_response"."""
        plain = [{"camera_id": camera_id, "health": f.health} for camera_id, f in findings.items()]
        full = [item | _codec(f) for item, f in zip(plain, findings.values(), strict=True)]
        address = {"viewing_url": viewing_url} if viewing_url else {}
        self._post("/machine/status", {"cameras": full, "software_version": VERSION} | address,
                   {"cameras": full, "software_version": VERSION}, {"cameras": plain, "software_version": VERSION})

    def job_result(self, job_id: str, finding: Finding) -> None:
        plain = {"health": finding.health}
        self._post(f"/machine/jobs/{job_id}/result", plain | _codec(finding), plain)


def _codec(finding: Finding) -> dict[str, str]:
    return {"unsupported_codec": finding.unsupported_codec} if finding.unsupported_codec else {}
