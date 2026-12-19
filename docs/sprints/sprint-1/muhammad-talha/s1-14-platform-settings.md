# S1-14 — Platform settings page and API (UP-06)

> **Documentation only — not executable implementation.** Part of the Sprint 1 code reference for Muhammad Talha; see the [index](README.md). The working code is in the source files named below.

Source path: `backend/app/routers/admin.py`

```python
# @router.get("/settings", response_model=PlatformSettingsOut)
# def get_settings_(_: Admin, db: Db) -> PlatformSettingsOut:
#     return _settings_out(db)
#
#
# @router.patch("/settings", response_model=PlatformSettingsOut)
# def update_settings(admin: Admin, db: Db, body: UpdateSettingsRequest) -> PlatformSettingsOut:
#     s = platform_settings(db)
#     before = {k: getattr(s, k) for k in ("retention_days", "session_idle_timeout_minutes", "alert_cooldown_minutes")}
#     changes = diff(before, body.model_dump(exclude_none=True))
#     if changes:
#         for key, change in changes.items():
#             setattr(s, key, change["to"])
#         s.updated_at = clock.now()
#         s.updated_by = admin.id
#         # Every change is written to the audit log.
#         add_audit(db, admin, "settings.updated", "settings", None, "Platform settings", changes)
#         db.commit()
#     return _settings_out(db)
```

Source path: `backend/app/schemas.py`

```python
# class UpdateSettingsRequest(Strict):
#     retention_days: Annotated[int, BeforeValidator(_setting(7, 90, "days"))] | None = None
#     session_idle_timeout_minutes: Annotated[int, BeforeValidator(_setting(15, 120, "minutes"))] | None = None
#     alert_cooldown_minutes: Annotated[int, BeforeValidator(_setting(1, 30, "minutes"))] | None = None
```

Source path: `backend/app/models.py`

```python
# class PlatformSettings(Base):
#     """UP-06: a single row (id = 1). Ranges are also enforced by the database."""
#
#     __tablename__ = "platform_settings"
#     __table_args__ = (
#         CheckConstraint("id = 1", name="single_row"),
#         CheckConstraint("retention_days between 7 and 90", name="retention_range"),
#         CheckConstraint("session_idle_timeout_minutes between 15 and 120", name="idle_range"),
#         CheckConstraint("alert_cooldown_minutes between 1 and 30", name="cooldown_range"),
#     )
#
#     id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
#     retention_days: Mapped[int] = mapped_column(Integer, default=30)
#     session_idle_timeout_minutes: Mapped[int] = mapped_column(Integer, default=30)
#     alert_cooldown_minutes: Mapped[int] = mapped_column(Integer, default=5)
#     updated_at: Mapped[datetime] = _ts()
#     updated_by: Mapped[uuid.UUID | None] = mapped_column(
#         ForeignKey("profiles.id", ondelete="SET NULL"), default=None
#     )
```

## Tests for the working code

`backend/tests/test_admin.py`, `web/src/features/settings/platform-settings.test.tsx`
