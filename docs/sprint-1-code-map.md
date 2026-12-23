# Sprint 1 code map

Use this page to find your own Sprint 1 tasks in the code and explain them to the evaluator.
It has one section per team member, with that member's tasks inside.

**What to know first**

- **API addresses.** Every backend address starts with `/api/v1` (see `backend/app/main.py`).
  For example, "POST /auth/login" below means `POST /api/v1/auth/login`.
- **Interactive API docs.** When the backend runs, all endpoints can be tried at
  http://localhost:8000/docs (Swagger).
- **Two ways to run the web app.**
  - Mock mode: a fake API inside the browser (`web/src/mocks/`). It follows the same rules as
    the real backend.
  - Live mode: the web app calls the real FastAPI backend.
  - One setting switches between them: `NEXT_PUBLIC_API_MODE`.
- **Database.** All tables are created by one Alembic migration:
  `backend/alembic/versions/0001_initial_schema.py`. The table definitions are in
  `backend/app/models.py`.
- **Passwords and 2FA.** Supabase Auth stores the passwords and the 2FA secrets. Our database
  never stores a password.
- **How to run the tests.**
  - Backend: `cd backend`, then `uv run pytest`. This needs Docker for the test database.
  - Web: `cd web`, then `npm test`.
- **Not in the repository.**
  - The mobile app: there is no `mobile/` folder.
  - Jira, which is managed on the Jira website.
  - GitHub settings that live on github.com, such as branch protection rules.

Contents:
[Talha Subhaan Wahla](#talha-subhaan-wahla) ·
[Muhammad Talha](#muhammad-talha) ·
[Usman Shamoon](#usman-shamoon) ·
[Shahbaz Khan](#shahbaz-khan) ·
[Summary table](#summary-table)

---

## Talha Subhaan Wahla

### S1-3 FastAPI backend skeleton

**Owner:** Talha Subhaan Wahla · **Story:** none (setup)

**Backend files**
- `backend/app/main.py`
  - `create_app()` builds the app. It adds CORS, the error handlers and the security-headers
    middleware.
  - It puts every router under `/api/v1`: auth, me, admin, properties, cameras, machine,
    evidence.
  - Health checks: `GET /health` and `GET /api/v1/health`.
- `backend/app/config.py`: `Settings` reads all settings from environment variables;
  `get_settings()` returns them.
- `backend/app/db.py`: `get_engine()`, `new_session()`, and `get_db()`, which gives one
  database session per request.
- `backend/app/errors.py`
  - `ApiError` and `error_body()`: one JSON error shape, `{"error": {"code", "message"}}`.
  - Helper errors: `not_found()`, `unauthorized()`, `forbidden()`, `validation_error()`.
  - `install_error_handlers()` connects them to the app.
- `backend/app/routers/`: one file per area.
- `backend/pyproject.toml` and `backend/uv.lock`: Python 3.12 and the exact package versions.

**Web files:** none.

**Database:** none (the schema is S1-4).

**Tests**
- `backend/tests/test_hosting.py`
  - `test_root_health_check_answers_without_the_database`
  - `test_cors_allows_the_web_origin_from_the_environment`
- `backend/tests/conftest.py` starts the app with a test database and a fake Supabase
  (`backend/tests/fake_supabase.py`).

**How it works**
`create_app()` makes one FastAPI application and attaches every router under `/api/v1`. All
settings, such as the database address and keys, come from environment variables, so there
are no secrets in the code. Every request gets its own database session from `get_db()`.
Every error goes through `ApiError`, so the web app always receives the same error format.

**Likely evaluator questions**
- *Why FastAPI?* It is fast and checks request data automatically with Pydantic. It also
  writes the Swagger documentation for us.
- *Where do settings come from?* From environment variables, read in `config.py`. The real
  values are in `backend/.env`, which is not in Git. `.env.example` shows the names.
- *How are routes organised?* There is one file per area in `app/routers/`. `main.py` adds
  them all under `/api/v1`.

---

### S1-5 Login and session handling in the backend (UP-01)

**Owner:** Talha Subhaan Wahla · **Story:** UP-01

**Backend files**
- `backend/app/routers/auth.py`
  - `POST /auth/login` → `login()`
  - `POST /auth/refresh` → `refresh()`
  - `POST /auth/logout` → `logout()`
  - Helper: `_complete_login()`
- `backend/app/auth.py`
  - `create_session()`, `rotate_session()`, `set_refresh_cookie()`, `clear_refresh_cookie()`
  - `current_caller()` checks the `Authorization: Bearer` token on every protected request.
  - Constants: `ACCESS_TOKEN_TTL` = 15 minutes, `REFRESH_TOKEN_TTL` = 7 days.
- `backend/app/crypto.py`: `new_token()` and `hash_token()`.
- `backend/app/supabase.py`: `SupabaseClient` / `HttpSupabase` check the password with
  Supabase Auth.
- `backend/app/routers/me.py`: `GET /me` returns the signed-in user and the idle timeout.

**Web files (the client side of the session)**
- `web/src/lib/auth/auth-context.tsx`: `AuthProvider`, `useAuth`.
- `web/src/lib/auth/token-store.ts`: keeps the access token in memory only.
- `web/src/lib/auth/use-idle-timeout.ts`: signs the user out after 30 minutes without
  activity. The time comes from platform settings.
- `web/src/lib/api/client.ts`: `createApiClient()`. When a request gets 401, it refreshes the
  session once and tries again.

**Database**
- `user_sessions`: hashed access and refresh tokens and their expiry times.
- `login_attempts`: every sign-in attempt.
- Both are created in `0001_initial_schema.py`.

**Tests**
- `backend/tests/test_auth.py`
  - `test_login_returns_user_token_and_httponly_refresh_cookie`
  - `test_access_token_expires_after_15_minutes_and_refresh_rotates`
  - `test_refresh_token_lasts_7_days`
  - `test_logout_ends_the_session`
  - `test_missing_or_bad_token_is_401`
  - `test_wrong_password_and_unknown_email_give_the_same_error`
- Web: `web/src/lib/auth/auth-context.test.tsx` and `web/src/lib/api/client.test.ts`.

**How it works**
1. The backend asks Supabase Auth whether the email and password are correct.
2. If they are, it creates two random tokens:
   - an access token that lasts 15 minutes, returned in the response;
   - a refresh token that lasts 7 days, sent as an `HttpOnly` cookie that JavaScript cannot
     read.
3. Only hashes of the tokens are saved in `user_sessions`, so a database leak does not give
   working tokens.
4. When the access token expires, the web app calls `/auth/refresh`. Both tokens are then
   replaced (rotation).
5. Logout deletes the session row and clears the cookie.

**Likely evaluator questions**
- *Why two tokens?* The short access token limits the damage if it is stolen. The refresh
  cookie keeps the user signed in for up to 7 days without asking for the password again.
- *Why not say "email not found"?* A wrong email and a wrong password give the same message,
  so attackers cannot find out which emails have accounts.
- *Where is the password stored?* In Supabase Auth, hashed by Supabase. Our database never
  stores it.

---

### S1-12 Property registration and editing (UP-04)

**Owner:** Talha Subhaan Wahla · **Story:** UP-04

**Backend files**
- `backend/app/routers/properties.py`
  - `GET /properties` → `list_properties()`
  - `POST /properties` → `create_property()`
  - `GET /properties/{id}` → `get_property()`
  - `PATCH /properties/{id}` → `update_property()`
- `backend/app/cameras.py`: `own_property()` returns a property only if the caller owns it.
- `backend/app/schemas.py`: `PropertyRequest` (name, address, city; unknown fields are
  refused).

**Web files**
- Pages: `web/src/app/(app)/homeowner/properties/page.tsx`, `.../properties/new/page.tsx`
  and `.../properties/[id]/page.tsx`.
- `web/src/features/properties/properties-screens.tsx`: `PropertiesList`, `NewProperty`,
  `PropertyDetail`.
- `web/src/features/properties/property-form.tsx`: `PropertyForm`.
- `web/src/lib/validation/property.ts` and `web/src/lib/api/endpoints/properties.ts`.

**Database:** `properties` table (`owner_id`, name, address, city), in
`0001_initial_schema.py`.

**Tests**
- `backend/tests/test_properties.py`
  - `test_register_list_and_edit_properties`
  - `test_property_validation`
  - `test_homeowners_only_see_their_own_properties`
  - `test_there_is_no_property_delete`
- `web/src/features/properties/properties.test.tsx`.

**How it works**
A Homeowner can register several properties, each with a name, address and city. Every
property is saved with the owner's id. Every lookup checks that the caller is the owner;
someone else's property gives "not found". Only Homeowners can use these endpoints. There is
no delete, because the story covers only registration and editing.

**Likely evaluator questions**
- *Can a Homeowner see another person's property?* No. `own_property()` checks `owner_id`,
  and other people's properties return 404.
- *Why 404 and not 403?* 404 does not even reveal that the property exists.
- *Why no delete?* The team decided UP-04 is registration and editing only. A camera always
  belongs to a property.

---

### S1-15 Forgot password with email reset link (UP-07)

**Owner:** Talha Subhaan Wahla · **Story:** UP-07

**Backend files**
- `backend/app/routers/auth.py`
  - `POST /auth/password/forgot` → `forgot_password()`
  - `POST /auth/password/verify` → `verify_password_token()`
  - `POST /auth/password/reset` → `reset_password()`
  - Helper: `_usable_link()`
- `backend/app/mailer.py`
  - `send_password_link()` and `send_link_email()`
  - `PASSWORD_LINK_TTL` = 15 minutes
- `backend/app/schemas.py`: `password_problem()` checks the password policy (8–128
  characters, at least one letter and one number).

**Web files**
- Pages: `web/src/app/(auth)/forgot-password/page.tsx` and
  `web/src/app/(auth)/reset-password/page.tsx`.
- `web/src/features/auth/forgot-password-form.tsx`: `ForgotPasswordForm`.
- `web/src/features/auth/reset-password-form.tsx`: `ResetPasswordForm`.
- `web/src/features/auth/password-rules.tsx` and `web/src/lib/validation/password.ts`.

**Database**
- `password_links`: token hash, purpose, expiry, used time.
- `outbox_emails`: emails are saved here, not sent.
- Both are created in `0001_initial_schema.py`.

**Tests**
- `backend/tests/test_password_links.py`
  - `test_forgot_password_gives_the_same_answer_for_any_email`
  - `test_links_expire_after_15_minutes`
  - `test_reset_link_sets_a_new_password_once`
  - `test_a_new_link_replaces_the_old_one`
  - `test_reset_signs_out_everywhere_and_clears_a_lockout`
  - `test_deactivated_accounts_get_no_reset_email`
- Web: `web/src/features/auth/password-reset-screens.test.tsx` and
  `web/src/mocks/handlers/password.test.ts`.

**How it works**
1. The user enters their email. The answer is always the same, whether or not the account
   exists.
2. For a real, non-deactivated account, the backend makes a one-time link that expires after
   15 minutes and "emails" it. Only the hash of the link's token is saved.
3. When the link is opened, the page checks it with `/auth/password/verify`.
4. `/auth/password/reset` sets the new password in Supabase Auth, marks the link as used and
   signs the user out on all devices.

**Likely evaluator questions**
- *Is the email really sent?* Not yet. The team decided to save emails in the `outbox_emails`
  table until an email provider is chosen. Run `python -m app.cli outbox` to read them.
- *Can a link be used twice?* No. It is marked as used, a newer link replaces older ones, and
  it expires after 15 minutes.
- *Why the same answer for unknown emails?* So nobody can find out which emails have
  accounts.

---

### S1-22 Security baseline: HTTPS, input validation, secrets server-side (NFR-03)

**Owner:** Talha Subhaan Wahla · **Story:** NFR-03

**Backend files**
- `backend/app/main.py`
  - `security_headers` middleware: `X-Content-Type-Options`, `Referrer-Policy`,
    `Cache-Control: no-store`.
  - It also adds `Strict-Transport-Security` (forces HTTPS) when `COOKIE_SECURE` is on.
  - CORS allows only the web app's address (`WEB_ORIGIN`).
- `backend/app/auth.py`: `set_refresh_cookie()`. The cookie is `HttpOnly`, `SameSite=Lax`, and
  `Secure` in production.
- `backend/app/schemas.py`: Pydantic checks every input.
  - Models built on `Strict` (`extra="forbid"`) refuse unknown fields.
  - `email()`, `password_problem()` and `rtsp_url()` check the values.
- `backend/app/crypto.py`
  - `encrypt_camera_secret()` / `decrypt_camera_secret()`
  - `encrypt_session_secret()` / `decrypt_session_secret()`
  - Both use Fernet encryption.
- `backend/app/supabase.py`: the only code that uses the Supabase secret key.
- `backend/.env.example` and `.gitignore`: real keys stay in `.env`, which is not committed.

**Web files**
- `web/src/lib/validation/*.ts` (zod schemas) check forms before they are sent.
- `web/.env.example`: only `NEXT_PUBLIC_*` values reach the browser; no secrets.

**Database:** RLS (row-level security) is switched on for every table in
`0001_initial_schema.py`, with no public policies. The browser never talks to the database.

**Tests**
- `backend/tests/test_no_secrets.py`
  - `test_credentials_never_appear_in_any_client_response`
  - `test_no_client_response_schema_has_credential_fields`
- `backend/tests/test_database.py`: `test_rls_is_on_for_every_public_table`.
- `backend/tests/test_hosting.py`
  - `test_production_cookie_is_secure`
  - `test_docker_image_never_contains_env_files_or_tests`
- `backend/tests/test_cameras.py`: `test_credentials_are_stored_encrypted`.

**How it works**
Every request body is checked by Pydantic before our code runs, and unknown fields are
refused. Secrets (Supabase keys, encryption keys) live only in server environment variables.
Camera addresses and passwords are encrypted before they are saved and never sent back. In
production the cookie is `Secure` and HSTS tells browsers to use HTTPS only.

**Likely evaluator questions**
- *Where is HTTPS configured?* The hosting provides it: Vercel for the web app, and later
  Azure for the backend. The backend adds HSTS and Secure cookies in production. On a local
  computer it runs on plain HTTP.
- *What if someone sends extra fields, like `role: "Administrator"`?* Strict models refuse
  unknown fields with a validation error.
- *How do you know no credentials leak?* `test_no_secrets.py` searches every client response
  for the saved camera address and password.

---

## Muhammad Talha

### S1-1 GitHub repository, branches and PR rules

**Owner:** Muhammad Talha · **Story:** none (setup)

**Files**
- `.github/pull_request_template.md`: every PR lists its stories, its tests, and a checklist
  (no secrets, no camera credentials sent to clients, only the two roles).
- `.github/workflows/ci.yml`: GitHub Actions runs on every pull request and on pushes to
  `main`.
  - Web: lint, typecheck, test, build.
  - Backend: lint, typecheck, test.
- `.gitignore`: keeps `.env` files, keys, `node_modules` and similar files out of Git.
- `.gitattributes`.
- `CLAUDE.md`: project facts and team rules.

**Branches in the repository now:** `main`, `sprint-2`, `backend`, `ui-prototype`. There is
no `sprint-1` branch. Sprint 1 commits went straight to `main`, with Jira keys in the
messages, e.g. "KAN-44: set up Next.js web app…".

**Web / backend / database:** not applicable.

**Tests:** CI itself runs all tests on every PR.

**How it works**
The repository has a fixed layout: `web/`, `backend/` and `docs/`. Each pull request uses the
template, so reviewers can check the security rules. GitHub Actions runs every check
automatically; a red check means the PR should not be merged. The team works on one branch
per sprint and merges it into `main` at the end of the sprint.

**Likely evaluator questions**
- *How do you stop broken code reaching main?* CI runs lint, typecheck, tests and the build on
  every PR. The PR template asks how the change was tested.
- *Are there branch protection rules?* Those are set on github.com, not in the files. Show
  them in the repository's Settings → Branches if they are switched on.
- *How do you keep secrets out?* `.gitignore` ignores `.env` files, and the PR checklist has
  "No secrets committed".

---

### S1-4 PostgreSQL schema for users and roles (UP-01..03)

**Owner:** Muhammad Talha · **Stories:** UP-01, UP-02, UP-03

**Backend files**
- `backend/app/models.py`
  - `Profile` → table `profiles`: id, role, full name, email, phone, status, failed login
    count, locked until, 2FA fields.
  - `UserPreferences`, `UserSession`, `MfaChallenge`, `PasswordLink`, `LoginAttempt`,
    `AuditEntry`, `OutboxEmail`.
- `backend/alembic/versions/0001_initial_schema.py`: creates every table and switches on RLS.
- `backend/alembic/env.py` and `backend/alembic.ini`.

**Web files:** the matching TypeScript types are in `web/src/lib/api/types.ts`.

**Database**
- Main tables: `profiles`, `user_preferences`, `user_sessions`, `mfa_challenges`,
  `password_links`, `login_attempts`, `audit_log`, `outbox_emails`.
- Rules in the database itself:
  - `role in ('Administrator','Homeowner')`
  - `status in ('invited','active','deactivated')`
  - `email = lower(email)`

**Tests**
- `backend/tests/test_database.py`
  - `test_models_and_migrations_agree`
  - `test_rls_is_on_for_every_public_table`

**How it works**
Supabase Auth keeps the login identity (email and password). Our `profiles` row uses the same
id and stores the app data: role, status, name and phone. The role can only be
"Administrator" or "Homeowner", and the database enforces this with a check constraint.
Alembic creates the tables from the migration file, so every database gets the same
structure.

**Likely evaluator questions**
- *Why a separate `profiles` table and not just Supabase users?* Supabase stores login data.
  Our own fields (role, status, lockout) belong in our database, where we control them.
- *How do you change the schema?* With a new Alembic migration file. `alembic upgrade head`
  applies it, and the test checks the models and migrations match.
- *What is RLS for?* Row-level security blocks direct access to the tables through Supabase.
  Only our backend, with its own connection, reads and writes them.

---

### S1-6 Role-based access, Administrator and Homeowner (UP-03)

**Owner:** Muhammad Talha · **Story:** UP-03

**Backend files**
- `backend/app/auth.py`
  - `current_caller()` finds the user from the token.
  - `_role()` builds the role checks.
  - `Admin` and `HomeownerUser` are FastAPI dependencies that endpoints use, e.g.
    `def create_homeowner(admin: Admin, ...)`.
  - `AnyUser` / `CurrentCaller` are for endpoints that any role may use.
- Every route in `backend/app/routers/admin.py` uses `Admin`.
- The properties and cameras routes use `HomeownerUser`.

**Web files**
- `web/src/components/layout/guards.tsx`: `RequireAuth`, `RoleGuard`, `RoleRedirect`.
- `web/src/app/(app)/admin/layout.tsx` wraps all admin pages in
  `<RoleGuard role="Administrator">`.
- `web/src/app/(app)/homeowner/layout.tsx` uses `<RoleGuard role="Homeowner">`.
- `web/src/lib/auth/auth-context.tsx`: `homePathFor()` sends each role to its own home page.

**Database:** `profiles.role`, with its check constraint (S1-4).

**Tests**
- `backend/tests/test_admin.py`
  - `test_admin_routes_refuse_homeowners_and_anonymous`
  - `test_homeowner_routes_refuse_administrators_and_anonymous`
  - `test_admin_cannot_manage_administrators_through_homeowner_routes`
- `web/src/components/layout/role-routing.test.tsx`, including "the API itself refuses the
  wrong role (the real protection)".

**How it works**
Every protected endpoint asks FastAPI for `Admin` or `HomeownerUser`. That check reads the
token, finds the user and compares the role. A wrong role gets 403, and no token gets 401. The
web app also hides the other role's pages, but that is only for convenience: the backend check
is the real protection.

**Likely evaluator questions**
- *What if a Homeowner types an admin URL?* The web `RoleGuard` blocks the page. Even if they
  call the API directly, the backend answers 403.
- *Where is the role stored?* In `profiles.role`. Users cannot change their own role; there is
  no endpoint for it.
- *Why only two roles?* That is the project scope: Administrator and Homeowner.

---

### S1-14 Platform settings page and API (UP-06)

**Owner:** Muhammad Talha · **Story:** UP-06

**Backend files**
- `backend/app/routers/admin.py`
  - `GET /admin/settings` → `get_settings_()`
  - `PATCH /admin/settings` → `update_settings()`
  - `GET /admin/audit-log` → `audit_log()`
- `backend/app/views.py`: `platform_settings()` loads the one settings row.
- `backend/app/audit.py`: `add_audit()` and `diff()`, which records "from → to" values.
- `backend/app/schemas.py`: `UpdateSettingsRequest`, which checks the ranges.

**Web files**
- Page: `web/src/app/(app)/admin/settings/page.tsx` →
  `web/src/features/settings/platform-settings.tsx` (`PlatformSettingsPage`).
- Audit page: `web/src/app/(app)/admin/audit-log/page.tsx` →
  `web/src/features/audit/audit-log-table.tsx` (`AuditLogTable`).
- `web/src/lib/validation/settings.ts` and `web/src/lib/api/endpoints/settings.ts`.

**Database**
- `platform_settings`: exactly one row (`id = 1`), with range checks.
- `audit_log`.

**Tests**
- `backend/tests/test_admin.py`: `test_platform_settings_ranges_and_audit`.
- `backend/tests/test_database.py`: `test_platform_settings_defaults_and_ranges`.
- `web/src/features/settings/platform-settings.test.tsx`.

**How it works**
There is one settings row with three values:

| Setting | Default | Range |
|---|---|---|
| Retention | 30 days | 7–90 days |
| Idle timeout | 30 minutes | 15–120 minutes |
| Alert cooldown | 5 minutes | 1–30 minutes |

Only an Administrator can read or change it. Values outside the range are refused by the API
and also by the database. Every change writes an audit entry with the old and the new value.
A new idle timeout reaches signed-in users on their next page load, through `GET /me`.

**Likely evaluator questions**
- *What stops someone setting retention to 1000 days?* The API schema refuses it, and the
  database check constraint refuses it too.
- *How can you see who changed a setting?* In the audit log page. Each entry has who, when,
  and the before and after values.
- *How does the idle timeout reach users?* `GET /me` returns it, and the web app's
  `useIdleTimeout` uses it.

---

### S1-16 Account lock after failed logins (UP-08)

**Owner:** Muhammad Talha · **Story:** UP-08

**Backend files**
- `backend/app/auth.py`
  - `check_locked()`, `record_failure()`, `record_success()`, `locked_error()`
  - Constants: `MAX_FAILED_LOGINS` = 5, `LOCK_DURATION` = 15 minutes.
- `backend/app/routers/auth.py`: `login()` and `login_totp()` call these. The helper `_fail()`
  counts a failure and saves the attempt.

**Web files**
- Page: `web/src/app/(auth)/account-locked/page.tsx` →
  `web/src/features/auth/account-locked.tsx` (`AccountLocked`, `accountLockedPath`).
- `web/src/features/auth/login-form.tsx` opens that page when it gets `ACCOUNT_LOCKED`.
- Mock version of the same rule: `web/src/mocks/lockout.ts`.

**Database**
- `profiles.failed_login_count` and `profiles.locked_until`.
- `login_attempts`: a log of every attempt.

**Tests**
- `backend/tests/test_auth.py`
  - `test_five_failed_logins_lock_the_account_for_15_minutes`
  - `test_a_successful_login_resets_the_failure_count`
  - `test_wrong_2fa_codes_count_toward_the_same_lockout`
  - `test_lockout_shows_on_the_homeowner_list_for_the_admin`
- `web/src/features/auth/account-lock.test.tsx`.

**How it works**
Each wrong password or wrong 2FA code adds 1 to `failed_login_count`. On the 5th failure,
`locked_until` is set to 15 minutes from now, and the API answers 423 with the unlock time.
While the account is locked, even the correct password is refused. After 15 minutes the lock
ends by itself. A successful login resets the counter.

**Likely evaluator questions**
- *Do wrong 2FA codes count?* Yes. The team decided they count toward the same 5 attempts.
- *Can an Administrator unlock early?* Reactivating an account clears the lock (S1-17). A
  password reset also clears it.
- *Why not lock forever?* That would let attackers block real users on purpose. 15 minutes
  slows down guessing.

---

### S1-21 Camera connection test (CM-03)

**Owner:** Muhammad Talha · **Story:** CM-03

**Backend files**
- `backend/app/routers/cameras.py`: `POST /cameras/{id}/test` → `test_camera()`. It queues a
  job and answers 202.
- `backend/app/routers/machine.py`: endpoints for the on-premises machine, protected by a
  machine token (`current_machine()`).
  - `GET /machine/jobs` → `pending_jobs()`
  - `POST /machine/jobs/{id}/result` → `job_result()`
- `backend/app/cameras.py`
  - `pending_job()`, `expire_stale_jobs()`, `finish_job()`, `apply_health()`
  - `TEST_MESSAGES` holds the result messages.
- `backend/scripts/onprem_simulator.py`: a **simulator** that stands in for the on-premises
  machine. The real machine does not exist yet.

**Web files**
- `web/src/features/cameras/camera-test-panel.tsx`: "Test connection" on the camera page.
- `web/src/features/cameras/camera-detail.tsx`.

**Database**
- `camera_jobs`: kind, status, message, requested and completed times.
- `onprem_machines`: a hashed token per property.

**Tests**
- `backend/tests/test_cameras.py`
  - `test_connection_test_is_answered_by_the_machine`
  - `test_a_test_nobody_answers_fails_after_the_timeout`
- `backend/tests/test_live_and_machine.py`:
  `test_machine_needs_its_token_and_sees_only_its_property`
- `web/src/features/cameras/test-camera.test.tsx`.

**How it works**
The cloud cannot reach a camera inside a home network. So when the Homeowner clicks "Test
connection", the backend only saves a job. The on-premises machine in the home asks for
pending jobs, tries the camera, and reports back. The result is ok, no response, or wrong
password. The web page shows "Testing…" until the result arrives. If nobody answers in time,
the test fails with a clear message.

**Likely evaluator questions**
- *Why doesn't the backend test the camera itself?* The camera is on a private home network.
  Only a machine inside that network can reach it.
- *Is the test real?* The backend side and the machine endpoints are real. The machine is
  simulated by `scripts/onprem_simulator.py` until the on-premises software is built.
- *How does the machine prove who it is?* It has its own token, and only the hash is stored.
  It only sees cameras of its own property.

---

## Usman Shamoon

### S1-2 Jira project, epics and Sprint 1 board

**Owner:** Usman Shamoon · **Story:** none (planning)

**There is no code for this task.** Jira is managed on the Jira website (project `KAN`). The
only link to it in the repository is the story-to-Jira key table in `CLAUDE.md`. Early
commit messages also carry Jira keys, e.g. "KAN-44: set up Next.js web app…".

**Likely evaluator questions**
- *How do stories map to Jira?* Each story has a Jira key, e.g. UP-01 = KAN-30 and CM-01 =
  KAN-40. The table is in `CLAUDE.md`.
- *How did you track the sprint?* On the Jira Sprint 1 board. Show it in the browser.

---

### S1-8 Web app scaffolding and login page (UP-01)

**Owner:** Usman Shamoon · **Story:** UP-01

**Web files**
- Project setup:
  - `web/package.json`: Next.js, React, TypeScript, Tailwind.
  - `web/next.config.ts`, `web/tsconfig.json`, `web/eslint.config.mjs`,
    `web/vitest.config.mts`.
- Layouts:
  - `web/src/app/layout.tsx`: the root layout.
  - `web/src/app/(auth)/layout.tsx` with `web/src/components/layout/auth-shell.tsx`: the
    sign-in pages.
  - `web/src/app/(app)/layout.tsx` with `web/src/components/layout/app-shell.tsx`: the app
    pages after sign-in.
- Login page: `web/src/app/(auth)/login/page.tsx` →
  `web/src/features/auth/login-form.tsx` (`LoginForm`, `loginErrorMessage`).
- Shared UI: `web/src/components/ui/` (`button.tsx`, `field.tsx`, `alert.tsx`, `card.tsx`, …).
- Settings: `web/src/lib/config.ts` (mock or live mode).
- Mock API: `web/src/mocks/` (`db.ts`, `handlers/auth.ts`, `browser.ts`).

**Backend / database:** none (the login API is S1-5).

**Tests**
- `web/src/features/auth/login-form.test.tsx`
  - "shows validation messages for empty fields"
  - "shows a generic error for wrong credentials"
  - "signs a Homeowner in and opens the Homeowner area"
  - "has a link to the forgot-password page and no sign-up link"
- `web/src/lib/config.test.ts` and `web/src/components/layout/auth-shell.test.tsx`.

**How it works**
The web app uses the Next.js App Router: each folder in `src/app` is a page address. The
login form checks the email and password fields first, then calls the API. When sign-in
succeeds, each role goes to its own area (Administrator or Homeowner). There is no sign-up
link, because only Administrators create accounts. In mock mode, a fake API in the browser
answers, so the screens could be built before the backend.

**Likely evaluator questions**
- *Why build the web app before the backend?* The team decided "frontend first". A typed API
  client plus a mock API let the screens be built and tested early. One setting switches to
  the real backend.
- *Where is the login validation?* In `login-form.tsx` (zod), and again on the backend
  (Pydantic).
- *Why no sign-up?* Homeowner accounts are created by an Administrator only (UP-02).

---

### S1-11 Test cases for login and role-based access

**Owner:** Usman Shamoon · **Story:** UP-01, UP-03 (testing)

**Backend tests**
- `backend/tests/test_auth.py`: 18 tests, for example:
  - `test_login_requires_email_and_password`
  - `test_wrong_password_and_unknown_email_give_the_same_error`
  - `test_deactivated_account_cannot_sign_in`
  - `test_invited_user_without_password_cannot_sign_in`
  - `test_2fa_login_needs_the_code`
  - `test_supabase_down_is_a_503_and_does_not_count_as_a_failure`
- `backend/tests/test_admin.py`
  - `test_admin_routes_refuse_homeowners_and_anonymous`
  - `test_homeowner_routes_refuse_administrators_and_anonymous`
- Test setup: `backend/tests/conftest.py` and `backend/tests/fake_supabase.py`.

**Web tests**
- `web/src/features/auth/login-form.test.tsx`
- `web/src/components/layout/role-routing.test.tsx`
- `web/src/mocks/handlers/auth.test.ts`
- `web/src/lib/auth/auth-context.test.tsx`

**How it works**
The backend tests run against a real PostgreSQL in Docker, plus a fake Supabase, so they never
touch the real project. They check every login rule: correct login, wrong password, locked,
deactivated, 2FA, and expired tokens. The web tests render the real screens and click through
them like a user. The role tests check that each role is blocked from the other role's pages
and API.

**Likely evaluator questions**
- *Do tests use the real Supabase?* No. `fake_supabase.py` stands in for it. An optional smoke
  test (`tests/smoke/`) exists for the real project and only runs by hand.
- *How many tests are there?* Run `uv run pytest` and `npm test` to show the current numbers.
  CI runs them on every PR.
- *How do you test time, like 15-minute expiry?* The tests move a fake clock forward
  (`backend/app/clock.py` in the backend, `web/src/mocks/clock.ts` on the web).

---

### S1-13 Profile update and change password (UP-05)

**Owner:** Usman Shamoon · **Story:** UP-05

**Backend files**
- `backend/app/routers/me.py`
  - `GET /me` → `get_me()`
  - `PATCH /me` → `update_me()`
  - `POST /me/password` → `change_password()`
  - Helper: `_check_password()`
- `backend/app/auth.py`: `revoke_all_sessions(..., keep=...)`.

**Web files**
- Pages: `web/src/app/(app)/account/profile/page.tsx` → `features/account/profile-form.tsx`
  (`ProfileForm`).
- `web/src/app/(app)/account/password/page.tsx` → `features/account/change-password-form.tsx`
  (`ChangePasswordForm`).
- `web/src/lib/validation/profile.ts` and `web/src/lib/validation/password.ts`.

**Database:** `profiles` (full name, phone, `password_set_at`) and `user_sessions`.

**Tests**
- `backend/tests/test_me.py`
  - `test_profile_update_name_and_phone`
  - `test_users_cannot_change_their_own_email`
  - `test_profile_validation_messages`
  - `test_change_password_needs_the_current_password`
  - `test_change_password_keeps_this_session_and_ends_the_others`
- `web/src/features/account/account-screens.test.tsx`.

**How it works**
Users can change their full name and phone. The email is read-only; only an Administrator
can change it. To change the password, the current password is checked first with Supabase.
The new one must follow the policy: 8–128 characters, with a letter and a number. After a
change the user stays signed in on this device, and all their other sessions are ended.

**Likely evaluator questions**
- *Why can't users change their own email?* It is the login identity. The team decided only
  an Administrator can change it.
- *Why sign out the other devices?* If someone else knew the old password, they lose access
  straight away.
- *Where is the password policy checked?* In both places: `password.ts` on the web and
  `password_problem()` on the backend.

---

### S1-18 Two-factor authentication (UP-10)

**Owner:** Usman Shamoon · **Story:** UP-10

**Backend files**
- `backend/app/routers/me.py`
  - `POST /me/totp/setup` → `totp_setup()`
  - `POST /me/totp/enable` → `totp_enable()`
  - `POST /me/totp/disable` → `totp_disable()`
- `backend/app/routers/auth.py`: `POST /auth/login/totp` → `login_totp()`. This is the second
  login step, after `login()` answers `totp_required`.
- `backend/app/routers/admin.py`: `POST /admin/homeowners/{id}/reset-2fa` →
  `reset_two_factor()`, for recovery.
- `backend/app/supabase.py`: `mfa_enroll`, `mfa_challenge_and_verify`, `admin_list_factors`,
  `admin_delete_factor`.

**Web files**
- Settings page: `web/src/app/(app)/account/security/page.tsx` →
  `features/account/two-factor-settings.tsx` (`TwoFactorSettings`, which shows the QR code).
- Login step: `web/src/app/(auth)/login/2fa/page.tsx` → `features/auth/two-factor-form.tsx`
  (`TwoFactorForm`).
- Mock TOTP: `web/src/mocks/totp.ts`.

**Database**
- `profiles.totp_enabled`, `totp_factor_id`, `totp_pending_factor_id`.
- `mfa_challenges`: the pending second login step, which expires after 5 minutes.

**Tests**
- `backend/tests/test_me.py`
  - `test_two_factor_setup_enable_and_disable`
  - `test_restarting_setup_replaces_the_unconfirmed_factor`
  - `test_administrators_can_use_2fa_too`
- `backend/tests/test_auth.py`
  - `test_2fa_login_needs_the_code`
  - `test_wrong_2fa_codes_count_toward_the_same_lockout`
  - `test_2fa_step_expires_after_5_minutes`
- `backend/tests/test_admin.py`: `test_admin_resets_a_homeowners_2fa`.
- Web: `features/account/two-factor-settings.test.tsx`, `features/auth/two-factor-form.test.tsx`
  and `mocks/totp.test.ts`.

**How it works**
1. The user starts setup and scans a QR code with an authenticator app, such as Google
   Authenticator.
2. They type one 6-digit code to confirm, and 2FA is switched on. Supabase Auth stores the
   secret.
3. From then on, after a correct password, login asks for the current code. The pending step
   lasts 5 minutes, and wrong codes count toward the lockout.
4. If a user loses their phone, an Administrator can switch their 2FA off. This is recorded
   in the audit log.

**Likely evaluator questions**
- *Is 2FA required?* No. It is optional for every user, Administrators included.
- *What if the phone is lost?* An Administrator resets 2FA from the Homeowner page. There are
  no backup codes (team decision).
- *Does the browser talk to Supabase?* No. The backend handles every 2FA call, so the browser
  never sees Supabase.

---

### S1-23 Code structure, API documentation and PR reviews (NFR-06)

**Owner:** Usman Shamoon · **Story:** NFR-06

**Files**
- API documentation: `backend/app/main.py` sets `docs_url="/docs"` and
  `openapi_url="/openapi.json"`, so Swagger is at http://localhost:8000/docs.
- Code structure:
  - `backend/app/routers/` has one file per area.
  - `web/src/features/` has one folder per area.
  - `web/src/lib/api/` is the typed API client.
  - Screens call `web/src/lib/api/endpoints/*.ts`, never `fetch` directly.
- Reviews: `.github/pull_request_template.md` and `.github/workflows/ci.yml`.
- Docs: `README.md`, `web/README.md`, `backend/README.md`, `docs/design/DESIGN.md`.

**Tests:** CI runs lint, typecheck and tests for both the web app and the backend.

**How it works**
The code is split by feature, so each person can find their part quickly. FastAPI writes the
API documentation from the code, so it is always up to date. The web app reaches the API
through one typed client, which keeps error handling and token refresh in one place. Every
change goes through a pull request with a template and automatic checks.

**Likely evaluator questions**
- *Where is the API documentation?* Start the backend and open `/docs`. FastAPI generates it.
- *How are PRs reviewed?* With the PR template checklist, the CI checks, and a teammate's
  review on GitHub.
- *Why one API client?* So errors, tokens and refresh are handled the same way everywhere.

---

## Shahbaz Khan

### S1-7 Homeowner account management API (UP-02)

**Owner:** Shahbaz Khan · **Story:** UP-02

**Backend files**
- `backend/app/routers/admin.py`
  - `GET /admin/homeowners` → `list_homeowners()`: search, status filter, pages.
  - `POST /admin/homeowners` → `create_homeowner()`
  - `GET /admin/homeowners/{id}` → `get_homeowner()`
  - `PATCH /admin/homeowners/{id}` → `update_homeowner()`
  - `POST /admin/homeowners/{id}/deactivate` → `deactivate()`
  - `POST /admin/homeowners/{id}/send-password-link` → `resend_password_link()`
  - `GET /admin/audit-log` → `audit_log()`
- `backend/app/mailer.py`: `send_link_email()` sends the set-password link.
- `backend/app/audit.py`: `add_audit()`.
- `backend/app/views.py`: `to_homeowner()`.

**Web files**
- Pages: `web/src/app/(app)/admin/homeowners/page.tsx`, `.../homeowners/new/page.tsx` and
  `.../homeowners/[id]/page.tsx`.
- `web/src/features/homeowners/`: `homeowners-list.tsx` (`HomeownersList`),
  `new-homeowner.tsx`, `homeowner-form.tsx`, `homeowner-detail.tsx` (`HomeownerDetail`),
  `status-badge.tsx`.
- `web/src/lib/api/endpoints/homeowners.ts`: `homeownersApi`, `auditApi`.

**Database:** `profiles` (status invited / active / deactivated), `password_links`,
`audit_log`.

**Tests**
- `backend/tests/test_admin.py`
  - `test_create_homeowner_invites_through_supabase_and_emails_a_set_password_link`
  - `test_create_homeowner_validation_and_duplicate_email`
  - `test_list_search_filter_and_pages`
  - `test_update_homeowner_is_audited_and_email_changes_in_supabase`
  - `test_deactivate_ends_sessions_and_links_and_reactivate_restores`
  - `test_resend_set_password_link_only_while_invited`
- Web: `features/homeowners/homeowners-screens.test.tsx` and `mocks/handlers/homeowners.test.ts`.

**How it works**
An Administrator creates a Homeowner with a full name, a unique email and a phone number. The
backend creates the login in Supabase and emails a one-time "set your password" link that
lasts 15 minutes. There are no temporary passwords. The new account stays "invited" until the
password is set. The Administrator can edit details or deactivate the account, which signs
the person out immediately. Every action is written to the audit log.

**Likely evaluator questions**
- *Why no temporary password?* A link that works once and expires in 15 minutes is safer than
  sending a password by email.
- *What happens to a deactivated user who is signed in?* All their sessions and open links are
  ended at once, and Supabase also blocks their sign-in.
- *Can two Homeowners have the same email?* No. The API checks it, and the database has a
  unique email column.

---

### S1-9 Mobile app scaffolding and login screen (UP-01)

**Owner:** Shahbaz Khan · **Story:** UP-01

**There is no mobile code in this repository.** There is no `mobile/` folder, no Expo
project and no React Native files. The root README lists `mobile/` as "planned", and the team
decision in `CLAUDE.md` is "Expo mobile comes after web".

If the mobile app exists somewhere else (another repository or a local folder), show it from
there. It is not part of this codebase.

**Likely evaluator questions**
- *Where is the mobile app?* It is not in this repository yet. Say honestly where the work is.
- *Will it use the same API?* Yes. It is planned to call the same FastAPI endpoints as the web
  app, e.g. `POST /auth/login`.

---

### S1-10 Web and mobile login connected to the backend (UP-01)

**Owner:** Shahbaz Khan · **Story:** UP-01

**Web part (exists)**
- `web/src/lib/config.ts`: `NEXT_PUBLIC_API_MODE=live` switches from the mock to the real
  backend, and `NEXT_PUBLIC_API_BASE_URL` gives its address.
- `web/src/lib/api/client.ts`: `createApiClient()` sends the bearer token, and on a 401 it
  refreshes once and retries.
- `web/src/lib/api/errors.ts`: turns backend errors into `ApiError` with a `code`.
- `web/src/lib/api/endpoints/auth.ts`: `login`, `loginWithTotp`, `logout`, `getMe`.
- `web/next.config.ts`: on Vercel it forwards `/api/...` to the backend (`BACKEND_URL`).
- Backend side: CORS in `backend/app/main.py`, which allows the web address from
  `WEB_ORIGIN`.

**Mobile part:** no code in this repository (see S1-9).

**Tests**
- `web/src/lib/api/client.test.ts`
  - "refreshes the token once on 401 and retries the request"
  - "signs out and throws UNAUTHORIZED when refresh fails"
- `web/src/lib/api/errors.test.ts`.
- `web/src/lib/config.test.ts`: "switches to the live API with one setting".
- `web/src/next-config.test.ts`.
- `backend/tests/test_hosting.py`: `test_cors_allows_the_web_origin_from_the_environment`.

**How it works**
The web app has one typed API client. In mock mode a fake API answers; in live mode the same
client calls FastAPI. The backend returns exactly the same data shapes as the mock, so no
screen had to change. The access token is kept in memory and the refresh token in an
`HttpOnly` cookie. When the access token runs out, the client refreshes it automatically.

**Likely evaluator questions**
- *How do you switch from mock to the real backend?* Set `NEXT_PUBLIC_API_MODE=live` in
  `web/.env.local` and restart the app.
- *Why is the cookie safe from scripts?* It is `HttpOnly`, so JavaScript cannot read it, and
  the backend sets it.
- *Is the mobile login connected?* Not in this repository; only the web login is.

---

### S1-17 Reactivation of Homeowner accounts (UP-09)

**Owner:** Shahbaz Khan · **Story:** UP-09

**Backend files**
- `backend/app/routers/admin.py`: `POST /admin/homeowners/{id}/reactivate` → `reactivate()`.

**Web files**
- `web/src/features/homeowners/homeowner-detail.tsx`: the "Reactivate" button, with a
  confirmation dialog (`web/src/components/ui/confirm-dialog.tsx`).

**Database:** `profiles.status`, `failed_login_count`, `locked_until`; `audit_log`.

**Tests**
- `backend/tests/test_admin.py`
  - `test_deactivate_ends_sessions_and_links_and_reactivate_restores`
  - `test_reactivating_someone_who_never_set_a_password_goes_back_to_invited`
  - `test_reactivate_clears_a_lockout`
- `web/src/features/homeowners/reactivate.test.tsx`.

**How it works**
Only a deactivated account can be reactivated. The backend lifts the Supabase block and sets
the status back to "active". If the person never set a password, it goes back to "invited"
instead. The lockout counter is cleared too. The action needs a confirmation click and is
written to the audit log.

**Likely evaluator questions**
- *What if they never set a password?* The status returns to "invited", and the Administrator
  can resend the set-password link.
- *Can a Homeowner reactivate themselves?* No. The endpoint is Administrator-only.
- *Is it recorded?* Yes, as "homeowner.reactivated" in the audit log.

---

### S1-19 Add camera with secure credential storage (CM-01)

**Owner:** Shahbaz Khan · **Story:** CM-01

**Backend files**
- `backend/app/routers/cameras.py`: `POST /cameras` → `create_camera()`, and `GET /cameras` →
  `list_cameras()`.
- `backend/app/cameras.py`
  - `set_credentials()` encrypts the RTSP address, username and password.
  - `credentials_of()` decrypts them, on the server only.
  - `check_duplicate()`.
- `backend/app/crypto.py`: `encrypt_camera_secret()` and `decrypt_camera_secret()` (Fernet,
  with the key `CAMERA_CREDENTIALS_KEY`).
- `backend/app/schemas.py`
  - `CreateCameraRequest` and `rtsp_url()` (only `rtsp://` or `rtsps://`).
  - `CameraOut` has no credential fields on purpose.

**Web files**
- Pages: `web/src/app/(app)/homeowner/cameras/page.tsx` and `.../cameras/new/page.tsx`.
- `web/src/features/cameras/new-camera.tsx` (`NewCamera`) and `cameras-list.tsx`
  (`CamerasList`).
- `web/src/lib/validation/camera.ts`: `newCameraSchema`, `rtspUrlSchema`.
- `web/src/lib/api/endpoints/cameras.ts`: `camerasApi`.

**Database**
- `cameras`: name, property, status. No secrets.
- `camera_credentials`: the encrypted columns `rtsp_url_enc`, `username_enc`, `password_enc`.
- `ai_settings`.

**Tests**
- `backend/tests/test_cameras.py`
  - `test_add_camera_defaults`
  - `test_credentials_are_stored_encrypted`
  - `test_rtsp_address_rules`
  - `test_camera_must_go_to_one_of_my_properties`
- `backend/tests/test_no_secrets.py` (both tests).
- `web/src/features/cameras/add-camera.test.tsx`.

**How it works**
The Homeowner enters the camera name, its property, the RTSP address, a username and a
password. These are sent to the backend once. The backend encrypts the address, username and
password before saving them, in a separate table. The API never sends them back, so the
camera page shows "connection details saved" but never the values. A camera can only be added
to one of the Homeowner's own properties.

**Likely evaluator questions**
- *Can the web app ever see the camera password?* No. No response type has those fields, and
  `test_no_secrets.py` checks every response.
- *What if the database is stolen?* The credentials are encrypted, and the key is in the
  server's environment, not in the database.
- *Why a separate table for credentials?* It keeps secrets apart from normal camera data, so
  everyday queries never touch them.

---

### S1-20 Edit and remove camera (CM-02)

**Owner:** Shahbaz Khan · **Story:** CM-02

**Backend files**
- `backend/app/routers/cameras.py`
  - `PATCH /cameras/{id}` → `update_camera()`: name, location label, property.
  - `DELETE /cameras/{id}` → `delete_camera()`
  - `GET /cameras/{id}` → `get_camera()`
  - `POST /cameras/{id}/connection-change` → `change_connection()`: "Replace credentials".
    The new details are used only after a passing test.
- `backend/app/cameras.py`: `own_camera()` finds the camera only if the caller owns it.

**Web files**
- Page: `web/src/app/(app)/homeowner/cameras/[id]/page.tsx` →
  `web/src/features/cameras/camera-detail.tsx` (`CameraDetail`).
- `web/src/features/cameras/camera-edit.tsx`: `CameraDetailsForm`, and
  `UpdateConnectionForm` with empty credential fields.
- `web/src/components/ui/confirm-dialog.tsx`: confirmation before removing.

**Database:** `cameras`, `camera_credentials` and `camera_jobs`. Deleting a camera also
removes its evidence files.

**Tests**
- `backend/tests/test_cameras.py`
  - `test_edit_name_location_and_property`
  - `test_delete_camera`
  - `test_cameras_of_other_homeowners_are_not_found`
  - `test_connection_change_applies_only_after_a_passing_test`
  - `test_rejected_candidate_details_are_deleted`
- `backend/tests/test_evidence.py`: `test_deleting_a_camera_deletes_its_files`.
- Web: `features/cameras/edit-camera.test.tsx`, `remove-camera-refetch.test.tsx` and
  `update-connection.test.tsx`.

**How it works**
The Homeowner can rename a camera, change its location label or move it to another of their
own properties. New credentials are never pre-filled: "Replace credentials" starts with empty
fields, and the new details are used only after the on-premises machine tests them
successfully. Removing a camera needs a confirmation. It deletes the camera, its encrypted
credentials and its stored files.

**Likely evaluator questions**
- *Why are the credential fields empty when editing?* The UI never receives the saved
  credentials, so it cannot show them. This is a security rule.
- *Can I edit someone else's camera?* No. `own_camera()` checks the owner, and others get 404.
- *What happens to wrong new credentials?* The test fails, the old details stay, and the
  rejected ones are deleted.

---

## Summary table

| Task | Owner | Main file | Test file |
|---|---|---|---|
| S1-1 Repository, branches, PR rules | Muhammad Talha | `.github/workflows/ci.yml`, `.github/pull_request_template.md` | CI runs all tests |
| S1-2 Jira project and board | Usman Shamoon | — (no code; Jira website) | — |
| S1-3 FastAPI skeleton | Talha Subhaan Wahla | `backend/app/main.py` | `backend/tests/test_hosting.py` |
| S1-4 Users and roles schema | Muhammad Talha | `backend/app/models.py`, `backend/alembic/versions/0001_initial_schema.py` | `backend/tests/test_database.py` |
| S1-5 Login and sessions (backend) | Talha Subhaan Wahla | `backend/app/routers/auth.py`, `backend/app/auth.py` | `backend/tests/test_auth.py` |
| S1-6 Role-based access | Muhammad Talha | `backend/app/auth.py`, `web/src/components/layout/guards.tsx` | `backend/tests/test_admin.py`, `web/src/components/layout/role-routing.test.tsx` |
| S1-7 Homeowner management API | Shahbaz Khan | `backend/app/routers/admin.py` | `backend/tests/test_admin.py` |
| S1-8 Web scaffolding and login page | Usman Shamoon | `web/src/features/auth/login-form.tsx` | `web/src/features/auth/login-form.test.tsx` |
| S1-9 Mobile scaffolding and login | Shahbaz Khan | — (no mobile code in this repository) | — |
| S1-10 Login connected to backend | Shahbaz Khan | `web/src/lib/api/client.ts`, `web/src/lib/config.ts` | `web/src/lib/api/client.test.ts` (web only) |
| S1-11 Login and role tests | Usman Shamoon | `backend/tests/test_auth.py` | same, plus `web/src/components/layout/role-routing.test.tsx` |
| S1-12 Properties | Talha Subhaan Wahla | `backend/app/routers/properties.py` | `backend/tests/test_properties.py` |
| S1-13 Profile and change password | Usman Shamoon | `backend/app/routers/me.py` | `backend/tests/test_me.py` |
| S1-14 Platform settings | Muhammad Talha | `backend/app/routers/admin.py` (`/admin/settings`) | `backend/tests/test_admin.py`, `web/src/features/settings/platform-settings.test.tsx` |
| S1-15 Forgot password | Talha Subhaan Wahla | `backend/app/routers/auth.py`, `backend/app/mailer.py` | `backend/tests/test_password_links.py` |
| S1-16 Account lock | Muhammad Talha | `backend/app/auth.py` | `backend/tests/test_auth.py`, `web/src/features/auth/account-lock.test.tsx` |
| S1-17 Reactivation | Shahbaz Khan | `backend/app/routers/admin.py` (`/reactivate`) | `backend/tests/test_admin.py`, `web/src/features/homeowners/reactivate.test.tsx` |
| S1-18 Two-factor authentication | Usman Shamoon | `backend/app/routers/me.py`, `backend/app/routers/auth.py` | `backend/tests/test_me.py`, `backend/tests/test_auth.py` |
| S1-19 Add camera, secure credentials | Shahbaz Khan | `backend/app/routers/cameras.py`, `backend/app/crypto.py` | `backend/tests/test_cameras.py`, `backend/tests/test_no_secrets.py` |
| S1-20 Edit and remove camera | Shahbaz Khan | `backend/app/routers/cameras.py` | `backend/tests/test_cameras.py`, `web/src/features/cameras/edit-camera.test.tsx` |
| S1-21 Camera connection test | Muhammad Talha | `backend/app/routers/cameras.py`, `backend/app/routers/machine.py` | `backend/tests/test_cameras.py`, `web/src/features/cameras/test-camera.test.tsx` |
| S1-22 Security baseline | Talha Subhaan Wahla | `backend/app/main.py`, `backend/app/schemas.py`, `backend/app/crypto.py` | `backend/tests/test_no_secrets.py`, `backend/tests/test_database.py` |
| S1-23 Code structure, API docs, PRs | Usman Shamoon | `backend/app/main.py` (`/docs`), `.github/pull_request_template.md` | CI runs all tests |
