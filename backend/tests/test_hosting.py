"""Hosting (Render): health check, env-only settings and no secrets in the image."""

from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import create_app

BACKEND = Path(__file__).resolve().parent.parent
REPO = BACKEND.parent


def test_root_health_check_answers_without_the_database(client: TestClient) -> None:
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok"}
    assert client.get("/api/v1/health").json() == {"status": "ok"}


def test_cors_allows_the_web_origin_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("WEB_ORIGIN", "https://secure-vision.vercel.app/")
    get_settings.cache_clear()
    try:
        hosted = TestClient(create_app())
        allowed = hosted.options("/api/v1/health", headers={
            "Origin": "https://secure-vision.vercel.app", "Access-Control-Request-Method": "GET"})
        assert allowed.headers["access-control-allow-origin"] == "https://secure-vision.vercel.app"
        assert allowed.headers["access-control-allow-credentials"] == "true"
        other = hosted.options("/api/v1/health", headers={
            "Origin": "https://evil.example", "Access-Control-Request-Method": "GET"})
        assert "access-control-allow-origin" not in other.headers
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()


def test_production_cookie_is_secure(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("COOKIE_SECURE", "true")
    get_settings.cache_clear()
    try:
        assert get_settings().cookie_secure is True
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()


def test_docker_image_never_contains_env_files_or_tests() -> None:
    ignored = (BACKEND / ".dockerignore").read_text(encoding="utf-8").splitlines()
    for entry in (".env", ".env.*", ".venv/", "tests/", "scripts/"):
        assert entry in ignored
    dockerfile = (BACKEND / "Dockerfile").read_text(encoding="utf-8")
    assert "COPY . " not in dockerfile  # only pyproject, lockfile, alembic and app are copied
    assert "alembic upgrade head" in dockerfile
    assert "${PORT" in dockerfile


def test_render_blueprint_keeps_every_secret_out_of_the_repository() -> None:
    blueprint = (REPO / "render.yaml").read_text(encoding="utf-8")
    for secret in ("SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY", "DATABASE_URL",
                   "CAMERA_CREDENTIALS_KEY", "SESSION_ENCRYPTION_KEY", "WEB_ORIGIN"):
        block = blueprint.split(f"key: {secret}\n", 1)[1].split("- key:", 1)[0]
        assert "sync: false" in block, secret
        assert "value:" not in block, secret
    assert "healthCheckPath: /health" in blueprint
    assert "plan: free" in blueprint
