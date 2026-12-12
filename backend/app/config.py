"""Settings, read from environment variables or backend/.env (never committed)."""

from functools import lru_cache
from typing import Literal

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # --- Secrets (backend/.env only) -------------------------------------
    supabase_url: str = ""
    supabase_publishable_key: SecretStr = SecretStr("")
    supabase_secret_key: SecretStr = SecretStr("")
    database_url: SecretStr = SecretStr("")
    camera_credentials_key: SecretStr = SecretStr("")
    session_encryption_key: SecretStr = SecretStr("")

    # --- Plain settings ---------------------------------------------------
    app_env: Literal["development", "test", "production"] = "development"
    # The web app's address: allowed by CORS and used in email links.
    web_origin: str = "http://localhost:3000"
    # Refresh cookie needs HTTPS in production; plain http://localhost in development.
    cookie_secure: bool = False
    # "outbox" = emails are captured in the database (team decision until a provider is chosen).
    email_mode: Literal["outbox"] = "outbox"
    evidence_bucket: str = "evidence"
    # Seconds a pending camera test may wait for the on-premises machine.
    machine_job_timeout_seconds: int = Field(default=120, ge=10)

    @field_validator("supabase_url", "web_origin")
    @classmethod
    def _strip_slash(cls, value: str) -> str:
        return value.rstrip("/")

    def sqlalchemy_url(self) -> str:
        """DATABASE_URL with the psycopg 3 driver (Supabase gives plain postgresql://)."""
        url = self.database_url.get_secret_value()
        if not url:
            raise RuntimeError("DATABASE_URL is not set. Copy backend/.env.example to backend/.env.")
        for prefix in ("postgresql://", "postgres://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix) :]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
