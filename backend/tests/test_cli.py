"""Command-line tools: first Administrator, demo seed, storage bucket, outbox, cleanup."""

import copy
import io
from collections.abc import Iterator

import pyotp
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

import app.cli as cli_module
from app.cli import main as cli
from app.config import get_settings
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


def test_seed_demo_never_changes_an_existing_account(supabase: FakeSupabase, db: Session,
                                                     capsys: pytest.CaptureFixture[str]) -> None:
    """The demo accounts on the live project are banned. They must stay exactly as they are."""
    for email in ("admin@securevision.test", "ayesha@example.com", "bilal@example.com", "sara@example.com"):
        supabase.users[supabase.add_user(email, "Changed#Password9")].banned = True
    before = copy.deepcopy(supabase.users)
    supabase.calls.clear()
    assert cli(["seed-demo"]) == 0
    assert supabase.users == before and supabase.calls == []  # not one changing call
    assert "ayesha@example.com already exists in Supabase Auth, skipped and not changed." in capsys.readouterr().out
    assert db.execute(text("SELECT count(*) FROM profiles")).scalar_one() == 0
    assert not cli_module.SIMULATOR_ENV.exists()


@pytest.mark.parametrize(("url", "local"), [
    ("postgresql://u:pw-SECRET@localhost:5432/db", True),
    ("postgresql://u:pw-SECRET@127.0.0.1/db", True),
    ("postgresql://u:pw-SECRET@[::1]/db", True),
    ("postgresql://u:pw-SECRET@aws-0-eu.pooler.supabase.com:5432/postgres", False),
    ("postgresql://u:pw-SECRET@localhost.example.com/db", False),
    ("postgresql://u:pw-SECRET@192.168.1.5/db", False),
    ("postgresql://localhost:pw-SECRET@db.example.com/localhost", False),
    ("postgresql://u:pw-SECRET@localhost/db?host=db.example.com", False),
    ("postgresql://u:pw-SECRET@localhost/db?hostaddr=203.0.113.9", False),
    ("postgresql:///db", False),
])
def test_seed_demo_needs_a_local_database(monkeypatch: pytest.MonkeyPatch, supabase: FakeSupabase, url: str,
                                          local: bool, capsys: pytest.CaptureFixture[str]) -> None:
    class Opened(Exception):
        pass

    def opened() -> None:
        raise Opened

    monkeypatch.setattr(cli_module, "new_session", opened)  # never really connects
    monkeypatch.setenv("DATABASE_URL", url)
    get_settings.cache_clear()
    try:
        if local:
            with pytest.raises(Opened):
                cli(["seed-demo"])
        else:
            assert cli(["seed-demo"]) == 1
            out = capsys.readouterr().out
            assert out.startswith("Refused: seed-demo only works with a database on this computer")
            assert "SECRET" not in out
        assert supabase.calls == [] and supabase.users == {}
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()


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
    assert "Deleted 0 old evidence files and 0 expired tokens." in capsys.readouterr().out


def test_cleanup_command_says_when_storage_failed(client: TestClient, supabase: FakeSupabase, db: Session,
                                                  capsys: pytest.CaptureFixture[str]) -> None:
    cli(["seed-demo"])
    camera = db.execute(text("SELECT id FROM cameras LIMIT 1")).scalar_one()
    db.execute(text("INSERT INTO evidence_files (id, camera_id, kind, storage_path, content_type, captured_at) VALUES "
                    "(gen_random_uuid(), :c, 'snapshot', 'a.jpg', 'image/jpeg', now() - interval '40 days')"),
               {"c": camera})
    db.commit()
    supabase.down = True
    assert cli(["retention-cleanup"]) == 1
    assert "Storage did not delete all old evidence files" in capsys.readouterr().out
    supabase.down = False
    assert cli(["retention-cleanup"]) == 0
    assert "Deleted 1 old evidence files" in capsys.readouterr().out
