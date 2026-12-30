"""The only module that talks to Supabase (Auth and Storage) over HTTPS.

- User-level Auth calls (sign-in, verify, MFA) use the publishable key.
- Admin Auth and Storage calls use the secret key. It stays on the server.
Tests replace `get_supabase()` with an in-memory fake, so they never touch the real project.
"""

from __future__ import annotations

import contextlib
import logging
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from typing import Any
from urllib.parse import quote

import httpx

from app import clock
from app.config import get_settings

log = logging.getLogger("app.supabase")


class SupabaseError(Exception):
    """Supabase answered with an error. `code` is its error_code, e.g. "invalid_credentials"."""

    def __init__(self, status: int, code: str, message: str = ""):
        super().__init__(f"{status} {code}")
        self.status = status
        self.code = code
        self.message = message


class SupabaseUnavailable(Exception):
    """Supabase could not be reached, or answered 5xx / 429."""


@dataclass
class SupaSession:
    access_token: str
    refresh_token: str
    expires_at: datetime
    user_id: str
    verified_factor_ids: list[str] = field(default_factory=list)


@dataclass
class TotpEnrollment:
    factor_id: str
    secret: str
    uri: str


@dataclass
class GeneratedLink:
    user_id: str
    hashed_token: str


class SupabaseClient:
    """Interface used by the app. `HttpSupabase` is the real one; tests use a fake."""

    # Auth, as the user
    def sign_in_password(self, email: str, password: str) -> SupaSession: raise NotImplementedError
    def refresh(self, refresh_token: str) -> SupaSession: raise NotImplementedError
    def logout(self, access_token: str) -> None: raise NotImplementedError
    def verify_token_hash(self, kind: str, token_hash: str) -> SupaSession: raise NotImplementedError
    def mfa_enroll(self, access_token: str) -> TotpEnrollment: raise NotImplementedError
    def mfa_challenge_and_verify(self, access_token: str, factor_id: str, code: str) -> SupaSession:
        raise NotImplementedError
    # Auth, admin
    def admin_generate_link(self, kind: str, email: str) -> GeneratedLink: raise NotImplementedError
    def admin_create_user(self, email: str, password: str) -> str: raise NotImplementedError
    def admin_find_user_id(self, email: str) -> str | None: raise NotImplementedError
    def admin_update_user(self, user_id: str, attrs: dict[str, Any]) -> None: raise NotImplementedError
    def admin_list_factors(self, user_id: str) -> list[dict[str, Any]]: raise NotImplementedError
    def admin_delete_factor(self, user_id: str, factor_id: str) -> None: raise NotImplementedError
    def admin_delete_user(self, user_id: str) -> None: raise NotImplementedError
    # Storage
    def storage_create_bucket(self, bucket: str) -> bool: raise NotImplementedError
    def storage_signed_upload_url(self, bucket: str, path: str) -> str: raise NotImplementedError
    def storage_signed_url(self, bucket: str, path: str, expires_in: int) -> str: raise NotImplementedError
    def storage_signed_urls(self, bucket: str, paths: list[str], expires_in: int) -> dict[str, str]:
        raise NotImplementedError
    def storage_remove(self, bucket: str, paths: list[str]) -> None: raise NotImplementedError


def _session_from(body: dict[str, Any]) -> SupaSession:
    user = body.get("user") or {}
    factors = user.get("factors") or []
    expires_at = body.get("expires_at")
    if isinstance(expires_at, int | float):
        when = datetime.fromtimestamp(expires_at, UTC)
    else:
        when = clock.now() + timedelta(seconds=int(body.get("expires_in", 3600)))
    return SupaSession(
        access_token=body["access_token"],
        refresh_token=body["refresh_token"],
        expires_at=when,
        user_id=str(user.get("id", "")),
        verified_factor_ids=[
            str(f["id"]) for f in factors if f.get("status") == "verified" and f.get("factor_type") == "totp"
        ],
    )


class HttpSupabase(SupabaseClient):
    def __init__(self, url: str, publishable_key: str, secret_key: str, timeout: float = 15.0):
        if not (url and publishable_key and secret_key):
            raise RuntimeError(
                "SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and SUPABASE_SECRET_KEY must be set in backend/.env."
            )
        self._url = url
        self._publishable = publishable_key
        self._secret = secret_key
        self._http = httpx.Client(timeout=timeout)

    # -- plumbing ----------------------------------------------------------
    def _headers(self, *, admin: bool = False, bearer: str | None = None) -> dict[str, str]:
        key = self._secret if admin else self._publishable
        headers = {"apikey": key, "Content-Type": "application/json"}
        token = bearer or (self._secret if admin else None)
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return headers

    def _call(self, method: str, path: str, *, headers: dict[str, str], json: Any = None,
              params: dict[str, str] | None = None) -> Any:
        try:
            res = self._http.request(method, f"{self._url}{path}", headers=headers, json=json, params=params)
        except httpx.HTTPError as exc:
            log.warning("Supabase request failed: %s %s (%s)", method, path.split("?")[0], type(exc).__name__)
            raise SupabaseUnavailable() from exc
        if res.status_code >= 500 or res.status_code == 429:
            log.warning("Supabase %s %s answered %s", method, path.split("?")[0], res.status_code)
            raise SupabaseUnavailable()
        body: Any = None
        if res.content:
            try:
                body = res.json()
            except ValueError:
                body = None
        if res.status_code >= 400:
            b = body if isinstance(body, dict) else {}
            code = str(b.get("error_code") or b.get("code") or b.get("error") or b.get("statusCode") or "error")
            message = str(b.get("msg") or b.get("message") or b.get("error_description") or "")
            raise SupabaseError(res.status_code, code, message)
        return body

    # -- Auth (as the user) --------------------------------------------------
    def sign_in_password(self, email: str, password: str) -> SupaSession:
        body = self._call("POST", "/auth/v1/token", params={"grant_type": "password"},
                          headers=self._headers(), json={"email": email, "password": password})
        return _session_from(body)

    def refresh(self, refresh_token: str) -> SupaSession:
        body = self._call("POST", "/auth/v1/token", params={"grant_type": "refresh_token"},
                          headers=self._headers(), json={"refresh_token": refresh_token})
        return _session_from(body)

    def logout(self, access_token: str) -> None:
        # Best effort: the Supabase session also ends on its own.
        with contextlib.suppress(SupabaseError, SupabaseUnavailable):
            self._call("POST", "/auth/v1/logout", params={"scope": "local"},
                       headers=self._headers(bearer=access_token))

    def verify_token_hash(self, kind: str, token_hash: str) -> SupaSession:
        body = self._call("POST", "/auth/v1/verify", headers=self._headers(),
                          json={"type": kind, "token_hash": token_hash})
        return _session_from(body)

    def mfa_enroll(self, access_token: str) -> TotpEnrollment:
        body = self._call("POST", "/auth/v1/factors", headers=self._headers(bearer=access_token),
                          json={"factor_type": "totp", "issuer": "Secure Vision AI",
                                "friendly_name": "Authenticator app"})
        totp = body.get("totp") or {}
        return TotpEnrollment(factor_id=str(body["id"]), secret=str(totp["secret"]), uri=str(totp["uri"]))

    def mfa_challenge_and_verify(self, access_token: str, factor_id: str, code: str) -> SupaSession:
        headers = self._headers(bearer=access_token)
        fid = quote(factor_id, safe="")
        challenge = self._call("POST", f"/auth/v1/factors/{fid}/challenge", headers=headers, json={})
        body = self._call("POST", f"/auth/v1/factors/{fid}/verify", headers=headers,
                          json={"challenge_id": challenge["id"], "code": code})
        return _session_from(body)

    # -- Auth (admin) ------------------------------------------------------
    def admin_generate_link(self, kind: str, email: str) -> GeneratedLink:
        # Supabase creates the token but sends NO email; we send it ourselves.
        body = self._call("POST", "/auth/v1/admin/generate_link", headers=self._headers(admin=True),
                          json={"type": kind, "email": email})
        props = body.get("properties") or body
        user = body.get("user") or body
        return GeneratedLink(user_id=str(user["id"]), hashed_token=str(props["hashed_token"]))

    def admin_create_user(self, email: str, password: str) -> str:
        body = self._call("POST", "/auth/v1/admin/users", headers=self._headers(admin=True),
                          json={"email": email, "password": password, "email_confirm": True})
        return str((body.get("user") or body)["id"])

    def admin_find_user_id(self, email: str) -> str | None:
        """Looks an email up in Supabase Auth (used by the seed and admin commands only)."""
        wanted = email.strip().lower()
        for page in range(1, 1000):
            body = self._call("GET", "/auth/v1/admin/users", headers=self._headers(admin=True),
                              params={"page": str(page), "per_page": "200"})
            users = body.get("users") or []
            for user in users:
                if str(user.get("email", "")).lower() == wanted:
                    return str(user["id"])
            if len(users) < 200:
                return None
        return None

    def admin_update_user(self, user_id: str, attrs: dict[str, Any]) -> None:
        self._call("PUT", f"/auth/v1/admin/users/{quote(user_id, safe='')}",
                   headers=self._headers(admin=True), json=attrs)

    def admin_list_factors(self, user_id: str) -> list[dict[str, Any]]:
        body = self._call("GET", f"/auth/v1/admin/users/{quote(user_id, safe='')}",
                          headers=self._headers(admin=True))
        return list((body.get("user") or body).get("factors") or [])

    def admin_delete_factor(self, user_id: str, factor_id: str) -> None:
        self._call("DELETE", f"/auth/v1/admin/users/{quote(user_id, safe='')}/factors/{quote(factor_id, safe='')}",
                   headers=self._headers(admin=True))

    def admin_delete_user(self, user_id: str) -> None:
        self._call("DELETE", f"/auth/v1/admin/users/{quote(user_id, safe='')}",
                   headers=self._headers(admin=True))

    # -- Storage -------------------------------------------------------------
    def storage_create_bucket(self, bucket: str) -> bool:
        """Creates a PRIVATE bucket. Returns False if it already exists."""
        try:
            self._call("POST", "/storage/v1/bucket", headers=self._headers(admin=True),
                       json={"id": bucket, "name": bucket, "public": False})
            return True
        except SupabaseError as exc:
            if exc.status in (400, 409) and ("exist" in exc.message.lower() or exc.code in ("409", "Duplicate")):
                self._call("PUT", f"/storage/v1/bucket/{quote(bucket, safe='')}",
                           headers=self._headers(admin=True), json={"id": bucket, "public": False})
                return False
            raise

    def storage_signed_upload_url(self, bucket: str, path: str) -> str:
        body = self._call("POST", f"/storage/v1/object/upload/sign/{bucket}/{quote(path)}",
                          headers=self._headers(admin=True), json={})
        return f"{self._url}/storage/v1{body['url']}"

    def storage_signed_url(self, bucket: str, path: str, expires_in: int) -> str:
        body = self._call("POST", f"/storage/v1/object/sign/{bucket}/{quote(path)}",
                          headers=self._headers(admin=True), json={"expiresIn": expires_in})
        return f"{self._url}/storage/v1{body['signedURL']}"

    def storage_signed_urls(self, bucket: str, paths: list[str], expires_in: int) -> dict[str, str]:
        """Several view URLs with one call: path -> URL. Files that do not exist are left out."""
        if not paths:
            return {}
        items = self._call("POST", f"/storage/v1/object/sign/{bucket}", headers=self._headers(admin=True),
                           json={"expiresIn": expires_in, "paths": paths})
        return {str(i["path"]): f"{self._url}/storage/v1{i['signedURL']}" for i in items if i.get("signedURL")}

    def storage_remove(self, bucket: str, paths: list[str]) -> None:
        for start in range(0, len(paths), 100):
            self._call("DELETE", f"/storage/v1/object/{bucket}", headers=self._headers(admin=True),
                       json={"prefixes": paths[start : start + 100]})


@lru_cache
def _real_client() -> HttpSupabase:
    s = get_settings()
    return HttpSupabase(s.supabase_url, s.supabase_publishable_key.get_secret_value(),
                        s.supabase_secret_key.get_secret_value())


def get_supabase() -> SupabaseClient:
    """FastAPI dependency (overridden in tests)."""
    return _real_client()
