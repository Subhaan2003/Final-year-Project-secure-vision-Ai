# S1-16 — Account lock after failed logins (UP-08)

> **Documentation only — not executable implementation.** Part of the Sprint 1 code reference for Muhammad Talha; see the [index](README.md). The working code is in the source files named below.

Source path: `backend/app/auth.py`

```python
# MAX_FAILED_LOGINS = 5
# LOCK_DURATION = timedelta(minutes=15)
#
#
# def check_locked(user: Profile) -> None:
#     if user.locked_until is None:
#         return
#     if user.locked_until > clock.now():
#         raise locked_error(user)
#     # The lock has run out: start counting again.
#     user.locked_until = None
#     user.failed_login_count = 0
#
#
# def record_failure(db: Session, user: Profile) -> ApiError | None:
#     """Counts a wrong password or code. On the 5th the account locks and pending 2FA steps end."""
#     user.failed_login_count += 1
#     if user.failed_login_count < MAX_FAILED_LOGINS:
#         return None
#     user.failed_login_count = 0
#     user.locked_until = clock.now() + LOCK_DURATION
#     db.execute(delete(MfaChallenge).where(MfaChallenge.user_id == user.id))
#     return locked_error(user)
#
#
# def record_success(user: Profile) -> None:
#     user.failed_login_count = 0
#     user.locked_until = None
```

Source path: `backend/app/routers/auth.py`

```python
# def _fail(db: Db, request: Request, user: Profile, step: str, error: ApiError) -> ApiError:
#     """Counts a failure toward the lockout and returns the error to raise."""
#     locked = record_failure(db, user)
#     _attempt(db, request, user, user.email, step, False, "locked" if locked else error.code.lower())
#     db.commit()
#     return locked or error
```

## Tests for the working code

`backend/tests/test_auth.py`, `web/src/features/auth/account-lock.test.tsx`
