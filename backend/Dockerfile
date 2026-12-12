# Secure Vision AI backend (FastAPI) for hosting, e.g. on Render.
# Nothing is saved to local disk at run time: data is in Supabase Postgres,
# files in the private Supabase Storage bucket "evidence".
FROM python:3.12-slim

# uv installs the exact versions from uv.lock.
COPY --from=ghcr.io/astral-sh/uv:0.13.14 /uv /usr/local/bin/uv

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH"

WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-cache

COPY alembic.ini ./
COPY alembic ./alembic
COPY app ./app

RUN useradd --create-home --uid 10001 app
USER app

EXPOSE 8000
# Apply database migrations, then serve on $PORT (set by the host).
# --proxy-headers: behind Render and the Vercel rewrite, take the real client IP
# from X-Forwarded-For (used only in the login attempt log).
CMD ["sh", "-c", "alembic upgrade head && exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
