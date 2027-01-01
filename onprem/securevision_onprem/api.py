"""The backend's machine API (`/api/v1/machine/...`). The token goes only into the Authorization header."""

import logging
import time
from collections.abc import Mapping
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


class BackendApi:
    def __init__(self, address: str, token: str, timeout: float = TIMEOUT) -> None:
        # Redirects are not followed, so the token never goes to another server.
        self._http = httpx.Client(base_url=check_address(address), headers={"Authorization": f"Bearer {token}"},
                                  timeout=timeout, follow_redirects=False)
        self._plain_until = 0.0

    def close(self) -> None:
        self._http.close()

    def _send(self, method: str, path: str, body: Mapping[str, Any] | None = None) -> httpx.Response:
        try:
            res = self._http.request(method, path, json=body)
        except httpx.HTTPError:
            raise Unreachable("The backend cannot be reached. Check the internet connection.") from None
        if res.status_code == 401:
            raise TokenRejected
        if res.status_code >= 500 or res.status_code == 429:
            raise Unreachable(f"The backend has a problem (error {res.status_code}).")
        if not res.is_success:
            raise Refused(res.status_code)
        return res

    def _items(self, path: str) -> list[Any]:
        try:
            items = self._send("GET", path).json()["items"]
        except (ValueError, KeyError, TypeError):
            raise Unreachable("The answer does not come from the backend. Check the address in setup.cmd.") from None
        return items if isinstance(items, list) else []

    def cameras(self) -> list[Camera]:
        cameras = []
        for item in self._items("/machine/cameras"):
            try:
                cameras.append(Camera.from_api(item))
            except (KeyError, TypeError, ValueError):  # one odd camera must not stop the others
                log.error("The backend sent a camera that cannot be read. It is left out.")
        return cameras

    def jobs(self) -> list[Job]:
        return [Job(str(i["id"]), str(i["camera_id"]), str(i["kind"]), connection_from_api(i))
                for i in self._items("/machine/jobs")]

    def _post_finding(self, path: str, full: Mapping[str, Any], plain: Mapping[str, Any]) -> None:
        """`full` may have the field `unsupported_codec`, which the backend knows since migration 0007.
        If an older backend refuses it, the same report goes out without it."""
        if full == plain or time.monotonic() < self._plain_until:
            self._send("POST", path, plain)
            return
        try:
            self._send("POST", path, full)
        except Refused as refused:
            if refused.status not in (400, 422):
                raise
            self._send("POST", path, plain)  # raises when the new field was not the problem
            self._plain_until = time.monotonic() + TRY_NEW_FIELDS_AGAIN_AFTER
            log.info("This backend does not know the video format field yet, so it is left out.")

    def report(self, findings: Mapping[str, Finding]) -> None:
        """Without the new field the camera is "no_response" for an older backend: it has no usable video."""
        plain = [{"camera_id": camera_id, "health": f.health} for camera_id, f in findings.items()]
        full = [item | _codec(f) for item, f in zip(plain, findings.values(), strict=True)]
        self._post_finding("/machine/status", {"cameras": full, "software_version": VERSION},
                           {"cameras": plain, "software_version": VERSION})

    def job_result(self, job_id: str, finding: Finding) -> None:
        plain = {"health": finding.health}
        self._post_finding(f"/machine/jobs/{job_id}/result", plain | _codec(finding), plain)


def _codec(finding: Finding) -> dict[str, str]:
    return {"unsupported_codec": finding.unsupported_codec} if finding.unsupported_codec else {}
