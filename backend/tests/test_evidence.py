"""Storage base: signed upload URL for the machine, signed view URL for the owner, retention cleanup."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import clock
from app.maintenance import retention_cleanup
from tests.conftest import API, Account, login, make_camera, make_property
from tests.fake_supabase import FakeSupabase
from tests.test_cameras import machine_token


@pytest.fixture
def scene(client: TestClient, homeowner: Account, capsys: pytest.CaptureFixture[str]):  # type: ignore[no-untyped-def]
    owner = login(client, homeowner)
    home = make_property(client, owner)
    cam = make_camera(client, owner, home["id"])
    return owner, home, cam, machine_token(capsys, home["id"])


def upload(client: TestClient, machine: dict[str, str], supabase: FakeSupabase, camera_id: str,
           kind: str = "snapshot") -> dict[str, str]:
    res = client.post(f"{API}/machine/evidence/upload-url", headers=machine, json={
        "camera_id": camera_id, "kind": kind, "content_type": "image/jpeg" if kind == "snapshot" else "video/mp4"})
    assert res.status_code == 200, res.text
    body = dict(res.json())
    assert body["upload_url"].startswith("https://fake.supabase.co/storage/v1/object/upload/sign/evidence/")
    supabase.objects.add(body["path"])  # what the machine's upload does
    return body


def test_owner_gets_a_short_lived_view_url_for_their_snapshot(client: TestClient, scene,  # type: ignore[no-untyped-def]
                                                             supabase: FakeSupabase) -> None:
    owner, home, cam, machine = scene
    item = upload(client, machine, supabase, cam["id"])
    assert item["path"].startswith(f"{home['id']}/{cam['id']}/") and item["path"].endswith(".jpg")
    res = client.get(f"{API}/evidence/{item['evidence_id']}/view-url", headers=owner)
    assert res.status_code == 200
    assert res.json()["expires_in"] == 300 and "token=view-300" in res.json()["url"]


def test_view_url_only_for_own_files(client: TestClient, scene, supabase: FakeSupabase,  # type: ignore[no-untyped-def]
                                         other_homeowner: Account) -> None:
    owner, _, cam, machine = scene
    snap = upload(client, machine, supabase, cam["id"])
    clip = upload(client, machine, supabase, cam["id"], "clip")
    theirs = login(client, other_homeowner)
    assert client.get(f"{API}/evidence/{snap['evidence_id']}/view-url", headers=theirs).status_code == 404
    assert client.get(f"{API}/evidence/{clip['evidence_id']}/view-url", headers=theirs).status_code == 404
    assert client.get(f"{API}/evidence/{clip['evidence_id']}/view-url", headers=owner).status_code == 200
    assert client.get(f"{API}/evidence/not-an-id/view-url", headers=owner).status_code == 404


def test_retention_cleanup_deletes_old_files_and_rows(client: TestClient, scene, supabase: FakeSupabase,  # type: ignore[no-untyped-def]
                                                      db: Session, admin: Account) -> None:
    _, _, cam, machine = scene
    old = upload(client, machine, supabase, cam["id"])
    clock.advance(timedelta(days=8))
    recent = upload(client, machine, supabase, cam["id"])
    client.patch(f"{API}/admin/settings", headers=login(client, admin), json={"retention_days": 7})
    result = retention_cleanup(db, supabase)
    assert result.files_deleted == 1 and result.retention_days == 7
    assert old["path"] not in supabase.objects and recent["path"] in supabase.objects
    ids = {str(i) for i in db.execute(text("SELECT id FROM evidence_files")).scalars()}
    assert ids == {recent["evidence_id"]}


def test_deleting_a_camera_deletes_its_files(client: TestClient, scene, supabase: FakeSupabase) -> None:  # type: ignore[no-untyped-def]
    owner, _, cam, machine = scene
    item = upload(client, machine, supabase, cam["id"])
    assert client.delete(f"{API}/cameras/{cam['id']}", headers=owner).status_code == 204
    assert item["path"] not in supabase.objects


def test_view_urls_for_a_list(client: TestClient, scene, supabase: FakeSupabase,  # type: ignore[no-untyped-def]
                              other_homeowner: Account) -> None:
    owner, _, cam, machine = scene
    there = upload(client, machine, supabase, cam["id"])
    missing = upload(client, machine, supabase, cam["id"])
    supabase.objects.discard(missing["path"])  # registered, but never uploaded
    ids = f"{there['evidence_id']},{missing['evidence_id']},not-an-id"
    supabase.calls.clear()
    body = client.get(f"{API}/evidence/view-urls", params={"ids": ids}, headers=owner).json()
    urls = {i["evidence_id"]: i["url"] for i in body["items"]}
    assert "token=view-300" in urls[there["evidence_id"]] and urls[missing["evidence_id"]] is None
    assert len(urls) == 2 and supabase.calls.count("storage_signed_urls") == 1  # one call for the whole list
    theirs = login(client, other_homeowner)
    assert client.get(f"{API}/evidence/view-urls", params={"ids": ids}, headers=theirs).json()["items"] == []
    supabase.down = True
    assert client.get(f"{API}/evidence/view-urls", params={"ids": ids}, headers=owner).status_code == 503


def test_no_upload_in_privacy_mode(client: TestClient, scene, db: Session) -> None:  # type: ignore[no-untyped-def]
    owner, _, cam, machine = scene
    client.post(f"{API}/cameras/{cam['id']}/privacy", headers=owner, json={"enabled": True})
    res = client.post(f"{API}/machine/evidence/upload-url", headers=machine, json={
        "camera_id": cam["id"], "kind": "snapshot", "content_type": "image/jpeg"})
    assert (res.status_code, res.json()["error"]["code"]) == (409, "PRIVACY_MODE")
    assert db.execute(text("SELECT count(*) FROM evidence_files")).scalar_one() == 0
