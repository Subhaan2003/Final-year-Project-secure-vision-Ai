# S1-1 — GitHub repository, branches and pull-request rules

> **Documentation only — not executable implementation.** Part of the Sprint 1 code reference for Muhammad Talha; see the [index](README.md). The working code is in the source files named below.

Source path: `.github/workflows/ci.yml`

```yaml
# name: CI
#
# on:
#   pull_request:
#   push:
#     branches: [main]
#
# permissions:
#   contents: read
#
# jobs:
#   web:
#     name: Web (lint, typecheck, test, build)
#     runs-on: ubuntu-latest
#     defaults:
#       run:
#         working-directory: web
#     steps:
#       - uses: actions/checkout@v5
#       - uses: actions/setup-node@v5
#         with:
#           node-version: "24.17"
#           cache: npm
#           cache-dependency-path: web/package-lock.json
#       - run: npm ci
#       - run: npm run lint
#       - run: npm run typecheck
#       - run: npm test
#       - run: npm run build
#         env:
#           NEXT_PUBLIC_API_MODE: mock
#
#   backend:
#     name: Backend (lint, typecheck, test)
#     runs-on: ubuntu-latest
#     defaults:
#       run:
#         working-directory: backend
#     services:
#       # Local test database. The tests never use the real Supabase project.
#       postgres:
#         image: postgres:17-alpine
#         env:
#           POSTGRES_USER: postgres
#           POSTGRES_PASSWORD: test
#           POSTGRES_DB: securevision_test
#         ports:
#           - 54329:5432
#     steps:
#       - uses: actions/checkout@v5
#       - uses: astral-sh/setup-uv@v6
#         with:
#           python-version: "3.12"
#       - run: uv sync --locked
#       - run: uv run ruff check .
#       - run: uv run mypy app scripts
#       - run: uv run pytest
```

Source path: `.github/pull_request_template.md`

```markdown
<!-- ## Sprint / stories                                                                    -->
<!-- Sprint N — stories included (e.g. CM-04, CM-09)                                        -->
<!--                                                                                        -->
<!-- ## What changed                                                                        -->
<!--                                                                                        -->
<!-- ## How it was tested                                                                   -->
<!-- - [ ] Automated tests added/updated and passing (paste the summary line)               -->
<!-- - [ ] Manually checked in the browser/app (describe what you did)                      -->
<!--                                                                                        -->
<!-- ## Checklist                                                                           -->
<!-- - [ ] No secrets committed (.env stays local; .env.example updated if new settings)    -->
<!-- - [ ] No RTSP URL or camera credential is sent to, shown in, or logged by the clients  -->
<!-- - [ ] Only the two roles are used: Administrator and Homeowner                         -->
<!-- - [ ] Nothing out of scope was added (see CLAUDE.md)                                   -->
```

## Tests for the working code

GitHub Actions runs `.github/workflows/ci.yml` on every pull request
