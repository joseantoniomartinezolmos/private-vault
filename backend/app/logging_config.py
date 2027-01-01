from __future__ import annotations

import logging


def configure_logging() -> None:
    # Keep logs minimal; never log secrets. Uvicorn/ASGI logs still exist at access level.
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")


def security_logger() -> logging.Logger:
    return logging.getLogger("pv.security")


def log_security_event(event_type: str, *, username: str | None = None, ip: str | None = None, success: bool = True) -> None:
    security_logger().info(
        "event=%s user=%s ip=%s success=%s",
        event_type,
        username or "-",
        ip or "-",
        success,
    )

