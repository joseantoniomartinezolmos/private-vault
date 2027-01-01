from __future__ import annotations

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from .config import settings
from .security import CSRF_COOKIE, CSRF_HEADER, csrf_exempt_path, validate_csrf


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()"
        response.headers["Cache-Control"] = "no-store"
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none';"
        if settings.env not in ("dev", "test"):
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response


class CsrfMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        if request.method in ("POST", "PUT", "DELETE", "PATCH"):
            path = request.url.path.rstrip("/")

            if csrf_exempt_path(path):
                return await call_next(request)

            auth_header = request.headers.get("authorization", "")
            if auth_header.startswith("Bearer ") and auth_header[7:].strip():
                return await call_next(request)

            pv_sess = request.headers.get("x-pv-session")
            if pv_sess is not None and pv_sess.strip():
                return await call_next(request)

            if path.startswith("/api/"):
                cookie = request.cookies.get(CSRF_COOKIE)
                header = request.headers.get(CSRF_HEADER)
                if not validate_csrf(cookie, header):
                    return Response(
                        content='{"detail":"CSRF validation failed"}',
                        status_code=403,
                        media_type="application/json",
                    )
        return await call_next(request)
