# S1-4 — PostgreSQL schema for users and roles (UP-01, UP-02, UP-03)

> **Documentation only — not executable implementation.** Part of the Sprint 1 code reference for Muhammad Talha; see the [index](README.md). The working code is in the source files named below.

Source path: `backend/app/models.py`

```python
# class Profile(Base):
#     """One row per Supabase Auth user (same id)."""
#
#     __tablename__ = "profiles"
#     __table_args__ = (
#         CheckConstraint("role in ('Administrator','Homeowner')", name="role_valid"),
#         CheckConstraint("status in ('invited','active','deactivated')", name="status_valid"),
#         CheckConstraint("email = lower(email)", name="email_lowercase"),
#     )
#
#     id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
#     role: Mapped[str] = mapped_column(String(20))
#     full_name: Mapped[str] = mapped_column(String(100))
#     email: Mapped[str] = mapped_column(String(254), unique=True)
#     phone: Mapped[str] = mapped_column(String(25), default="")
#     status: Mapped[str] = mapped_column(String(20), default="invited")
#     password_set_at: Mapped[datetime | None] = _ts(nullable=True)
#     totp_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
#     failed_login_count: Mapped[int] = mapped_column(Integer, default=0)
#     locked_until: Mapped[datetime | None] = _ts(nullable=True)
#     created_at: Mapped[datetime] = _ts()
#     updated_at: Mapped[datetime] = _ts()
#
#
# class UserSession(Base):
#     """A signed-in browser: 15-minute access token + 7-day refresh token (hashes only)."""
#
#     __tablename__ = "user_sessions"
#
#     id: Mapped[uuid.UUID] = _uuid()
#     user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
#     access_token_hash: Mapped[str] = mapped_column(String(64), unique=True)
#     refresh_token_hash: Mapped[str] = mapped_column(String(64), unique=True)
#     access_expires_at: Mapped[datetime] = _ts()
#     refresh_expires_at: Mapped[datetime] = _ts()
#     created_at: Mapped[datetime] = _ts()
#
#
# class LoginAttempt(Base):
#     """Every sign-in attempt (UP-08). The lock itself is on the profile."""
#
#     __tablename__ = "login_attempts"
#
#     id: Mapped[uuid.UUID] = _uuid()
#     user_id: Mapped[uuid.UUID | None] = mapped_column(
#         ForeignKey("profiles.id", ondelete="CASCADE"), default=None, index=True
#     )
#     email: Mapped[str] = mapped_column(String(254))
#     step: Mapped[str] = mapped_column(String(10))  # "password" or "totp"
#     success: Mapped[bool] = mapped_column(Boolean)
#     reason: Mapped[str] = mapped_column(String(40), default="")
#     ip: Mapped[str] = mapped_column(String(64), default="")
#     at: Mapped[datetime] = _ts()
#
#
# class AuditEntry(Base):
#     __tablename__ = "audit_log"
#
#     id: Mapped[uuid.UUID] = _uuid()
#     at: Mapped[datetime] = _ts()
#     actor_id: Mapped[uuid.UUID | None] = mapped_column(
#         ForeignKey("profiles.id", ondelete="SET NULL"), default=None
#     )
#     actor_name: Mapped[str] = mapped_column(String(100))
#     action: Mapped[str] = mapped_column(String(40))
#     target_type: Mapped[str] = mapped_column(String(20))
#     target_id: Mapped[str | None] = mapped_column(String(64), default=None, index=True)
#     target_label: Mapped[str] = mapped_column(String(400))
#     details: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
```

## Tests for the working code

`backend/tests/test_database.py`
