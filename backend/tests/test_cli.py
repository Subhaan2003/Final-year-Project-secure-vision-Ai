"""Command-line tools: first Administrator, demo seed, storage bucket, outbox, cleanup."""

import io
from collections.abc import Iterator

import pyotp
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

import app.cli as cli_module
from app.cli import main as cli
from tests.conftest import API
from tests.fake_supabase import FakeSupabase


@pytest.fixture(autouse=True)
def cli_uses_fake(supabase: FakeSupabase, monkeypatch: pytest.MonkeyPatch, tmp_path) -> Iterator[None]:  # type: ignore[no-untyped-def]
    monkeypatch.setattr(cli_module, "get_supabase", lambda: supabase)
    monkeypatch.setattr(cli_module, "SIMULATOR_ENV", tmp_path / ".env.simulator")
    yield


def test_create_admin(client: TestClient, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]) -> None:
    monkeypatch.setattr("sys.stdin", io.StringIO("weak\n"))
    assert cli(["create-admin", "--email", "boss@example.com", "--name", "Boss", "--password-stdin"]) == 1
    monkeypatch.setattr("sys.stdin", io.StringIO("Strong123\n"))
    assert cli(["create-admin", "--email", "Boss@Example.com", "--name", "Boss Person", "--password-stdin"]) == 0
    res = client.post(f"{API}/auth/login", json={"email": "boss@example.com", "password": "Strong123"})
    assert res.status_code == 200 and res.json()["user"]["role"] == "Administrator"
    monkeypatch.setattr("sys.stdin", io.StringIO("Strong123\n"))
    assert cli(["create-admin", "--email", "boss@example.com", "--name", "Boss", "--password-stdin"]) == 1
    assert "Strong123" not in capsys.readouterr().out


def test_seed_demo_is_repeatable(client: TestClient, supabase: FakeSupabase, db: Session,
                                 capsys: pytest.CaptureFixture[str]) -> None:
    assert cli(["seed-demo"]) == 0
    out = capsys.readouterr().out
    assert cli(["seed-demo"]) == 0
    assert db.execute(text("SELECT count(*) FROM profiles")).scalar_one() == 4
    assert db.execute(text("SELECT count(*) FROM cameras")).scalar_one() == 2
    assert cli_module.SIMULATOR_ENV.read_text().startswith("MACHINE_TOKEN=")
    # Demo accounts work like in mock mode.
    ok = client.post(f"{API}/auth/login", json={"email": "ayesha@example.com", "password": "Homeowner@123"})
    assert ok.status_code == 200
    cams = client.get(f"{API}/cameras", headers={"Authorization": f"Bearer {ok.json()['access_token']}"}).json()
    assert [c["name"] for c in cams["items"]] == ["Front gate", "Backyard"]
    assert client.post(f"{API}/auth/login", json={"email": "sara@example.com",
                                                   "password": "Homeowner@123"}).status_code == 403
    bilal = client.post(f"{API}/auth/login", json={"email": "bilal@example.com", "password": "Homeowner@123"})
    assert bilal.json()["status"] == "totp_required"
    secret = out.split("authenticator app: ")[1].split()[0]
    done = client.post(f"{API}/auth/login/totp", json={"mfa_token": bilal.json()["mfa_token"],
                                                        "code": pyotp.TOTP(secret).now()})
    assert done.status_code == 200


def test_setup_storage_makes_a_private_bucket(supabase: FakeSupabase) -> None:
    assert cli(["setup-storage"]) == 0
    assert cli(["setup-storage"]) == 0
    assert supabase.buckets == {"evidence": False}


def test_outbox_and_cleanup_commands(client: TestClient, capsys: pytest.CaptureFixture[str]) -> None:
    cli(["seed-demo"])
    capsys.readouterr()
    client.post(f"{API}/auth/password/forgot", json={"email": "ayesha@example.com"})
    assert cli(["outbox", "--limit", "1"]) == 0
    assert "/reset-password?token=" in capsys.readouterr().out
    assert cli(["retention-cleanup"]) == 0
    assert "Deleted 0 evidence files older than 30 days" in capsys.readouterr().out
