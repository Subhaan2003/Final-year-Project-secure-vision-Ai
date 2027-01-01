"""Settings, read from environment variables or backend/.env (never committed)."""

from functools import lru_cache
from typing import Any, Literal, Self

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

API_VERSION = "0.3.0"
# A shorter MAINTENANCE_TOKEN could be guessed, so it does not count.
MIN_MAINTENANCE_TOKEN = 32


class Settings(BaseSettings):
    # hide_input_in_errors: a startup error must never print the values it was given (they include secrets).
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore",
                                      hide_input_in_errors=True)

    # --- Secrets (backend/.env only) -------------------------------------
    supabase_url: str = ""
    supabase_publishable_key: SecretStr = SecretStr("")
    supabase_secret_key: SecretStr = SecretStr("")
    database_url: SecretStr = SecretStr("")
    camera_credentials_key: SecretStr = SecretStr("")
    session_encryption_key: SecretStr = SecretStr("")
    smtp_password: SecretStr = SecretStr("")
    # Lets the daily GitHub workflow start the evidence cleanup. Empty: the app runs, the cleanup is off.
    maintenance_token: SecretStr = SecretStr("")

    # --- Plain settings ---------------------------------------------------
    app_env: Literal["development", "test", "production"] = "development"
    # The web app's address: allowed by CORS and used in email links.
    web_origin: str = "http://localhost:3000"
    # Refresh cookie needs HTTPS in production; plain http://localhost in development.
    cookie_secure: bool = False
    # "outbox" = emails are captured in the database; "smtp" = really sent (all smtp_* values needed).
    email_mode: Literal["outbox", "smtp"] = "outbox"
    smtp_host: str = ""
    smtp_port: int | None = Field(default=None, ge=1, le=65535)  # STARTTLS port, usually 587
    smtp_username: str = ""  # also the From address
    smtp_from_name: str = ""
    evidence_bucket: str = "evidence"
    # Seconds a pending camera test may wait for the on-premises machine.
    machine_job_timeout_seconds: int = Field(default=120, ge=10)

    @field_validator("supabase_url", "web_origin")
    @classmethod
    def _strip_slash(cls, value: str) -> str:
        return value.rstrip("/")

    @field_validator("smtp_port", mode="before")
    @classmethod
    def _empty_port(cls, value: Any) -> Any:
        return None if isinstance(value, str) and not value.strip() else value  # "SMTP_PORT=" in .env

    @field_validator("smtp_host", "smtp_username", "smtp_from_name")
    @classmethod
    def _strip(cls, value: str) -> str:
        return value.strip()

    @model_validator(mode="after")
    def _smtp_is_complete(self) -> Self:
        if self.email_mode != "smtp":
            return self
        values = {
            "SMTP_HOST": self.smtp_host,
            "SMTP_PORT": self.smtp_port,
            "SMTP_USERNAME": self.smtp_username,
            "SMTP_PASSWORD": self.smtp_password.get_secret_value().strip(),
            "SMTP_FROM_NAME": self.smtp_from_name,
        }
        missing = [name for name, value in values.items() if not value]
        if missing:
            raise ValueError(f"EMAIL_MODE=smtp needs these values in backend/.env: {', '.join(missing)}. "
                             "Fill them in, or use EMAIL_MODE=outbox.")
        if "@" not in self.smtp_username:
            raise ValueError("SMTP_USERNAME must be an email address: it is also the sender of the emails.")
        return self

    def cleanup_token(self) -> str | None:
        """MAINTENANCE_TOKEN, or None when the cleanup is off."""
        token = self.maintenance_token.get_secret_value().strip()
        return token if len(token) >= MIN_MAINTENANCE_TOKEN else None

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
