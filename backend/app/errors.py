"""Error responses in the shape the web app expects:
{"error": {"code": "...", "message": "...", "details": {...}}}

Validation errors list only field -> message. The submitted value is never
echoed back (it could be an RTSP URL or a password).
"""

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import OperationalError
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("app")


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, details: dict[str, Any] | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details


def error_body(code: str, message: str, details: dict[str, Any] | None = None) -> dict[str, Any]:
    error: dict[str, Any] = {"code": code, "message": message}
    if details:
        error["details"] = details
    return {"error": error}


def not_found() -> ApiError:
    return ApiError(404, "NOT_FOUND", "Not found.")


def validation_error(fields: dict[str, str]) -> ApiError:
    return ApiError(422, "VALIDATION_ERROR", "Some fields are invalid.", {"fields": fields})


def unauthorized(message: str = "Your session has expired. Please sign in again.") -> ApiError:
    return ApiError(401, "UNAUTHORIZED", message)


def forbidden() -> ApiError:
    return ApiError(403, "FORBIDDEN", "You do not have permission to do this.")


def service_unavailable() -> ApiError:
    return ApiError(503, "SERVER_ERROR", "The sign-in service is not available right now. Please try again.")



def email_not_sent(message: str) -> ApiError:
    return ApiError(502, "SERVER_ERROR", message)


_STATUS_CODES = {400: "VALIDATION_ERROR", 401: "UNAUTHORIZED", 403: "FORBIDDEN", 404: "NOT_FOUND",
                 405: "NOT_FOUND", 409: "CONFLICT"}


def _field_message(err: dict[str, Any]) -> tuple[str, str]:
    loc = [str(p) for p in err.get("loc", ()) if p not in ("body", "query", "path")]
    field = ".".join(loc) or "form"
    kind = err.get("type", "")
    if kind == "missing":
        return field, "This field is required."
    if kind == "extra_forbidden":
        return field, "This field is not allowed."
    if kind in ("model_type", "model_attributes_type", "dict_type", "json_invalid"):
        return "form", "Send a JSON object."
    msg = str(err.get("msg", "Invalid value."))
    # Our validators raise ValueError("<friendly message>").
    return field, msg.removeprefix("Value error, ")


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse(error_body(exc.code, exc.message, exc.details), status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, exc: RequestValidationError) -> JSONResponse:
        fields: dict[str, str] = {}
        for err in exc.errors():
            field, message = _field_message(dict(err))
            fields.setdefault(field, message)
        return JSONResponse(error_body("VALIDATION_ERROR", "Some fields are invalid.", {"fields": fields}), 422)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
        code = _STATUS_CODES.get(exc.status_code, "UNKNOWN_ERROR")
        message = "Not found." if exc.status_code in (404, 405) else str(exc.detail)
        return JSONResponse(error_body(code, message), status_code=exc.status_code)

    @app.exception_handler(OperationalError)
    async def _database_down(_: Request, exc: OperationalError) -> JSONResponse:
        # e.g. the database host cannot be reached. Answered like other errors (with CORS headers).
        log.warning("Database not reachable: %s", type(exc.orig).__name__ if exc.orig else "unknown")
        return JSONResponse(error_body("SERVER_ERROR", "The service is not available right now. Please try again."),
                            503)

    @app.exception_handler(Exception)
    async def _unexpected(_: Request, exc: Exception) -> JSONResponse:
        # The engine hides SQL parameters, so the traceback carries no secrets.
        log.error("Unhandled error", exc_info=exc)
        return JSONResponse(error_body("SERVER_ERROR", "Something went wrong. Please try again."), 500)
