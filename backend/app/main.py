"""Secure Vision AI API. Run: uvicorn app.main:app --reload --port 8000

Swagger (NFR-06): http://localhost:8000/docs
"""

import logging

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import API_VERSION, get_settings
from app.errors import install_error_handlers
from app.routers import (
    admin,
    auth,
    cameras,
    events,
    evidence,
    incidents,
    insights,
    machine,
    maintenance,
    me,
    notifications,
    properties,
    zones,
)
from app.schemas import Health

API_PREFIX = "/api/v1"


def create_app() -> FastAPI:
    settings = get_settings()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    # httpx logs every Supabase request URL at INFO; keep only problems.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    app = FastAPI(
        title="Secure Vision AI API",
        version=API_VERSION,
        description="The web and mobile apps, and the on-premises machine, talk only to this API.",
        docs_url="/docs",
        redoc_url=None,
        openapi_url="/openapi.json",
    )
    install_error_handlers(app)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[settings.web_origin],
        allow_credentials=True,  # the httpOnly refresh cookie
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "Accept"],
    )

    api = APIRouter(prefix=API_PREFIX)

    @api.get("/health", response_model=Health, tags=["system"])
    def health() -> Health:
        return Health()

    for module in (auth, me, admin, properties, cameras, zones, events, incidents, notifications, insights, machine,
                   evidence, maintenance):
        api.include_router(module.router)
    app.include_router(api)

    # Hosting health check (Render pings this). It does not touch the database,
    # so a slow or sleeping database never makes the host restart the service.
    @app.get("/health", response_model=Health, tags=["system"])
    def root_health() -> Health:
        return Health()

    @app.middleware("http")
    async def security_headers(request, call_next):  # type: ignore[no-untyped-def]
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Cache-Control", "no-store")
        if settings.cookie_secure:
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
        return response

    return app


app = create_app()


# ===== Sprint 1 Activity: S1-23 / KAN-70 =====
# API structure and documentation reference (non-executable; activity record only).
#
# API_PREFIX = "/api/v1"
#
# app = FastAPI(
#     title="Secure Vision AI API",
#     docs_url="/docs",
#     openapi_url="/openapi.json",
# )
#
# api = APIRouter(prefix=API_PREFIX)
# app.include_router(api)
