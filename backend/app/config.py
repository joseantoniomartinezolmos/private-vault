from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv
from pydantic import BaseModel

# Carga .env desde la raíz del repo o desde backend/ (desarrollo local)
_root = Path(__file__).resolve().parents[2]
load_dotenv(_root / ".env")


class Settings(BaseModel):
    env: str = os.getenv("PV_ENV", "dev")

    backend_host: str = os.getenv("PV_BACKEND_HOST", "0.0.0.0")
    backend_port: int = int(os.getenv("PV_BACKEND_PORT", "8000"))

    session_secret: str = os.getenv("PV_SESSION_SECRET", "change-me-please")
    totp_encryption_key: str = os.getenv("PV_TOTP_ENCRYPTION_KEY", "")

    cookie_secure: bool = os.getenv("PV_COOKIE_SECURE", "true").lower() == "true"
    cookie_samesite: str = os.getenv("PV_COOKIE_SAMESITE", "strict")

    # Control de registro para servidor privado (closed | invite | open)
    # Si se deja vacío: "open" en dev/test y "closed" en producción.
    registration_mode: str = os.getenv("PV_REGISTRATION_MODE", "")
    admin_bootstrap_token: str = os.getenv("PV_ADMIN_BOOTSTRAP_TOKEN", "")

    rate_limit_login_per_min: int = int(os.getenv("PV_RATE_LIMIT_LOGIN_PER_MIN", "10"))
    rate_limit_register_per_min: int = int(os.getenv("PV_RATE_LIMIT_REGISTER_PER_MIN", "5"))

    # Límites v2
    record_max_ciphertext_bytes: int = int(os.getenv("PV_RECORD_MAX_CIPHERTEXT_BYTES", "262144"))
    max_records_per_user: int = int(os.getenv("PV_MAX_RECORDS_PER_USER", "100000"))
    batch_max_ops: int = int(os.getenv("PV_BATCH_MAX_OPS", "500"))
    batch_max_body_bytes: int = int(os.getenv("PV_BATCH_MAX_BODY_BYTES", str(8 * 1024 * 1024)))
    rate_limit_records_per_min: int = int(os.getenv("PV_RATE_LIMIT_RECORDS_PER_MIN", "120"))

    session_idle_days: int = int(os.getenv("PV_SESSION_IDLE_DAYS", "15"))
    session_max_lifetime_days: int = int(os.getenv("PV_SESSION_MAX_LIFETIME_DAYS", "30"))

    db_path: str = os.getenv("PV_DB_PATH", "data/pv.sqlite")

    attachments_dir: str = os.getenv("PV_ATTACHMENTS_DIR", "data/attachments")
    attachment_max_bytes: int = int(os.getenv("PV_ATTACHMENT_MAX_MB", "20")) * 1024 * 1024
    attachment_quota_bytes_per_user: int = int(os.getenv("PV_ATTACHMENT_QUOTA_MB", "500")) * 1024 * 1024

    smtp_host: str = os.getenv("PV_SMTP_HOST", "")
    smtp_port: int = int(os.getenv("PV_SMTP_PORT", "587"))
    smtp_user: str = os.getenv("PV_SMTP_USER", "")
    smtp_password: str = os.getenv("PV_SMTP_PASSWORD", "")
    smtp_from: str = os.getenv("PV_SMTP_FROM", "noreply@privatevault.local")

    admin_username: str = os.getenv("PV_ADMIN_USERNAME", "Admin")
    auto_seed_admin: bool = os.getenv("PV_AUTO_SEED_ADMIN", "true").lower() == "true"
    admin_notify_email: str = os.getenv("PV_ADMIN_NOTIFY_EMAIL", "")
    cors_origins: str = os.getenv("PV_CORS_ORIGINS", "")
    extension_origins: str = os.getenv("PV_EXTENSION_ORIGINS", "")
    allow_extension_cors: bool = (
        os.getenv(
            "PV_ALLOW_EXTENSION_CORS",
            "true" if os.getenv("PV_ENV", "dev") in ("dev", "test") else "false",
        ).lower()
        == "true"
    )
    allow_native_cors: bool = os.getenv("PV_ALLOW_NATIVE_CORS", "true").lower() == "true"
    trusted_proxies: str = os.getenv(
        "PV_TRUSTED_PROXIES",
        "127.0.0.1/32,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,fc00::/7",
    )
    trust_cloudflare_header: bool = os.getenv("PV_TRUST_CLOUDFLARE_HEADER", "false").lower() == "true"

    @property
    def effective_registration_mode(self) -> str:
        mode = self.registration_mode.strip().lower()
        if mode in ("closed", "invite", "open"):
            return mode
        return "open" if self.env in ("dev", "test") else "closed"

    @property
    def resolved_db_path(self) -> Path:
        p = Path(self.db_path)
        if p.is_absolute():
            return p
        return (_root / p).resolve()


settings = Settings()
