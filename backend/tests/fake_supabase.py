"""In-memory stand-in for Supabase Auth and Storage, used by every automated test.
It follows the real API's rules that matter here (single-use links, banned users,
TOTP codes checked with pyotp) so tests never call the real project."""

import secrets
import uuid
from dataclasses import dataclass, field
from datetime import timedelta
from typing import Any

import pyotp

from app import clock
from app.supabase import (
    GeneratedLink,
    SupabaseClient,
    SupabaseError,
    SupabaseUnavailable,
    SupaSession,
    TotpEnrollment,
)


@dataclass
class FakeUser:
    id: str
    email: str
    password: str | None = None
    confirmed: bool = False
    banned: bool = False
    factors: dict[str, dict[str, str]] = field(default_factory=dict)


class FakeSupabase(SupabaseClient):
    def __init__(self) -> None:
        self.users: dict[str, FakeUser] = {}
        self.access: dict[str, str] = {}  # access token -> user id
        self.refresh_tokens: dict[str, str] = {}
        self.links: dict[str, dict[str, Any]] = {}
        self.buckets: dict[str, bool] = {}  # name -> public
        self.objects: set[str] = set()
        self.calls: list[str] = []
        self.down = False

    # -- helpers for tests -------------------------------------------------
    def add_user(self, email: str, password: str | None, confirmed: bool = True) -> str:
        uid = str(uuid.uuid4())
        self.users[uid] = FakeUser(uid, email, password, confirmed)
        return uid

    def by_email(self, email: str) -> FakeUser | None:
        return next((u for u in self.users.values() if u.email == email), None)

    def _check(self, name: str) -> None:
        self.calls.append(name)
        if self.down:
            raise SupabaseUnavailable()

    def _session(self, uid: str) -> SupaSession:
        at, rt = "sb-at-" + secrets.token_hex(8), "sb-rt-" + secrets.token_hex(8)
        self.access[at] = uid
        self.refresh_tokens[rt] = uid
        user = self.users[uid]
        return SupaSession(at, rt, clock.now() + timedelta(hours=1), uid,
                           [fid for fid, f in user.factors.items() if f["status"] == "verified"])

    def _user_for(self, access_token: str) -> FakeUser:
        uid = self.access.get(access_token)
        if uid is None or uid not in self.users:
            raise SupabaseError(401, "bad_jwt")
        return self.users[uid]

    # -- Auth (as the user) --------------------------------------------------
    def sign_in_password(self, email: str, password: str) -> SupaSession:
        self._check("sign_in_password")
        user = self.by_email(email)
        if user is not None and user.banned:
            raise SupabaseError(400, "user_banned")
        if user is None or user.password is None or user.password != password:
            raise SupabaseError(400, "invalid_credentials")
        if not user.confirmed:
            raise SupabaseError(400, "email_not_confirmed")
        return self._session(user.id)

    def refresh(self, refresh_token: str) -> SupaSession:
        self._check("refresh")
        uid = self.refresh_tokens.pop(refresh_token, None)
        if uid is None:
            raise SupabaseError(400, "refresh_token_not_found")
        return self._session(uid)

    def logout(self, access_token: str) -> None:
        self.calls.append("logout")
        self.access.pop(access_token, None)

    def verify_token_hash(self, kind: str, token_hash: str) -> SupaSession:
        self._check("verify_token_hash")
        link = self.links.get(token_hash)
        if link is None or link["used"] or link["kind"] != kind:
            raise SupabaseError(403, "otp_expired")
        link["used"] = True
        user = self.users[link["user_id"]]
        user.confirmed = True
        return self._session(user.id)

    def mfa_enroll(self, access_token: str) -> TotpEnrollment:
        self._check("mfa_enroll")
        user = self._user_for(access_token)
        fid, secret = str(uuid.uuid4()), pyotp.random_base32()
        user.factors[fid] = {"secret": secret, "status": "unverified"}
        uri = pyotp.TOTP(secret).provisioning_uri(user.email, issuer_name="Secure Vision AI")
        return TotpEnrollment(fid, secret, uri)

    def mfa_challenge_and_verify(self, access_token: str, factor_id: str, code: str) -> SupaSession:
        self._check("mfa_verify")
        user = self._user_for(access_token)
        factor = user.factors.get(factor_id)
        if factor is None:
            raise SupabaseError(404, "mfa_factor_not_found")
        if not pyotp.TOTP(factor["secret"]).verify(code, valid_window=1):
            raise SupabaseError(422, "mfa_verification_failed")
        factor["status"] = "verified"
        return self._session(user.id)

    # -- Auth (admin) ------------------------------------------------------
    def admin_generate_link(self, kind: str, email: str) -> GeneratedLink:
        self._check(f"generate_link:{kind}")
        user = self.by_email(email)
        if kind == "invite":
            if user is not None and user.confirmed:
                raise SupabaseError(422, "email_exists")
            if user is None:
                user = self.users[self.add_user(email, None, confirmed=False)]
        elif user is None:
            raise SupabaseError(404, "user_not_found")
        # A new link replaces the user's earlier ones (like Supabase).
        for link in self.links.values():
            if link["user_id"] == user.id:
                link["used"] = True
        token = "pkce_" + secrets.token_hex(20)
        self.links[token] = {"user_id": user.id, "kind": kind, "used": False}
        return GeneratedLink(user.id, token)

    def admin_create_user(self, email: str, password: str) -> str:
        self._check("admin_create_user")
        if self.by_email(email):
            raise SupabaseError(422, "email_exists")
        return self.add_user(email, password, confirmed=True)

    def admin_find_user_id(self, email: str) -> str | None:
        user = self.by_email(email)
        return user.id if user else None

    def admin_update_user(self, user_id: str, attrs: dict[str, Any]) -> None:
        self._check("admin_update_user")
        user = self.users[user_id]
        if "password" in attrs:
            user.password = attrs["password"]
        if "email" in attrs:
            user.email = attrs["email"]
        if attrs.get("email_confirm"):
            user.confirmed = True
        if "ban_duration" in attrs:
            user.banned = attrs["ban_duration"] != "none"

    def admin_list_factors(self, user_id: str) -> list[dict[str, Any]]:
        self._check("admin_list_factors")
        return [{"id": fid, "status": f["status"], "factor_type": "totp"}
                for fid, f in self.users[user_id].factors.items()]

    def admin_delete_factor(self, user_id: str, factor_id: str) -> None:
        self._check("admin_delete_factor")
        if self.users[user_id].factors.pop(factor_id, None) is None:
            raise SupabaseError(404, "mfa_factor_not_found")

    def admin_delete_user(self, user_id: str) -> None:
        self.calls.append("admin_delete_user")
        self.users.pop(user_id, None)

    # -- Storage -------------------------------------------------------------
    def storage_create_bucket(self, bucket: str) -> bool:
        self._check("storage_create_bucket")
        created = bucket not in self.buckets
        self.buckets[bucket] = False
        return created

    def storage_signed_upload_url(self, bucket: str, path: str) -> str:
        self._check("storage_signed_upload_url")
        return f"https://fake.supabase.co/storage/v1/object/upload/sign/{bucket}/{path}?token=up-{secrets.token_hex(6)}"

    def storage_signed_url(self, bucket: str, path: str, expires_in: int) -> str:
        self._check("storage_signed_url")
        if path not in self.objects:
            raise SupabaseError(400, "not_found")
        return f"https://fake.supabase.co/storage/v1/object/sign/{bucket}/{path}?token=view-{expires_in}"

    def storage_signed_urls(self, bucket: str, paths: list[str], expires_in: int) -> dict[str, str]:
        self._check("storage_signed_urls")
        return {p: f"https://fake.supabase.co/storage/v1/object/sign/{bucket}/{p}?token=view-{expires_in}"
                for p in paths if p in self.objects}

    def storage_remove(self, bucket: str, paths: list[str]) -> None:
        self._check("storage_remove")
        self.objects.difference_update(paths)
