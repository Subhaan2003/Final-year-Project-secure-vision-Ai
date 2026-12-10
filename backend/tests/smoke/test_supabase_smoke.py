"""OPTIONAL smoke test against the REAL Supabase project (run by hand, never in CI):

    RUN_SUPABASE_SMOKE=1 python -m pytest -m smoke tests/smoke -p no:cacheprovider

It reads backend/.env, creates a throw-away user (smoke-<random>@example.com),
checks sign-in, a recovery link, TOTP enrolment and verification, and a Storage
upload/view round trip in the private bucket, then deletes the user and the file.
It does not touch the app database.
"""

import os
import secrets
import uuid

import httpx
import pyotp
import pytest
from dotenv import dotenv_values

from app.supabase import HttpSupabase, SupabaseError

pytestmark = [
    pytest.mark.smoke,
    pytest.mark.skipif(os.environ.get("RUN_SUPABASE_SMOKE") != "1", reason="set RUN_SUPABASE_SMOKE=1 to run"),
]


@pytest.fixture(scope="module")
def real() -> HttpSupabase:
    env = dotenv_values(os.path.join(os.path.dirname(__file__), "..", "..", ".env"))
    return HttpSupabase(str(env.get("SUPABASE_URL") or "").rstrip("/"),
                        str(env.get("SUPABASE_PUBLISHABLE_KEY") or ""), str(env.get("SUPABASE_SECRET_KEY") or ""))


def test_real_supabase_auth_mfa_and_storage(real: HttpSupabase) -> None:
    email = f"smoke-{secrets.token_hex(4)}@example.com"
    password = "Smoke" + secrets.token_hex(6) + "1"
    user_id = real.admin_create_user(email, password)
    path = f"smoke/{uuid.uuid4()}.png"
    try:
        session = real.sign_in_password(email, password)
        assert session.user_id == user_id and session.verified_factor_ids == []
        with pytest.raises(SupabaseError) as wrong:
            real.sign_in_password(email, "Wrong" + password)
        assert wrong.value.code in ("invalid_credentials", "invalid_grant")

        # Recovery link: made by Supabase without sending an email, single use.
        link = real.admin_generate_link("recovery", email)
        assert link.user_id == user_id
        real.verify_token_hash("recovery", link.hashed_token)
        with pytest.raises(SupabaseError):
            real.verify_token_hash("recovery", link.hashed_token)

        # TOTP MFA
        enrollment = real.mfa_enroll(session.access_token)
        verified = real.mfa_challenge_and_verify(session.access_token, enrollment.factor_id,
                                                 pyotp.TOTP(enrollment.secret).now())
        assert enrollment.factor_id in real.sign_in_password(email, password).verified_factor_ids
        real.admin_delete_factor(user_id, enrollment.factor_id)
        real.logout(verified.access_token)

        # Storage: the bucket is private; signed upload, then signed view.
        assert real.storage_create_bucket("evidence") in (True, False)
        upload_url = real.storage_signed_upload_url("evidence", path)
        assert httpx.put(upload_url, content=b"\x89PNG\r\n\x1a\n", headers={"Content-Type": "image/png"},
                         timeout=30).status_code == 200
        view = real.storage_signed_url("evidence", path, 60)
        assert httpx.get(view, timeout=30).status_code == 200
        public = view.split("/object/sign/")[0] + "/object/public/evidence/" + path
        assert httpx.get(public, timeout=30).status_code >= 400
    finally:
        real.storage_remove("evidence", [path])
        real.admin_delete_user(user_id)
