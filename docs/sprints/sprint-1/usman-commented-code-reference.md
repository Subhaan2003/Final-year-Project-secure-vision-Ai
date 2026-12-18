# Sprint 1 Commented Code Reference

> **Documentation only — not executable implementation.**
>
> This file preserves selected Sprint 1 code excerpts as comments for reference. The snippets are intentionally commented out and do not run from this Markdown file. The original source file lists Muhammad Talha, Usman Shamoon, and Shahbaz Khan; this document does not claim that every excerpt was independently implemented by Usman.
>
> Sprint 1 review note: the implementation and task evidence were not organized clearly against the assigned stories. In Sprint 2, the team should keep implementation, ownership, testing evidence, and Jira status aligned.

## S1-8 / KAN-21 — Web app scaffolding and login page (UP-01)

Source path: `web/src/features/auth/login-form.tsx`

```tsx
// "use client";
//
// import { zodResolver } from "@hookform/resolvers/zod";
// import Link from "next/link";
// import { useRouter, useSearchParams } from "next/navigation";
// import { useEffect, useState } from "react";
// import { useForm } from "react-hook-form";
// import { z } from "zod";
// import { Alert } from "@/components/ui/alert";
// import { Button } from "@/components/ui/button";
// import { PasswordField, TextField } from "@/components/ui/field";
// import { ApiError } from "@/lib/api/errors";
// import { homePathFor, useAuth } from "@/lib/auth/auth-context";
// import { safeNextPath } from "@/lib/auth/redirect";
// import { accountLockedPath } from "./account-locked";
//
// const schema = z.object({
//   email: z.string().trim().min(1, "Enter your email.").pipe(z.email("Enter a valid email address.")),
//   password: z.string().min(1, "Enter your password."),
// });
// type FormValues = z.infer<typeof schema>;
//
// export function loginErrorMessage(error: unknown): string {
//   if (error instanceof ApiError) {
//     if (error.code === "INVALID_CREDENTIALS") return "Email or password is incorrect.";
//     if (error.code === "ACCOUNT_DEACTIVATED") return error.message;
//     if (error.code === "NETWORK_ERROR") return error.message;
//   }
//   return "Sign-in failed. Please try again.";
// }
//
// export function LoginForm() {
//   const router = useRouter();
//   const searchParams = useSearchParams();
//   const next = safeNextPath(searchParams.get("next"));
//   const { status, me, login } = useAuth();
//   const [formError, setFormError] = useState<string | null>(null);
//
//   const {
//     register,
//     handleSubmit,
//     formState: { errors, isSubmitting },
//   } = useForm<FormValues>({ resolver: zodResolver(schema) });
//
//   const onSubmit = handleSubmit(async ({ email, password }) => {
//     setFormError(null);
//     try {
//       const outcome = await login(email, password);
//       if (outcome === "totpRequired") {
//         router.push(next ? `/login/2fa?next=${encodeURIComponent(next)}` : "/login/2fa");
//       }
//     } catch (error) {
//       if (error instanceof ApiError && error.code === "ACCOUNT_LOCKED") {
//         router.push(accountLockedPath(error));
//         return;
//       }
//       setFormError(loginErrorMessage(error));
//     }
//   });
//
//   return (
//     <>
//       <h1>Welcome back</h1>
//       <p>Sign in to your secure workspace.</p>
//       {formError && <Alert tone="error">{formError}</Alert>}
//       <form onSubmit={onSubmit} noValidate>
//         <TextField label="Email" type="email" error={errors.email?.message} {...register("email")} />
//         <PasswordField label="Password" error={errors.password?.message} {...register("password")} />
//         <Link href="/forgot-password">Forgot password?</Link>
//         <Button type="submit" fullWidth loading={isSubmitting}>Sign in</Button>
//       </form>
//     </>
//   );
// }
//
```

## S1-13 / KAN-60 — Profile update and change password (UP-05)

Source path: `backend/app/routers/me.py`

```python
# @router.get("/me", response_model=MeResponse)
# def get_me(user: AnyUser, db: Db) -> MeResponse:
#     return me_response(db, user)
#
# @router.patch("/me", response_model=MeResponse)
# def update_me(user: AnyUser, db: Db, body: Annotated[dict[str, Any], Body()]) -> MeResponse:
#     if "email" in body:
#         raise validation_error({"email": "Only an Administrator can change your email address."})
#     fields: dict[str, str] = {}
#     values: dict[str, str] = {}
#     for key, value in body.items():
#         if key not in ("full_name", "phone"):
#             fields[key] = "This field is not allowed."
#             continue
#         try:
#             if key == "full_name":
#                 values[key] = full_name(value)
#             else:
#                 values[key] = phone(value) if user.role == "Homeowner" else optional_phone(value)
#         except ValueError as exc:
#             fields[key] = str(exc)
#     if fields:
#         raise validation_error(fields)
#     for key, value in values.items():
#         setattr(user, key, value)
#     user.updated_at = clock.now()
#     db.commit()
#     return me_response(db, user)
#
# def _check_password(supabase: SupabaseClient, email: str, password: str) -> str | None:
#     try:
#         return supabase.sign_in_password(email, password).access_token
#     except SupabaseError:
#         return None
#     except SupabaseUnavailable as exc:
#         raise service_unavailable() from exc
#
# @router.post("/me/password", status_code=204)
# def change_password(caller: CurrentCaller, db: Db, supabase: Supa, body: ChangePasswordRequest) -> Response:
#     user = caller.user
#     current = body.current_password if isinstance(body.current_password, str) else ""
#     temp = _check_password(supabase, user.email, current) if current else None
#     if temp is None:
#         message = "Your current password is not correct."
#         raise ApiError(400, "INVALID_CURRENT_PASSWORD", message, {"fields": {"current_password": message}})
#     supabase.logout(temp)
#     problem = password_problem(body.new_password)
#     if problem:
#         raise validation_error({"new_password": problem})
#     if body.new_password == current:
#         raise validation_error({"new_password": "Choose a password different from your current one."})
#     supabase.admin_update_user(str(user.id), {"password": body.new_password})
#     user.password_set_at = clock.now()
#     revoke_all_sessions(db, user.id, keep=caller.session.id)
#     db.commit()
#     return Response(status_code=204)
```

## S1-18 / KAN-65 — Two-factor authentication (UP-10)

Source paths: `backend/app/routers/me.py` and `backend/app/routers/auth.py`

```python
# @router.post("/me/totp/setup", response_model=TotpSetupResponse)
# def totp_setup(caller: CurrentCaller, db: Db, supabase: Supa) -> TotpSetupResponse:
#     user = caller.user
#     if user.totp_enabled:
#         raise ApiError(409, "CONFLICT", "Two-factor authentication is already on.")
#     access = supabase_access_token(db, supabase, caller.session)
#     enrollment = supabase.mfa_enroll(access)
#     user.totp_pending_factor_id = enrollment.factor_id
#     db.commit()
#     return TotpSetupResponse(secret=enrollment.secret, otpauth_uri=enrollment.uri)
#
# @router.post("/me/totp/enable", response_model=MeResponse)
# def totp_enable(caller: CurrentCaller, db: Db, supabase: Supa, body: TotpCodeRequest) -> MeResponse:
#     user = caller.user
#     if user.totp_enabled or not user.totp_pending_factor_id:
#         raise ApiError(409, "CONFLICT", "Start the setup again to get a new QR code.")
#     access = supabase_access_token(db, supabase, caller.session)
#     code = body.code.strip()
#     if not (code.isdigit() and len(code) == 6):
#         raise ApiError(400, "INVALID_TOTP_CODE", "The code is not correct.")
#     supa = supabase.mfa_challenge_and_verify(access, user.totp_pending_factor_id, code)
#     user.totp_factor_id = user.totp_pending_factor_id
#     user.totp_pending_factor_id = None
#     user.totp_enabled = True
#     save_supabase_session(caller.session, supa)
#     db.commit()
#     return me_response(db, user)
#
# @router.post("/auth/login/totp", response_model=LoginOk)
# def login_totp(body: TotpLoginRequest, request: Request, db: Db, supabase: Supa) -> JSONResponse:
#     pending = db.scalar(select(MfaChallenge).where(MfaChallenge.token_hash == hash_token(body.mfa_token)))
#     if pending is None or pending.expires_at <= clock.now():
#         raise mfa_expired()
#     user = db.get(Profile, pending.user_id)
#     access = decrypt_session_secret(pending.supabase_access_enc)
#     if user is None or user.status != "active" or access is None:
#         raise mfa_expired()
#     code = body.code.strip()
#     if not (code.isdigit() and len(code) == 6):
#         raise ApiError(401, "INVALID_TOTP_CODE", "The code is not correct.")
#     supa = supabase.mfa_challenge_and_verify(access, pending.factor_id, code)
#     db.delete(pending)
#     record_success(user)
#     return _complete_login(db, user, supa)
```

## S1-23 / KAN-70 — Code structure and API documentation (NFR-06)

Source path: `backend/app/main.py`

```python
# API_PREFIX = "/api/v1"
#
# def create_app() -> FastAPI:
#     settings = get_settings()
#     app = FastAPI(
#         title="Secure Vision AI API",
#         version="0.2.0",
#         description="Backend for the Sprint 1-2 stories. The web and mobile apps talk only to this API.",
#         docs_url="/docs",
#         redoc_url=None,
#         openapi_url="/openapi.json",
#     )
#     install_error_handlers(app)
#     api = APIRouter(prefix=API_PREFIX)
#
#     @api.get("/health", response_model=Health, tags=["system"])
#     def health() -> Health:
#         return Health()
#
#     for module in (auth, me, admin, properties, cameras, machine, evidence):
#         api.include_router(module.router)
#     app.include_router(api)
#     return app
#
# Project structure:
#   backend/app/routers/   one file per area (auth, me, admin, properties, cameras, machine, evidence)
#   web/src/features/      one folder per area (auth, account, homeowners, properties, cameras, settings)
#   web/src/lib/api/       typed API client; screens call lib/api/endpoints/*, never fetch directly
#
# Swagger UI: /docs
# OpenAPI schema: /openapi.json
```

## Sprint 2 correction plan

- Keep code changes in their real application source files, not in this comment-only reference.
- Link each Jira story to the actual implementation file and its pull request.
- Record the correct assignee and reviewers for each change.
- Add test results before marking a story complete.
- Review Swagger documentation from the running API and keep it aligned with the endpoints.
