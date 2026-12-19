# S1-6 — Role-based access, Administrator and Homeowner (UP-03)

> **Documentation only — not executable implementation.** Part of the Sprint 1 code reference for Muhammad Talha; see the [index](README.md). The working code is in the source files named below.

Source path: `backend/app/auth.py`

```python
# @dataclass
# class Caller:
#     user: Profile
#     session: UserSession
#
#
# def bearer_token(request: Request) -> str:
#     header = request.headers.get("Authorization", "")
#     return header[7:] if header.startswith("Bearer ") else ""
#
#
# def current_caller(request: Request, db: Annotated[Session, Depends(get_db)]) -> Caller:
#     token = bearer_token(request)
#     if not token:
#         raise unauthorized()
#     row = db.scalar(select(UserSession).where(UserSession.access_token_hash == hash_token(token)))
#     if row is None or row.access_expires_at <= clock.now():
#         raise unauthorized()
#     user = db.get(Profile, row.user_id)
#     if user is None or user.status != "active":
#         raise unauthorized()
#     return Caller(user, row)
#
#
# def _role(role: str):
#     def check(caller: Annotated[Caller, Depends(current_caller)]) -> Profile:
#         if caller.user.role != role:
#             raise forbidden()
#         return caller.user
#
#     return check
#
#
# AnyUser = Annotated[Profile, Depends(any_user)]
# Admin = Annotated[Profile, Depends(_role("Administrator"))]
# HomeownerUser = Annotated[Profile, Depends(_role("Homeowner"))]
```

Source path: `web/src/components/layout/guards.tsx`

```tsx
// /**
//  * UP-03: shows children only to the given role. This only shapes the UI;
//  * the API enforces the same role on every endpoint.
//  */
// export function RoleGuard({ role, children }: { role: Role; children: ReactNode }) {
//   const { me } = useAuth();
//   if (!me) return <LoadingState />;
//   if (me.user.role !== role) {
//     return (
//       <Card className="mx-auto max-w-lg text-center">
//         <h1 className="text-xl font-semibold">You do not have access to this page</h1>
//         <p className="mt-2 text-sm text-text-muted">This area is for {role}s only.</p>
//         <Link href={homePathFor(me.user.role)}
//               className="mt-4 inline-block text-sm font-medium text-accent hover:underline">
//           Go to your home page
//         </Link>
//       </Card>
//     );
//   }
//   return <>{children}</>;
// }
//
// /** Root page: send each user to the right place. */
// export function RoleRedirect() {
//   const router = useRouter();
//   const { status, me } = useAuth();
//   useEffect(() => {
//     if (status === "signedOut") router.replace("/login");
//     if (status === "signedIn" && me) router.replace(homePathFor(me.user.role));
//   }, [status, me, router]);
//   return <LoadingState />;
// }
```

## Tests for the working code

`backend/tests/test_admin.py`, `web/src/components/layout/role-routing.test.tsx`
