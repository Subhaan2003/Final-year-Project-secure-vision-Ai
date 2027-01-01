"""Tokens and encryption helpers. Keys come from settings and are never logged."""

import hashlib
import hmac
import secrets
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken

from app.config import get_settings


def new_token() -> str:
    """A random URL-safe token (256 bits)."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """Tokens are stored only as their SHA-256 hash, so a database leak does not leak them."""
    return hashlib.sha256(token.encode()).hexdigest()


def new_stream_token(camera_id: str, machine_token_hash: str) -> str:
    """A live-view token, `<random>.<signature>`. The machine at home can check the signature by itself, so
    made-up tokens, and tokens of another camera, never reach this API."""
    value = new_token()
    signature = hmac.new(machine_token_hash.encode(), f"live:{camera_id}:{value}".encode(), hashlib.sha256)
    return f"{value}.{signature.hexdigest()[:32]}"


def _fernet(key: str, name: str) -> Fernet:
    if not key:
        raise RuntimeError(f"{name} is not set. See backend/.env.example.")
    try:
        return Fernet(key.encode())
    except ValueError as exc:
        raise RuntimeError(f"{name} is not a valid Fernet key.") from exc


@lru_cache
def camera_fernet() -> Fernet:
    return _fernet(get_settings().camera_credentials_key.get_secret_value(), "CAMERA_CREDENTIALS_KEY")


@lru_cache
def session_fernet() -> Fernet:
    return _fernet(get_settings().session_encryption_key.get_secret_value(), "SESSION_ENCRYPTION_KEY")


def encrypt_camera_secret(value: str) -> bytes:
    return camera_fernet().encrypt(value.encode())


def decrypt_camera_secret(value: bytes) -> str:
    try:
        return camera_fernet().decrypt(value).decode()
    except InvalidToken as exc:
        raise RuntimeError("Camera credentials cannot be decrypted (wrong CAMERA_CREDENTIALS_KEY?).") from exc


def encrypt_session_secret(value: str) -> bytes:
    return session_fernet().encrypt(value.encode())


def decrypt_session_secret(value: bytes) -> str | None:
    try:
        return session_fernet().decrypt(value).decode()
    except InvalidToken:
        return None
