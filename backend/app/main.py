from __future__ import annotations

import base64
import hashlib
import html
import json
import logging
import math
import secrets
import smtplib
import time
import uuid
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from email.header import Header
from email.mime.text import MIMEText
from pathlib import Path

from fastapi import BackgroundTasks, Depends, FastAPI, File, Form, HTTPException, Query, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response as FastAPIResponse
from sqlalchemy import and_, func, or_, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from . import models, schemas
from .config import settings
from .db import SessionLocal, get_db, init_db
from .logging_config import configure_logging, log_security_event
from .middleware import CsrfMiddleware, SecurityHeadersMiddleware
from .security import (
    CSRF_COOKIE,
    SlidingWindowRateLimiter,
    b64rand,
    client_ip,
    constant_time_equals,
    decrypt_totp_secret,
    encrypt_totp_secret,
    generate_backup_codes,
    generate_totp_qr_data_url,
    generate_totp_secret,
    hash_auth_verifier,
    hash_invite_code,
    hash_session_token,
    new_csrf_token,
    new_session_id,
    require_rate_limit,
    session_expired,
    utcnow,
    validate_b64_bytes,
    validate_b64_ciphertext,
    validate_b64_nonce,
    validate_b64_salt,
    validate_username,
    validate_uuid4,
    validate_verifier_b64,
    verify_auth_verifier,
    verify_backup_code,
    verify_image_magic_bytes,
    verify_totp_code_with_timestep,
)

logger = logging.getLogger("pv.api")

COOKIE_NAME = "pv_session"

EXPECTED_KDF = {"algorithm": "argon2id", "opslimit": 2, "memlimit_kib": 65536, "output_len": 32}

_ALLOWED_REPORT_MIME_TYPES = frozenset({"image/png", "image/jpeg", "image/webp"})
_WEAK_SESSION_SECRETS = frozenset({"", "change-me-please", "dev-insecure-secret-change-me"})

# In-memory transient state (bounded and pruned)
PRE_AUTH_TOKENS: dict[str, dict] = {}
FAILED_LOGIN_ATTEMPTS: dict[str, dict] = {}
RECOVERY_SESSION_TOKENS: dict[str, tuple[int, float]] = {}

_DUMMY_VERIFIER_B64 = base64.b64encode(b"\x00" * 32).decode("ascii")
_DUMMY_VERIFIER_HASH = hash_auth_verifier(_DUMMY_VERIFIER_B64)


def _is_designated_admin(username: str | None) -> bool:
    if not username:
        return False
    return username.strip().lower() == settings.admin_username.strip().lower()


def _user_by_username(db: Session, username: str) -> models.User | None:
    return (
        db.query(models.User)
        .filter(func.lower(models.User.username) == username.strip().lower())
        .first()
    )


def _cleanup_expired_pre_auth_tokens() -> None:
    """Elimina tokens TOTP pre-auth expirados para evitar crecimiento ilimitado en memoria."""
    now = time.time()
    expired = [t for t, data in PRE_AUTH_TOKENS.items() if now > data["exp"]]
    for t in expired:
        PRE_AUTH_TOKENS.pop(t, None)


def _cleanup_expired_recovery_tokens() -> None:
    now = time.time()
    expired = [t for t, (_, exp) in RECOVERY_SESSION_TOKENS.items() if now > exp]
    for t in expired:
        RECOVERY_SESSION_TOKENS.pop(t, None)


def _prune_failed_login_attempts() -> None:
    if len(FAILED_LOGIN_ATTEMPTS) <= 5000:
        return
    now = time.time()
    stale = [
        k
        for k, rec in FAILED_LOGIN_ATTEMPTS.items()
        if rec.get("lockout_until", 0) < now and (now - rec.get("last_at", 0)) > 3600
    ]
    for k in stale:
        FAILED_LOGIN_ATTEMPTS.pop(k, None)
    if len(FAILED_LOGIN_ATTEMPTS) > 10000:
        for k in list(FAILED_LOGIN_ATTEMPTS.keys())[: len(FAILED_LOGIN_ATTEMPTS) - 5000]:
            FAILED_LOGIN_ATTEMPTS.pop(k, None)


def _fake_auth_salt_for_username(username: str) -> str:
    """Genera un salt falso pero determinista para usernames inexistentes."""
    # Con clave del servidor: si fuera un simple hash, cualquiera podría recalcularlo y saber qué usuarios existen
    digest = hmac.new(settings.session_secret.encode(), f"pv-fake-salt-{username.lower()}".encode(), hashlib.sha256).digest()
    return base64.b64encode(digest[:16]).decode("ascii")


def _validate_runtime_security() -> None:
    if settings.env not in ("dev", "test"):
        sec = settings.session_secret.strip()
        if sec in _WEAK_SESSION_SECRETS or len(sec) < 32:
            raise RuntimeError(
                "CRITICAL: PV_SESSION_SECRET must be at least 32 non-default characters in production."
            )
        if not settings.cookie_secure:
            logger.warning(
                "SECURITY WARNING: PV_COOKIE_SECURE=false in production! Enable HTTPS and set PV_COOKIE_SECURE=true."
            )


def _purge_expired_sessions(db: Session) -> None:
    idle_cutoff = utcnow() - timedelta(days=settings.session_idle_days)
    max_cutoff = utcnow() - timedelta(days=settings.session_max_lifetime_days)
    removed = (
        db.query(models.Session)
        .filter(or_(models.Session.last_seen_at < idle_cutoff, models.Session.created_at < max_cutoff))
        .delete(synchronize_session=False)
    )
    if removed:
        db.commit()
        log_security_event("sessions_purged", success=True)


def _seed_or_reset_admin(db: Session) -> None:
    """Garantiza que la cuenta admin designada tenga el flag is_admin=True."""
    if not settings.auto_seed_admin:
        return

    admin_user = _user_by_username(db, settings.admin_username)
    if admin_user:
        if not admin_user.is_admin:
            admin_user.is_admin = True
            db.commit()


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_logging()
    _validate_runtime_security()
    init_db()
    try:
        ATTACHMENTS_ROOT.mkdir(parents=True, exist_ok=True)
    except PermissionError as exc:
        logger.error(
            "CRITICAL: Cannot create/write attachments directory %s (check volume UID 10001 permissions): %s",
            ATTACHMENTS_ROOT,
            exc,
        )
        raise
    db = SessionLocal()
    try:
        _purge_expired_sessions(db)
        _seed_or_reset_admin(db)
    finally:
        db.close()
    _cleanup_expired_pre_auth_tokens()
    _cleanup_expired_recovery_tokens()
    yield


_is_dev_or_test = settings.env in ("dev", "test")
app = FastAPI(
    title="Private Vault API",
    lifespan=lifespan,
    docs_url="/docs" if _is_dev_or_test else None,
    redoc_url="/redoc" if _is_dev_or_test else None,
    openapi_url="/openapi.json" if _is_dev_or_test else None,
)

login_limiter = SlidingWindowRateLimiter(settings.rate_limit_login_per_min)
register_limiter = SlidingWindowRateLimiter(settings.rate_limit_register_per_min)
records_limiter = SlidingWindowRateLimiter(settings.rate_limit_records_per_min)
recovery_limiter = SlidingWindowRateLimiter(max_hits=5, window_seconds=3600)
support_limiter = SlidingWindowRateLimiter(max_hits=10, window_seconds=600)

_NATIVE_CLIENT_ORIGINS = [
    "http://tauri.localhost",
    "https://tauri.localhost",
    "tauri://localhost",
    "https://localhost",
    "capacitor://localhost",
]

_cors_kwargs: dict = {
    "allow_credentials": True,
    "allow_methods": ["*"],
    "allow_headers": ["*", "X-PV-CSRF", "X-PV-Session", "Authorization", "Content-Type"],
    "expose_headers": ["X-PV-Nonce"],
}
if _is_dev_or_test:
    _cors_kwargs["allow_origin_regex"] = (
        r"^(https?://(localhost|127\.0\.0\.1|tauri\.localhost)(:\d+)?|tauri://localhost|capacitor://localhost|chrome-extension://[a-z]{32})$"
    )
else:
    origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
    ext_origins = [o.strip() for o in settings.extension_origins.split(",") if o.strip()]
    combined_origins = list(dict.fromkeys([*origins, *ext_origins]))
    if settings.allow_native_cors:
        for orig in _NATIVE_CLIENT_ORIGINS:
            if orig not in combined_origins:
                combined_origins.append(orig)
    _cors_kwargs["allow_origins"] = combined_origins if combined_origins else ["https://localhost"]
    if settings.allow_extension_cors:
        _cors_kwargs["allow_origin_regex"] = r"^chrome-extension://[a-z]{32}$"

# Starlette executes middlewares in reverse order of registration:
# outermost = CORSMiddleware -> SecurityHeadersMiddleware -> CsrfMiddleware -> route
app.add_middleware(CsrfMiddleware)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(CORSMiddleware, **_cors_kwargs)


@app.get("/api/health")
def health_check(db: Session = Depends(get_db)):
    """Endpoint de health check para Docker Compose y monitorización básica."""
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        raise HTTPException(status_code=503, detail="Database unavailable")
    att_ok = ATTACHMENTS_ROOT.exists() and ATTACHMENTS_ROOT.is_dir()
    if not att_ok:
        try:
            ATTACHMENTS_ROOT.mkdir(parents=True, exist_ok=True)
            att_ok = True
        except Exception:
            att_ok = False
    if not att_ok:
        raise HTTPException(status_code=503, detail="Attachments storage unavailable")
    return {"status": "ok", "service": "private-vault-backend", "database": "ok", "storage": "ok"}


def _record_event(
    db: Session,
    event_type: str,
    *,
    username: str | None = None,
    ip: str | None = None,
    success: bool = True,
    detail: str | None = None,
) -> None:
    db.add(
        models.SecurityEvent(
            event_type=event_type,
            username=username,
            ip_address=ip,
            success=1 if success else 0,
            detail=detail,
        )
    )
    log_security_event(event_type, username=username, ip=ip, success=success)


def _set_csrf_cookie(response: Response, token: str | None = None) -> str:
    value = token or new_csrf_token()
    response.set_cookie(
        key=CSRF_COOKIE,
        value=value,
        httponly=False,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        path="/",
        max_age=settings.session_idle_days * 24 * 60 * 60,
    )
    return value


def _set_session_cookie(response: Response, session_id: str) -> None:
    response.set_cookie(
        key=COOKIE_NAME,
        value=session_id,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        path="/",
        max_age=settings.session_idle_days * 24 * 60 * 60,
    )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(
        COOKIE_NAME,
        path="/",
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        httponly=True,
    )
    response.delete_cookie(
        CSRF_COOKIE,
        path="/",
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        httponly=False,
    )


def _extract_session_id(req: Request) -> str | None:
    """Acepta la sesión vía X-PV-Session, Authorization Bearer o cookie pv_session."""
    if "x-pv-session" in req.headers:
        header_sid = req.headers.get("x-pv-session", "").strip()
        if header_sid:
            return header_sid
        return None
    auth_header = req.headers.get("authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        return token or None
    cookie_sid = req.cookies.get(COOKIE_NAME)
    if cookie_sid:
        return cookie_sid
    return None


def _get_session(db: Session, req: Request) -> models.Session:
    sid = _extract_session_id(req)
    if not sid:
        raise HTTPException(status_code=401, detail="Not authenticated")
    sid_hash = hash_session_token(sid)
    sess = db.query(models.Session).filter(models.Session.session_id == sid_hash).first()
    if not sess:
        raise HTTPException(status_code=401, detail="Invalid session")

    if session_expired(
        sess.last_seen_at,
        settings.session_idle_days,
        created_at=sess.created_at,
        max_lifetime_days=settings.session_max_lifetime_days,
    ):
        db.query(models.Session).filter(models.Session.id == sess.id).delete(synchronize_session=False)
        db.commit()
        raise HTTPException(status_code=401, detail="Session expired")

    # Throttle last_seen_at DB writes to avoid SQLite write lock on every GET
    now = utcnow()
    seen = sess.last_seen_at if sess.last_seen_at.tzinfo else sess.last_seen_at.replace(tzinfo=timezone.utc)
    if now - seen > timedelta(minutes=5):
        sess.last_seen_at = now
        db.commit()

    return sess


def _get_session_user(db: Session, req: Request) -> models.User:
    sess = _get_session(db, req)
    user = db.query(models.User).filter(models.User.id == sess.user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="Invalid session")
    return user


def _validate_kdf(kdf_params: dict) -> None:
    if not isinstance(kdf_params, dict):
        raise HTTPException(status_code=400, detail="Invalid kdf_params")
    algo = kdf_params.get("algorithm")
    opslimit = kdf_params.get("opslimit")
    memlimit = kdf_params.get("memlimit_kib")
    out_len = kdf_params.get("output_len")
    if (
        algo != "argon2id"
        or out_len != 32
        or not isinstance(opslimit, int)
        or isinstance(opslimit, bool)
        or not (1 <= opslimit <= 10)
        or not isinstance(memlimit, int)
        or isinstance(memlimit, bool)
        or not (16384 <= memlimit <= 262144)
    ):
        raise HTTPException(status_code=400, detail="Invalid kdf_params")


# ─── Auth Endpoints ───────────────────────────────────────────────────────────

@app.get("/api/auth/csrf")
def auth_csrf(response: Response):
    token = _set_csrf_cookie(response)
    return {"csrf_token": token}


def _validate_registration_access(
    db: Session,
    username: str,
    invite_code: str | None,
    bootstrap_token: str | None = None,
) -> tuple[models.InviteCode | None, bool]:
    """Valida la política de registro (closed | invite | open) y el bootstrap seguro del admin inicial."""
    mode = settings.effective_registration_mode
    existing_admin = db.query(models.User).filter(models.User.is_admin == True).first()
    expected_bt = settings.admin_bootstrap_token.strip()
    is_initial_admin = bool(
        _is_designated_admin(username)
        and not existing_admin
        and (settings.auto_seed_admin or bool(expected_bt))
    )

    if is_initial_admin:
        # Si hay PV_ADMIN_BOOTSTRAP_TOKEN configurado, exigirlo siempre para crear el admin inicial
        if expected_bt:
            if not bootstrap_token or not constant_time_equals(bootstrap_token.strip(), expected_bt):
                raise HTTPException(
                    status_code=403,
                    detail="Se requiere un token de bootstrap válido para inicializar la cuenta administradora.",
                )
        return None, True

    if mode == "open":
        return None, False

    if mode == "closed":
        raise HTTPException(
            status_code=403,
            detail="El registro público está desactivado en este servidor privado. Solicita tu cuenta al administrador.",
        )

    # mode == "invite"
    if not invite_code or not invite_code.strip():
        raise HTTPException(
            status_code=403,
            detail="Este servidor requiere un código de invitación válido del administrador.",
        )

    code_hash = hash_invite_code(invite_code)
    invite = (
        db.query(models.InviteCode)
        .filter(models.InviteCode.code_hash == code_hash)
        .first()
    )
    if not invite or invite.used_at is not None:
        raise HTTPException(status_code=403, detail="Código de invitación inválido o ya utilizado.")
    if invite.expires_at:
        exp = invite.expires_at if invite.expires_at.tzinfo else invite.expires_at.replace(tzinfo=timezone.utc)
        if utcnow() > exp:
            raise HTTPException(status_code=403, detail="El código de invitación ha expirado.")
    return invite, False


@app.get("/api/auth/registration-policy", response_model=schemas.RegistrationPolicyOut)
def registration_policy(db: Session = Depends(get_db)):
    """Indica al cliente si el registro está abierto, requiere invitación o está cerrado."""
    mode = settings.effective_registration_mode
    admin_exists = db.query(models.User.id).filter(models.User.is_admin == True).first() is not None
    return schemas.RegistrationPolicyOut(
        mode=mode,
        allow_self_register=(mode in ("open", "invite") or not admin_exists),
        requires_invite=(mode == "invite" and admin_exists),
        admin_exists=admin_exists,
    )


@app.post("/api/auth/register/start", response_model=schemas.RegisterStartOut)
def register_start(payload: schemas.RegisterStartIn, req: Request, db: Session = Depends(get_db)):
    require_rate_limit(register_limiter.hit(client_ip(req)))
    username = validate_username(payload.username)
    if _user_by_username(db, username):
        raise HTTPException(status_code=409, detail="User already exists")
    # Validar política de registro (sin consumir el invite aún)
    _validate_registration_access(db, username, payload.invite_code, payload.bootstrap_token)

    auth_salt_b64 = b64rand(16)
    return schemas.RegisterStartOut(username=username, auth_salt_b64=auth_salt_b64, kdf_params=EXPECTED_KDF)


@app.get("/api/auth/params/{username}", response_model=schemas.AuthParamsOut)
def auth_params(username: str, req: Request, db: Session = Depends(get_db)):
    require_rate_limit(login_limiter.hit(f"params:{client_ip(req)}"))
    username = validate_username(username)
    user = _user_by_username(db, username)
    if not user:
        return schemas.AuthParamsOut(
            username=username,
            auth_salt_b64=_fake_auth_salt_for_username(username),
            kdf_params=EXPECTED_KDF,
        )
    return schemas.AuthParamsOut(
        username=user.username,
        auth_salt_b64=user.auth_salt_b64,
        kdf_params=json.loads(user.kdf_params_json),
    )


@app.post("/api/auth/register/finish")
def register_finish(payload: schemas.RegisterFinishIn, req: Request, response: Response, db: Session = Depends(get_db)):
    require_rate_limit(register_limiter.hit(client_ip(req)))
    ip = client_ip(req)
    username = validate_username(payload.username)
    if _user_by_username(db, username):
        raise HTTPException(status_code=409, detail="User already exists")

    _validate_kdf(payload.kdf_params)
    validate_b64_salt(payload.auth_salt_b64)
    validate_verifier_b64(payload.auth_verifier_b64)
    validate_b64_bytes(payload.wrapped_vault_key_b64, "wrapped_vault_key_b64", min_bytes=16, max_bytes=2048)
    validate_b64_nonce(payload.wrapped_vault_key_nonce_b64)

    invite, grant_admin = _validate_registration_access(
        db, username, payload.invite_code, payload.bootstrap_token
    )

    user = models.User(
        username=username,
        auth_salt_b64=payload.auth_salt_b64,
        auth_verifier_b64=hash_auth_verifier(payload.auth_verifier_b64),
        kdf_params_json=json.dumps(payload.kdf_params),
        wrapped_vault_key_b64=payload.wrapped_vault_key_b64,
        wrapped_vault_key_nonce_b64=payload.wrapped_vault_key_nonce_b64,
        is_admin=grant_admin,
    )

    try:
        db.add(user)
        db.flush()

        if invite is not None:
            invite.used_by_username = username
            invite.used_at = utcnow()

        db.add(
            models.VaultBlob(
                user_id=user.id,
                vault_ciphertext_b64="",
                vault_nonce_b64="",
                vault_version=0,
            )
        )

        sid = new_session_id()
        db.add(models.Session(session_id=hash_session_token(sid), user_id=user.id))
        _record_event(db, "register", username=username, ip=ip, success=True)
        fp = hashlib.sha256(payload.wrapped_vault_key_b64.encode()).hexdigest()[:12]
        _record_event(db, "vault_key_rewrapped", username=username, ip=ip, detail=fp)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="User already exists")

    _set_session_cookie(response, sid)
    csrf = _set_csrf_cookie(response)
    return {"ok": True, "csrf_token": csrf, "session_id": sid}


def _check_and_update_incremental_lockout(key: str, success: bool, *, threshold_base: int = 5):
    _prune_failed_login_attempts()
    now = time.time()
    record = FAILED_LOGIN_ATTEMPTS.get(key, {"count": 0, "lockout_until": 0, "last_at": now})

    if record["lockout_until"] > now:
        remaining_seconds = int(record["lockout_until"] - now)
        minutes_remaining = max(1, math.ceil(remaining_seconds / 60))
        raise HTTPException(
            status_code=429,
            detail=f"Demasiados intentos fallidos. Tu cuenta ha sido bloqueada temporalmente por seguridad durante {minutes_remaining} min. Reintenta más tarde.",
        )

    if success:
        FAILED_LOGIN_ATTEMPTS.pop(key, None)
        return

    # Reset old failure window if idle > 30 minutes
    if now - record.get("last_at", now) > 1800:
        record = {"count": 0, "lockout_until": 0, "last_at": now}

    new_count = record["count"] + 1
    lockout_duration = 0
    if new_count == threshold_base:
        lockout_duration = 5 * 60
    elif new_count == threshold_base + 1:
        lockout_duration = 10 * 60
    elif new_count >= threshold_base + 2:
        lockout_duration = 20 * 60

    lockout_until = now + lockout_duration if lockout_duration > 0 else 0
    FAILED_LOGIN_ATTEMPTS[key] = {
        "count": new_count,
        "lockout_until": lockout_until,
        "last_at": now,
    }

    if lockout_duration > 0:
        minutes = int(lockout_duration / 60)
        raise HTTPException(
            status_code=429,
            detail=f"Has superado el límite de intentos fallidos ({new_count}/{threshold_base}). Acceso bloqueado por seguridad durante {minutes} minutos.",
        )


@app.post("/api/auth/login")
def login(payload: schemas.LoginIn, response: Response, req: Request, db: Session = Depends(get_db)):
    _cleanup_expired_pre_auth_tokens()
    ip = client_ip(req)
    require_rate_limit(login_limiter.hit(ip))
    username = validate_username(payload.username)

    # Bloqueo acotado a (usuario, ip) para evitar DoS remoto contra el dueño desde otra IP
    lockout_ip_key = f"{username.lower()}:{ip}"
    record = FAILED_LOGIN_ATTEMPTS.get(lockout_ip_key)
    if record and record.get("lockout_until", 0) > time.time():
        remaining_seconds = int(record["lockout_until"] - time.time())
        minutes_remaining = max(1, math.ceil(remaining_seconds / 60))
        raise HTTPException(
            status_code=429,
            detail=f"Demasiados intentos fallidos. Acceso bloqueado por seguridad durante {minutes_remaining} min.",
        )

    user = _user_by_username(db, username)

    expected_verifier = user.auth_verifier_b64 if user else _DUMMY_VERIFIER_HASH
    verifier_ok, needs_upgrade = verify_auth_verifier(payload.auth_verifier_b64, expected_verifier)

    if not user or not verifier_ok:
        _record_event(db, "login", username=username, ip=ip, success=False)
        db.commit()
        _check_and_update_incremental_lockout(lockout_ip_key, success=False, threshold_base=5)
        cnt = FAILED_LOGIN_ATTEMPTS[lockout_ip_key]["count"]
        raise HTTPException(
            status_code=401,
            detail=f"Credenciales incorrectas. Intento {cnt} de 5 antes de bloqueo temporal (5 min).",
        )

    _check_and_update_incremental_lockout(lockout_ip_key, success=True)

    # Migración transparente de verificadores legacy raw base64 a PBKDF2-HMAC-SHA256
    if needs_upgrade:
        user.auth_verifier_b64 = hash_auth_verifier(payload.auth_verifier_b64)

    if settings.auto_seed_admin and _is_designated_admin(user.username) and not user.is_admin:
        user.is_admin = True

    if user.totp_enabled:
        pre_token = secrets.token_urlsafe(32)
        PRE_AUTH_TOKENS[pre_token] = {"user_id": user.id, "exp": time.time() + 300, "attempts": 0}
        _record_event(db, "login_pre_auth", username=user.username, ip=ip, success=True)
        db.commit()
        return {"totp_required": True, "pre_auth_token": pre_token}

    sid = new_session_id()
    db.add(models.Session(session_id=hash_session_token(sid), user_id=user.id))
    _record_event(db, "login", username=user.username, ip=ip, success=True)
    db.commit()

    _set_session_cookie(response, sid)
    csrf = _set_csrf_cookie(response)
    return {"ok": True, "csrf_token": csrf, "session_id": sid}


@app.post("/api/auth/login/totp")
def login_totp(payload: schemas.LoginTotpIn, response: Response, req: Request, db: Session = Depends(get_db)):
    """Segundo paso del login: verificar código TOTP (anti-replay + límite por token) y crear sesión real."""
    ip = client_ip(req)
    require_rate_limit(login_limiter.hit(ip))

    token_data = PRE_AUTH_TOKENS.get(payload.session_token)
    if not token_data:
        raise HTTPException(status_code=401, detail="Token inválido o expirado")

    if time.time() > token_data["exp"]:
        PRE_AUTH_TOKENS.pop(payload.session_token, None)
        raise HTTPException(status_code=401, detail="Token expirado, inicia sesión de nuevo")

    if token_data["attempts"] >= 5:
        PRE_AUTH_TOKENS.pop(payload.session_token, None)
        raise HTTPException(status_code=429, detail="Demasiados intentos 2FA. Inicia sesión de nuevo.")

    user = db.query(models.User).filter(models.User.id == token_data["user_id"]).first()
    if not user:
        PRE_AUTH_TOKENS.pop(payload.session_token, None)
        raise HTTPException(status_code=401, detail="Usuario no encontrado")

    totp_secret = decrypt_totp_secret(user.totp_secret_encrypted)
    code_clean = payload.totp_code.strip()
    valid_totp, used_step = verify_totp_code_with_timestep(totp_secret, code_clean)

    # Anti-replay check for TOTP codes
    if valid_totp and used_step is not None and user.totp_last_used_timestep is not None:
        if used_step <= user.totp_last_used_timestep:
            valid_totp = False

    if valid_totp and used_step is not None:
        user.totp_last_used_timestep = used_step
    else:
        used_backup = False
        if user.totp_backup_codes_json:
            ok_backup, new_json = verify_backup_code(user.totp_backup_codes_json, code_clean)
            if ok_backup:
                user.totp_backup_codes_json = new_json
                used_backup = True
        if not used_backup:
            token_data["attempts"] += 1
            remaining = 5 - token_data["attempts"]
            if remaining <= 0:
                PRE_AUTH_TOKENS.pop(payload.session_token, None)
            _record_event(db, "totp_failed", username=user.username, ip=ip, success=False)
            db.commit()
            raise HTTPException(status_code=401, detail="Código incorrecto")

    PRE_AUTH_TOKENS.pop(payload.session_token, None)

    sid = new_session_id()
    db.add(models.Session(session_id=hash_session_token(sid), user_id=user.id))
    _record_event(db, "login", username=user.username, ip=ip, success=True)
    db.commit()

    _set_session_cookie(response, sid)
    csrf = _set_csrf_cookie(response)
    return {"ok": True, "csrf_token": csrf, "session_id": sid}


@app.post("/api/auth/totp/setup", response_model=schemas.TotpSetupOut)
def totp_setup(req: Request, db: Session = Depends(get_db)):
    """Inicia el setup de 2FA (vía POST protegido por CSRF): genera secreto y devuelve QR."""
    require_rate_limit(login_limiter.hit(f"totp_setup:{client_ip(req)}"))
    user = _get_session_user(db, req)
    if user.totp_enabled:
        raise HTTPException(status_code=400, detail="2FA ya está activado")

    secret = generate_totp_secret()
    qr_data_url = generate_totp_qr_data_url(user.username, secret)
    user.totp_secret_encrypted = encrypt_totp_secret(secret)
    db.commit()

    return schemas.TotpSetupOut(qr_data_url=qr_data_url, secret=secret)


@app.post("/api/auth/totp/verify", response_model=schemas.TotpBackupCodesOut)
def totp_verify(payload: schemas.TotpVerifyIn, req: Request, db: Session = Depends(get_db)):
    """Confirma que el usuario escaneó el QR correctamente y activa 2FA definitivamente."""
    ip = client_ip(req)
    require_rate_limit(login_limiter.hit(f"totp_verify:{ip}"))
    user = _get_session_user(db, req)

    if not user.totp_secret_encrypted:
        raise HTTPException(status_code=400, detail="Ejecuta /setup primero")

    totp_secret = decrypt_totp_secret(user.totp_secret_encrypted)
    valid, used_step = verify_totp_code_with_timestep(totp_secret, payload.code.strip())
    if not valid:
        raise HTTPException(status_code=400, detail="Código incorrecto. Verifica la hora del dispositivo.")

    codes_plain, codes_hashed = generate_backup_codes()
    user.totp_enabled = True
    user.totp_backup_codes_json = json.dumps(codes_hashed)
    user.totp_last_used_timestep = used_step
    _record_event(db, "totp_enabled", username=user.username, ip=ip)
    db.commit()

    return schemas.TotpBackupCodesOut(backup_codes=codes_plain)


@app.delete("/api/auth/totp")
@app.post("/api/auth/totp/disable")
def totp_disable(payload: schemas.TotpVerifyIn, req: Request, db: Session = Depends(get_db)):
    """Desactiva 2FA (requiere código TOTP actual o código de respaldo, con rate limiting)."""
    ip = client_ip(req)
    require_rate_limit(login_limiter.hit(f"totp_disable:{ip}"))
    user = _get_session_user(db, req)

    if not user.totp_enabled:
        raise HTTPException(status_code=400, detail="2FA no está activado")

    code_clean = payload.code.strip()
    totp_secret = decrypt_totp_secret(user.totp_secret_encrypted)
    valid, used_step = verify_totp_code_with_timestep(totp_secret, code_clean)
    replayed = (
        valid
        and used_step is not None
        and user.totp_last_used_timestep is not None
        and used_step <= user.totp_last_used_timestep
    )
    if replayed:
        raise HTTPException(
            status_code=400,
            detail="Ese código ya se usó en esta ventana de 30s. Espera al siguiente código TOTP.",
        )

    used_backup = False
    if not valid and user.totp_backup_codes_json:
        ok_backup, new_json = verify_backup_code(user.totp_backup_codes_json, code_clean)
        if ok_backup:
            user.totp_backup_codes_json = new_json
            used_backup = True

    if not valid and not used_backup:
        _record_event(db, "totp_disable_failed", username=user.username, ip=ip, success=False)
        db.commit()
        raise HTTPException(status_code=400, detail="Código incorrecto")

    user.totp_enabled = False
    user.totp_secret_encrypted = None
    user.totp_backup_codes_json = None
    user.totp_last_used_timestep = None
    _record_event(db, "totp_disabled", username=user.username, ip=ip)
    db.commit()
    return {"ok": True}


@app.get("/api/auth/totp/status", response_model=schemas.TotpStatusOut)
def totp_status(req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    return schemas.TotpStatusOut(totp_enabled=user.totp_enabled)


@app.post("/api/auth/logout")
def logout(response: Response, req: Request, db: Session = Depends(get_db)):
    sid = _extract_session_id(req)
    user = None
    if sid:
        sid_hash = hash_session_token(sid)
        sess = db.query(models.Session).filter(models.Session.session_id == sid_hash).first()
        if sess:
            user = db.query(models.User).filter(models.User.id == sess.user_id).first()
        db.query(models.Session).filter(models.Session.session_id == sid_hash).delete(synchronize_session=False)
        _record_event(db, "logout", username=user.username if user else None, ip=client_ip(req))
        db.commit()
    _clear_auth_cookies(response)
    return {"ok": True}


@app.post("/api/auth/logout-all")
def logout_all(response: Response, req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    db.query(models.Session).filter(models.Session.user_id == user.id).delete(synchronize_session=False)
    _record_event(db, "logout_all", username=user.username, ip=client_ip(req))
    db.commit()
    _clear_auth_cookies(response)
    return {"ok": True}


@app.get("/api/auth/me", response_model=schemas.MeOut)
def me(req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    is_adm = user.is_admin or _is_designated_admin(user.username)
    return schemas.MeOut(username=user.username, is_admin=is_adm)


@app.post("/api/auth/verify-password")
def verify_current_password(payload: schemas.VerifyPasswordIn, req: Request, db: Session = Depends(get_db)):
    """Verifica la contraseña actual con rate limit."""
    ip = client_ip(req)
    user = _get_session_user(db, req)
    require_rate_limit(login_limiter.hit(f"verify_pw:{user.id}:{ip}"))
    ok, needs_upgrade = verify_auth_verifier(payload.auth_verifier_b64, user.auth_verifier_b64)
    if not ok:
        raise HTTPException(status_code=401, detail="Contraseña actual incorrecta")
    if needs_upgrade:
        user.auth_verifier_b64 = hash_auth_verifier(payload.auth_verifier_b64)
        db.commit()
    return {"ok": True}


@app.put("/api/auth/password")
def change_password(payload: schemas.ChangePasswordIn, response: Response, req: Request, db: Session = Depends(get_db)):
    ip = client_ip(req)
    sess = _get_session(db, req)
    user = db.query(models.User).filter(models.User.id == sess.user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="Invalid session")

    require_rate_limit(login_limiter.hit(f"change_pw:{user.id}:{ip}"))
    ok, _ = verify_auth_verifier(payload.current_auth_verifier_b64, user.auth_verifier_b64)
    if not ok:
        _record_event(db, "password_change_failed", username=user.username, ip=ip, success=False)
        db.commit()
        raise HTTPException(status_code=401, detail="Contraseña actual incorrecta")

    _validate_kdf(payload.kdf_params)
    validate_b64_salt(payload.auth_salt_b64)
    validate_verifier_b64(payload.auth_verifier_b64)
    validate_b64_bytes(payload.wrapped_vault_key_b64, "wrapped_vault_key_b64", min_bytes=16, max_bytes=2048)
    validate_b64_nonce(payload.wrapped_vault_key_nonce_b64)

    user.auth_salt_b64 = payload.auth_salt_b64
    user.auth_verifier_b64 = hash_auth_verifier(payload.auth_verifier_b64)
    user.kdf_params_json = json.dumps(payload.kdf_params)
    user.wrapped_vault_key_b64 = payload.wrapped_vault_key_b64
    user.wrapped_vault_key_nonce_b64 = payload.wrapped_vault_key_nonce_b64
    _record_event(db, "password_change", username=user.username, ip=ip)
    fp = hashlib.sha256(payload.wrapped_vault_key_b64.encode()).hexdigest()[:12]
    _record_event(db, "vault_key_rewrapped", username=user.username, ip=ip, detail=fp)

    # Invalidar TODAS las sesiones anteriores y dispositivos de confianza, rotando el token actual
    db.query(models.Session).filter(models.Session.user_id == user.id).delete(synchronize_session="fetch")
    db.query(models.TrustedDevice).filter(models.TrustedDevice.user_id == user.id).delete(synchronize_session=False)
    db.flush()
    new_sid = new_session_id()
    db.add(models.Session(session_id=hash_session_token(new_sid), user_id=user.id))

    db.commit()
    _set_session_cookie(response, new_sid)
    csrf = _set_csrf_cookie(response)
    return {"ok": True, "csrf_token": csrf, "session_id": new_sid}


@app.get("/api/security/status", response_model=schemas.SecurityStatusOut)
def security_status(req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    cutoff = utcnow() - timedelta(days=settings.session_idle_days)
    sessions = (
        db.query(models.Session)
        .filter(
            models.Session.user_id == user.id,
            models.Session.last_seen_at >= cutoff,
        )
        .count()
    )
    latest_v2 = (
        db.query(func.max(models.VaultRecord.updated_at))
        .filter(models.VaultRecord.user_id == user.id)
        .scalar()
    )
    updated = latest_v2.isoformat() if hasattr(latest_v2, "isoformat") else str(latest_v2) if latest_v2 else None
    return schemas.SecurityStatusOut(
        username=user.username,
        session_active=True,
        active_sessions=sessions,
        vault_version=user.vault_revision,
        vault_revision=user.vault_revision,
        vault_updated_at=updated,
    )


@app.get("/api/security/events")
def list_security_events(req: Request, db: Session = Depends(get_db), limit: int = 50):
    user = _get_session_user(db, req)
    limit = min(max(limit, 1), 200)
    events = (
        db.query(models.SecurityEvent)
        .filter(models.SecurityEvent.username == user.username)
        .order_by(models.SecurityEvent.created_at.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "event_type": e.event_type,
            "ip_address": e.ip_address,
            "success": bool(e.success),
            "detail": getattr(e, "detail", None),
            "created_at": e.created_at.isoformat() if hasattr(e.created_at, "isoformat") else str(e.created_at),
        }
        for e in events
    ]


@app.get("/api/security/sessions", response_model=list[schemas.SessionInfoOut])
def list_sessions(req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    current_sid = _extract_session_id(req)
    current_hash = hash_session_token(current_sid) if current_sid else ""
    rows = (
        db.query(models.Session)
        .filter(models.Session.user_id == user.id)
        .order_by(models.Session.last_seen_at.desc())
        .all()
    )
    out: list[schemas.SessionInfoOut] = []
    for s in rows:
        created = s.created_at.isoformat() if hasattr(s.created_at, "isoformat") else str(s.created_at)
        seen = s.last_seen_at.isoformat() if hasattr(s.last_seen_at, "isoformat") else str(s.last_seen_at)
        out.append(
            schemas.SessionInfoOut(
                session_id_prefix=s.session_id[:8] + "…",
                created_at=created,
                last_seen_at=seen,
                is_current=s.session_id == current_hash,
            )
        )
    return out


# ─── Vault por registro (v2 API) ──────────────────────────────────────────────

def _prune_record_versions(db: Session, user_id: int, record_id: str, keep: int = 10) -> None:
    versions = (
        db.query(models.VaultRecordVersion.id, models.VaultRecordVersion.version)
        .filter(models.VaultRecordVersion.user_id == user_id, models.VaultRecordVersion.record_id == record_id)
        .order_by(models.VaultRecordVersion.version.desc())
        .all()
    )
    if len(versions) > keep:
        cutoff_id_list = [v.id for v in versions[keep:]]
        db.query(models.VaultRecordVersion).filter(models.VaultRecordVersion.id.in_(cutoff_id_list)).delete(
            synchronize_session=False
        )


def _prune_batch_record_versions(db: Session, user_id: int, record_ids: set[str], keep: int = 10) -> None:
    if not record_ids:
        return
    rows = (
        db.query(models.VaultRecordVersion.id, models.VaultRecordVersion.record_id, models.VaultRecordVersion.version)
        .filter(
            models.VaultRecordVersion.user_id == user_id,
            models.VaultRecordVersion.record_id.in_(list(record_ids)),
        )
        .order_by(models.VaultRecordVersion.record_id.asc(), models.VaultRecordVersion.version.desc())
        .all()
    )
    by_rec: dict[str, list[int]] = defaultdict(list)
    for row in rows:
        by_rec[row.record_id].append(row.id)
    to_delete: list[int] = []
    for id_list in by_rec.values():
        if len(id_list) > keep:
            to_delete.extend(id_list[keep:])
    if to_delete:
        db.query(models.VaultRecordVersion).filter(models.VaultRecordVersion.id.in_(to_delete)).delete(
            synchronize_session=False
        )


@app.get("/api/v2/sync", response_model=schemas.SyncResponseOut)
def sync_records(
    req: Request,
    since: int = Query(default=0, ge=0),
    cursor: str | None = Query(default=None),
    limit: int = Query(default=500, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    """Devuelve los registros que han cambiado desde la revision `since` (incluyendo lapidas)."""
    require_rate_limit(records_limiter.hit(client_ip(req)))
    user = _get_session_user(db, req)

    c_rev: int | None = None
    c_id: str | None = None
    if cursor:
        parts = cursor.split(":", 1)
        if len(parts) != 2:
            raise HTTPException(status_code=400, detail="Invalid cursor format")
        try:
            c_rev = int(parts[0])
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid cursor revision")
        c_id = validate_uuid4(parts[1])

    # Read revision & records from the same SQLite snapshot
    current_rev = (
        db.query(models.User.vault_revision)
        .filter(models.User.id == user.id)
        .scalar()
    )
    if current_rev is None:
        current_rev = 0

    query = db.query(models.VaultRecord).filter(
        models.VaultRecord.user_id == user.id,
        models.VaultRecord.revision > since,
    )
    if c_rev is not None and c_id is not None:
        query = query.filter(
            or_(
                models.VaultRecord.revision > c_rev,
                and_(models.VaultRecord.revision == c_rev, models.VaultRecord.id > c_id),
            )
        )

    query = query.order_by(models.VaultRecord.revision.asc(), models.VaultRecord.id.asc())
    records = query.limit(limit + 1).all()

    has_more = len(records) > limit
    if has_more:
        records = records[:limit]
        last_rec = records[-1]
        next_cursor = f"{last_rec.revision}:{last_rec.id}"
    else:
        next_cursor = None

    return schemas.SyncResponseOut(
        records=[
            schemas.SyncRecordOut(
                id=r.id,
                ciphertext_b64=r.ciphertext_b64,
                nonce_b64=r.nonce_b64,
                enc_v=r.enc_v,
                version=r.version,
                revision=r.revision,
                deleted=r.deleted,
                updated_at=r.updated_at.isoformat() if hasattr(r.updated_at, "isoformat") else str(r.updated_at) if r.updated_at else None,
            )
            for r in records
        ],
        current_revision=current_rev,
        has_more=has_more,
        next_cursor=next_cursor,
    )


@app.put("/api/v2/records/{record_id}", response_model=schemas.RecordPutOut)
def put_record(
    record_id: str,
    payload: schemas.RecordPutIn,
    req: Request,
    db: Session = Depends(get_db),
):
    """Crea o actualiza un registro individual con verificacion estricta de concurrencia optimista (base_version)."""
    require_rate_limit(records_limiter.hit(client_ip(req)))
    user = _get_session_user(db, req)
    clean_id = validate_uuid4(record_id)

    if payload.enc_v != 2:
        raise HTTPException(status_code=400, detail="Unsupported enc_v (whitelist: [2])")
    validate_b64_nonce(payload.nonce_b64)
    validate_b64_ciphertext(payload.ciphertext_b64, settings.record_max_ciphertext_bytes)

    db.execute(text("BEGIN IMMEDIATE"))

    u = db.query(models.User).filter(models.User.id == user.id).first()
    if not u:
        db.rollback()
        raise HTTPException(status_code=404, detail="User not found")

    rec = (
        db.query(models.VaultRecord)
        .filter(models.VaultRecord.user_id == u.id, models.VaultRecord.id == clean_id)
        .first()
    )

    if payload.base_version == 0:
        if rec and not rec.deleted:
            db.rollback()
            raise HTTPException(
                status_code=409,
                detail="Record already exists (base_version 0 conflict)",
            )
        total_active = (
            db.query(models.VaultRecord)
            .filter(models.VaultRecord.user_id == u.id, models.VaultRecord.deleted == False)
            .count()
        )
        if total_active >= settings.max_records_per_user:
            db.rollback()
            raise HTTPException(status_code=413, detail="Maximum records per user reached")

        u.vault_revision += 1
        new_rev = u.vault_revision

        if rec:
            new_version = rec.version + 1
            rec.ciphertext_b64 = payload.ciphertext_b64
            rec.nonce_b64 = payload.nonce_b64
            rec.enc_v = payload.enc_v
            rec.version = new_version
            rec.revision = new_rev
            rec.deleted = False
        else:
            new_version = 1
            rec = models.VaultRecord(
                user_id=u.id,
                id=clean_id,
                ciphertext_b64=payload.ciphertext_b64,
                nonce_b64=payload.nonce_b64,
                enc_v=payload.enc_v,
                version=new_version,
                revision=new_rev,
                deleted=False,
            )
            db.add(rec)
    else:
        if not rec or rec.deleted:
            db.rollback()
            raise HTTPException(status_code=404, detail="Record not found")
        if rec.version != payload.base_version:
            curr_info = {
                "id": rec.id,
                "ciphertext_b64": rec.ciphertext_b64,
                "nonce_b64": rec.nonce_b64,
                "enc_v": rec.enc_v,
                "version": rec.version,
                "revision": rec.revision,
                "deleted": rec.deleted,
                "updated_at": rec.updated_at.isoformat() if hasattr(rec.updated_at, "isoformat") else str(rec.updated_at) if rec.updated_at else None,
            }
            db.rollback()
            raise HTTPException(
                status_code=409,
                detail={"error": "VERSION_CONFLICT", "message": "Version conflict", "current_record": curr_info},
            )

        db.add(
            models.VaultRecordVersion(
                user_id=u.id,
                record_id=rec.id,
                version=rec.version,
                ciphertext_b64=rec.ciphertext_b64,
                nonce_b64=rec.nonce_b64,
                enc_v=rec.enc_v,
            )
        )
        db.flush()
        _prune_record_versions(db, u.id, rec.id, keep=10)

        u.vault_revision += 1
        new_rev = u.vault_revision
        new_version = rec.version + 1

        rec.ciphertext_b64 = payload.ciphertext_b64
        rec.nonce_b64 = payload.nonce_b64
        rec.enc_v = payload.enc_v
        rec.version = new_version
        rec.revision = new_rev
        rec.deleted = False

    db.commit()
    return schemas.RecordPutOut(
        id=rec.id,
        version=rec.version,
        revision=rec.revision,
        updated_at=rec.updated_at.isoformat() if hasattr(rec.updated_at, "isoformat") else str(rec.updated_at) if rec.updated_at else None,
    )


@app.post("/api/v2/records/batch", response_model=schemas.BatchPutOut)
async def batch_records(
    req: Request,
    db: Session = Depends(get_db),
):
    """Aplica hasta 500 operaciones en una sola transaccion atomica con limite de tamano y poda en lote."""
    require_rate_limit(records_limiter.hit(client_ip(req)))
    user = _get_session_user(db, req)

    content_len_hdr = req.headers.get("content-length")
    if content_len_hdr:
        try:
            if int(content_len_hdr) > settings.batch_max_body_bytes:
                raise HTTPException(status_code=413, detail="Batch request body exceeds maximum size")
        except ValueError:
            pass

    raw_body = await req.body()
    if len(raw_body) > settings.batch_max_body_bytes:
        raise HTTPException(status_code=413, detail="Batch request body exceeds maximum size")

    try:
        payload_data = json.loads(raw_body)
        payload = schemas.BatchPutIn.model_validate(payload_data)
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid batch payload")

    if not payload.operations:
        return schemas.BatchPutOut(success=True, applied=0, current_revision=user.vault_revision)

    if len(payload.operations) > settings.batch_max_ops:
        raise HTTPException(
            status_code=400,
            detail=f"Batch exceeds maximum operations limit ({settings.batch_max_ops})",
        )

    seen_ids: set[str] = set()
    for op in payload.operations:
        if op.op not in ("upsert", "delete"):
            raise HTTPException(status_code=400, detail=f"Invalid batch op: {op.op}")
        clean_id = validate_uuid4(op.id)
        if clean_id in seen_ids:
            raise HTTPException(status_code=400, detail=f"Duplicate record ID in batch: {clean_id}")
        seen_ids.add(clean_id)
        if op.op == "upsert":
            if op.enc_v != 2:
                raise HTTPException(status_code=400, detail="Unsupported enc_v in batch (must be 2)")
            validate_b64_nonce(op.nonce_b64)
            validate_b64_ciphertext(op.ciphertext_b64, settings.record_max_ciphertext_bytes)

    db.execute(text("BEGIN IMMEDIATE"))

    u = db.query(models.User).filter(models.User.id == user.id).first()
    if not u:
        db.rollback()
        raise HTTPException(status_code=404, detail="User not found")

    existing_map = {
        r.id: r
        for r in db.query(models.VaultRecord)
        .filter(models.VaultRecord.user_id == u.id, models.VaultRecord.id.in_(list(seen_ids)))
        .all()
    }

    conflicts = []
    new_inserts = 0
    for op in payload.operations:
        clean_id = op.id.lower()
        rec = existing_map.get(clean_id)
        if op.op == "upsert":
            if op.base_version == 0:
                if rec and not rec.deleted:
                    conflicts.append({"id": clean_id, "error": "already_exists", "current_version": rec.version})
                else:
                    new_inserts += 1
            else:
                if not rec or rec.deleted:
                    conflicts.append({"id": clean_id, "error": "not_found", "expected_version": op.base_version})
                elif rec.version != op.base_version:
                    conflicts.append({"id": clean_id, "error": "version_conflict", "current_version": rec.version, "base_version": op.base_version})
        elif op.op == "delete":
            if not rec or rec.deleted:
                conflicts.append({"id": clean_id, "error": "not_found"})
            elif rec.version != op.base_version:
                conflicts.append({"id": clean_id, "error": "version_conflict", "current_version": rec.version, "base_version": op.base_version})

    if conflicts:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail={"error": "VERSION_CONFLICT", "message": "Batch conflicts", "conflicts": conflicts},
        )

    total_active = (
        db.query(models.VaultRecord)
        .filter(models.VaultRecord.user_id == u.id, models.VaultRecord.deleted == False)
        .count()
    )
    if total_active + new_inserts > settings.max_records_per_user:
        db.rollback()
        raise HTTPException(status_code=413, detail="Maximum records per user reached")

    u.vault_revision += 1
    new_rev = u.vault_revision
    versioned_record_ids: set[str] = set()
    resulting_versions: dict[str, int] = {}

    for op in payload.operations:
        clean_id = op.id.lower()
        rec = existing_map.get(clean_id)
        if op.op == "upsert":
            if rec:
                if not rec.deleted and rec.ciphertext_b64:
                    db.add(
                        models.VaultRecordVersion(
                            user_id=u.id,
                            record_id=rec.id,
                            version=rec.version,
                            ciphertext_b64=rec.ciphertext_b64,
                            nonce_b64=rec.nonce_b64,
                            enc_v=rec.enc_v,
                        )
                    )
                    versioned_record_ids.add(rec.id)
                rec.ciphertext_b64 = op.ciphertext_b64
                rec.nonce_b64 = op.nonce_b64
                rec.enc_v = op.enc_v
                rec.version = rec.version + 1
                rec.revision = new_rev
                rec.deleted = False
                resulting_versions[clean_id] = rec.version
            else:
                new_rec = models.VaultRecord(
                    user_id=u.id,
                    id=clean_id,
                    ciphertext_b64=op.ciphertext_b64,
                    nonce_b64=op.nonce_b64,
                    enc_v=op.enc_v,
                    version=1,
                    revision=new_rev,
                    deleted=False,
                )
                db.add(new_rec)
                resulting_versions[clean_id] = 1
        elif op.op == "delete":
            db.add(
                models.VaultRecordVersion(
                    user_id=u.id,
                    record_id=rec.id,
                    version=rec.version,
                    ciphertext_b64=rec.ciphertext_b64,
                    nonce_b64=rec.nonce_b64,
                    enc_v=rec.enc_v,
                )
            )
            versioned_record_ids.add(rec.id)
            rec.deleted = True
            rec.ciphertext_b64 = ""
            rec.nonce_b64 = ""
            rec.version = rec.version + 1
            rec.revision = new_rev
            resulting_versions[clean_id] = rec.version

    if versioned_record_ids:
        db.flush()
        _prune_batch_record_versions(db, u.id, versioned_record_ids, keep=10)

    db.commit()
    return schemas.BatchPutOut(
        success=True,
        applied=len(payload.operations),
        current_revision=new_rev,
        versions=resulting_versions,
    )


@app.delete("/api/v2/records/{record_id}", response_model=schemas.RecordPutOut)
def delete_record(
    record_id: str,
    req: Request,
    base_version: int = Query(..., ge=1),
    db: Session = Depends(get_db),
):
    """Marca como lapida un registro (deleted=True) y archiva su version previa."""
    require_rate_limit(records_limiter.hit(client_ip(req)))
    user = _get_session_user(db, req)
    clean_id = validate_uuid4(record_id)

    db.execute(text("BEGIN IMMEDIATE"))

    u = db.query(models.User).filter(models.User.id == user.id).first()
    if not u:
        db.rollback()
        raise HTTPException(status_code=404, detail="User not found")

    rec = (
        db.query(models.VaultRecord)
        .filter(models.VaultRecord.user_id == u.id, models.VaultRecord.id == clean_id)
        .first()
    )
    if not rec or rec.deleted:
        db.rollback()
        raise HTTPException(status_code=404, detail="Record not found")

    if rec.version != base_version:
        curr_info = {
            "id": rec.id,
            "ciphertext_b64": rec.ciphertext_b64,
            "nonce_b64": rec.nonce_b64,
            "enc_v": rec.enc_v,
            "version": rec.version,
            "revision": rec.revision,
            "deleted": rec.deleted,
            "updated_at": rec.updated_at.isoformat() if hasattr(rec.updated_at, "isoformat") else str(rec.updated_at) if rec.updated_at else None,
        }
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail={"error": "VERSION_CONFLICT", "message": "Version conflict", "current_record": curr_info},
        )

    db.add(
        models.VaultRecordVersion(
            user_id=u.id,
            record_id=rec.id,
            version=rec.version,
            ciphertext_b64=rec.ciphertext_b64,
            nonce_b64=rec.nonce_b64,
            enc_v=rec.enc_v,
        )
    )
    db.flush()
    _prune_record_versions(db, u.id, rec.id, keep=10)

    u.vault_revision += 1
    new_rev = u.vault_revision
    new_version = rec.version + 1

    rec.deleted = True
    rec.ciphertext_b64 = ""
    rec.nonce_b64 = ""
    rec.version = new_version
    rec.revision = new_rev

    db.commit()
    return schemas.RecordPutOut(
        id=rec.id,
        version=rec.version,
        revision=rec.revision,
        updated_at=rec.updated_at.isoformat() if hasattr(rec.updated_at, "isoformat") else str(rec.updated_at) if rec.updated_at else None,
    )


@app.post("/api/v2/records/{record_id}/restore", response_model=schemas.RecordPutOut)
def restore_record_version(
    record_id: str,
    req: Request,
    version: int = Query(..., ge=1),
    db: Session = Depends(get_db),
):
    """Restaura una version previa archivada como version nueva activa del registro."""
    require_rate_limit(records_limiter.hit(client_ip(req)))
    user = _get_session_user(db, req)
    clean_id = validate_uuid4(record_id)

    db.execute(text("BEGIN IMMEDIATE"))

    u = db.query(models.User).filter(models.User.id == user.id).first()
    if not u:
        db.rollback()
        raise HTTPException(status_code=404, detail="User not found")

    archived = (
        db.query(models.VaultRecordVersion)
        .filter(
            models.VaultRecordVersion.user_id == u.id,
            models.VaultRecordVersion.record_id == clean_id,
            models.VaultRecordVersion.version == version,
        )
        .first()
    )
    if not archived:
        db.rollback()
        raise HTTPException(status_code=404, detail="Version not found")

    archived_ct = archived.ciphertext_b64
    archived_nonce = archived.nonce_b64
    archived_enc_v = archived.enc_v

    rec = (
        db.query(models.VaultRecord)
        .filter(models.VaultRecord.user_id == u.id, models.VaultRecord.id == clean_id)
        .first()
    )

    if not rec or rec.deleted:
        total_active = (
            db.query(models.VaultRecord)
            .filter(models.VaultRecord.user_id == u.id, models.VaultRecord.deleted == False)
            .count()
        )
        if total_active >= settings.max_records_per_user:
            db.rollback()
            raise HTTPException(status_code=413, detail="Maximum records per user reached")

    u.vault_revision += 1
    new_rev = u.vault_revision

    if rec:
        if not rec.deleted and rec.ciphertext_b64:
            db.add(
                models.VaultRecordVersion(
                    user_id=u.id,
                    record_id=rec.id,
                    version=rec.version,
                    ciphertext_b64=rec.ciphertext_b64,
                    nonce_b64=rec.nonce_b64,
                    enc_v=rec.enc_v,
                )
            )
            db.flush()
            _prune_record_versions(db, u.id, rec.id, keep=10)
        new_version = rec.version + 1
        rec.ciphertext_b64 = archived_ct
        rec.nonce_b64 = archived_nonce
        rec.enc_v = archived_enc_v
        rec.deleted = False
        rec.version = new_version
        rec.revision = new_rev
    else:
        new_version = 1
        rec = models.VaultRecord(
            user_id=u.id,
            id=clean_id,
            ciphertext_b64=archived_ct,
            nonce_b64=archived_nonce,
            enc_v=archived_enc_v,
            deleted=False,
            version=new_version,
            revision=new_rev,
        )
        db.add(rec)

    db.commit()
    return schemas.RecordPutOut(
        id=rec.id,
        version=rec.version,
        revision=rec.revision,
        updated_at=rec.updated_at.isoformat() if hasattr(rec.updated_at, "isoformat") else str(rec.updated_at) if rec.updated_at else None,
    )


@app.get("/api/v2/records/{record_id}/versions", response_model=list[schemas.RecordVersionOut])
def get_record_versions(
    record_id: str,
    req: Request,
    db: Session = Depends(get_db),
):
    """Devuelve las versiones archivadas de un registro."""
    user = _get_session_user(db, req)
    clean_id = validate_uuid4(record_id)

    versions = (
        db.query(models.VaultRecordVersion)
        .filter(models.VaultRecordVersion.user_id == user.id, models.VaultRecordVersion.record_id == clean_id)
        .order_by(models.VaultRecordVersion.version.desc())
        .all()
    )
    return [
        schemas.RecordVersionOut(
            version=v.version,
            ciphertext_b64=v.ciphertext_b64,
            nonce_b64=v.nonce_b64,
            enc_v=v.enc_v,
            created_at=v.created_at.isoformat() if hasattr(v.created_at, "isoformat") else str(v.created_at),
        )
        for v in versions
    ]


@app.get("/api/v2/vault-key", response_model=schemas.VaultKeyOut)
def get_v2_vault_key(
    req: Request,
    db: Session = Depends(get_db),
):
    """Devuelve la clave del vault cifrada con la clave maestra del usuario."""
    user = _get_session_user(db, req)
    return schemas.VaultKeyOut(
        wrapped_vault_key_b64=user.wrapped_vault_key_b64,
        wrapped_vault_key_nonce_b64=user.wrapped_vault_key_nonce_b64,
        vault_revision=user.vault_revision,
    )


# ── Archivos Adjuntos ─────────────────────────────────────────────────────────

_att_p = Path(settings.attachments_dir)
ATTACHMENTS_ROOT = (
    _att_p.resolve() if _att_p.is_absolute() else (Path(__file__).resolve().parents[2] / _att_p).resolve()
)


def _ensure_attachments_root() -> Path:
    ATTACHMENTS_ROOT.mkdir(parents=True, exist_ok=True)
    return ATTACHMENTS_ROOT


def _user_attachments_dir(user_id: int) -> Path:
    _ensure_attachments_root()
    d = (ATTACHMENTS_ROOT / str(user_id)).resolve()
    if not d.is_relative_to(ATTACHMENTS_ROOT):
        raise HTTPException(status_code=400, detail="Invalid attachment path")
    d.mkdir(parents=True, exist_ok=True)
    return d


def _safe_attachment_file_path(rel_path: str) -> Path:
    p = (ATTACHMENTS_ROOT / rel_path).resolve()
    if not p.is_relative_to(ATTACHMENTS_ROOT):
        raise HTTPException(status_code=400, detail="Invalid attachment path")
    return p


def _user_attachment_usage(db: Session, user_id: int) -> int:
    total = (
        db.query(func.coalesce(func.sum(models.Attachment.size_bytes), 0))
        .filter(models.Attachment.user_id == user_id)
        .scalar()
    )
    return int(total or 0)


@app.post("/api/attachments", response_model=schemas.AttachmentUploadOut)
async def upload_attachment(
    req: Request,
    db: Session = Depends(get_db),
    file: UploadFile = File(...),
    nonce_b64: str = Form(...),
):
    """Recibe un blob YA CIFRADO por el cliente con escritura en streaming a disco (sin buffer RAM de 20MB)."""
    require_rate_limit(records_limiter.hit(f"att_up:{client_ip(req)}"))
    user = _get_session_user(db, req)
    validate_b64_nonce(nonce_b64)

    attachment_id = str(uuid.uuid4())
    user_dir = _user_attachments_dir(user.id)
    file_path = (user_dir / f"{attachment_id}.bin").resolve()
    if not file_path.is_relative_to(ATTACHMENTS_ROOT):
        raise HTTPException(status_code=400, detail="Invalid file path")

    # Comprobación preliminar de cuota antes de escribir en disco
    prelim_usage = _user_attachment_usage(db, user.id)
    if prelim_usage >= settings.attachment_quota_bytes_per_user:
        raise HTTPException(status_code=413, detail="Cuota de almacenamiento de adjuntos superada")

    total_len = 0
    try:
        with open(file_path, "wb") as out_f:
            while True:
                chunk = await file.read(65536)
                if not chunk:
                    break
                total_len += len(chunk)
                if total_len > settings.attachment_max_bytes:
                    raise HTTPException(status_code=413, detail="Archivo demasiado grande")
                if prelim_usage + total_len > settings.attachment_quota_bytes_per_user:
                    raise HTTPException(status_code=413, detail="Cuota de almacenamiento de adjuntos superada")
                out_f.write(chunk)

        if total_len == 0:
            raise HTTPException(status_code=400, detail="El archivo adjunto no puede estar vacío")

        db.execute(text("BEGIN IMMEDIATE"))
        current_usage = _user_attachment_usage(db, user.id)
        if current_usage + total_len > settings.attachment_quota_bytes_per_user:
            db.rollback()
            raise HTTPException(status_code=413, detail="Cuota de almacenamiento de adjuntos superada")

        db.add(
            models.Attachment(
                id=attachment_id,
                user_id=user.id,
                file_path=str(file_path.relative_to(ATTACHMENTS_ROOT)),
                size_bytes=total_len,
                nonce_b64=nonce_b64,
            )
        )
        db.commit()
    except Exception:
        db.rollback()
        try:
            if file_path.exists():
                file_path.unlink()
        except Exception:
            pass
        raise

    return schemas.AttachmentUploadOut(id=attachment_id, ok=True)


@app.get("/api/attachments/{attachment_id}")
def download_attachment(attachment_id: str, req: Request, db: Session = Depends(get_db)):
    require_rate_limit(records_limiter.hit(f"att_dl:{client_ip(req)}"))
    user = _get_session_user(db, req)
    clean_id = validate_uuid4(attachment_id)
    att = db.query(models.Attachment).filter(models.Attachment.id == clean_id).first()
    if not att:
        raise HTTPException(status_code=404, detail="Adjunto no encontrado")

    if att.user_id != user.id:
        # Permitir descarga en modo lectura si el usuario tiene acceso de emergencia concedido
        grant = (
            db.query(models.EmergencyAccessGrant)
            .filter(
                models.EmergencyAccessGrant.grantor_id == att.user_id,
                models.EmergencyAccessGrant.grantee_id == user.id,
                models.EmergencyAccessGrant.status == "granted",
            )
            .first()
        )
        if not grant:
            raise HTTPException(status_code=404, detail="Adjunto no encontrado")

    file_path = _safe_attachment_file_path(att.file_path)
    if not file_path.exists():
        raise HTTPException(status_code=404, detail="Archivo no encontrado en disco")

    return FileResponse(
        path=str(file_path),
        media_type="application/octet-stream",
        headers={"X-PV-Nonce": att.nonce_b64},
    )


@app.delete("/api/attachments/{attachment_id}")
def delete_attachment(attachment_id: str, req: Request, db: Session = Depends(get_db)):
    require_rate_limit(records_limiter.hit(f"att_del:{client_ip(req)}"))
    user = _get_session_user(db, req)
    clean_id = validate_uuid4(attachment_id)
    att = (
        db.query(models.Attachment)
        .filter(models.Attachment.id == clean_id, models.Attachment.user_id == user.id)
        .first()
    )
    if not att:
        raise HTTPException(status_code=404, detail="Adjunto no encontrado")

    file_path = _safe_attachment_file_path(att.file_path)
    # Confirmar borrado en BD primero para evitar pérdida de datos si falla el commit
    db.delete(att)
    db.commit()
    try:
        if file_path.exists():
            file_path.unlink()
    except Exception as exc:
        logger.warning("Attachment file unlink warning after DB delete: %s", exc)
    return {"ok": True}


@app.get("/api/attachments/usage/summary")
def attachment_usage_summary(req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    used = _user_attachment_usage(db, user.id)
    return {"used_bytes": used, "quota_bytes": settings.attachment_quota_bytes_per_user}


# ── Claves públicas y Relaciones para Acceso de Emergencia ───────────────────

@app.put("/api/keypair")
def upload_keypair(payload: schemas.KeypairUploadIn, req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    validate_b64_bytes(payload.public_key_b64, "public_key_b64", min_bytes=32, max_bytes=128)
    validate_b64_bytes(payload.encrypted_private_key_b64, "encrypted_private_key_b64", min_bytes=16, max_bytes=256)
    validate_b64_nonce(payload.encrypted_private_key_nonce_b64)
    existing = db.query(models.UserKeypair).filter(models.UserKeypair.user_id == user.id).first()
    if existing:
        existing.public_key_b64 = payload.public_key_b64
        existing.encrypted_private_key_b64 = payload.encrypted_private_key_b64
        existing.encrypted_private_key_nonce_b64 = payload.encrypted_private_key_nonce_b64
    else:
        db.add(
            models.UserKeypair(
                user_id=user.id,
                public_key_b64=payload.public_key_b64,
                encrypted_private_key_b64=payload.encrypted_private_key_b64,
                encrypted_private_key_nonce_b64=payload.encrypted_private_key_nonce_b64,
            )
        )
    db.commit()
    return {"ok": True}


@app.get("/api/keypair", response_model=schemas.KeypairOut)
def get_own_keypair(req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    kp = db.query(models.UserKeypair).filter(models.UserKeypair.user_id == user.id).first()
    if not kp:
        raise HTTPException(status_code=404, detail="No has generado tu par de claves todavía")
    return schemas.KeypairOut(
        public_key_b64=kp.public_key_b64,
        encrypted_private_key_b64=kp.encrypted_private_key_b64,
        encrypted_private_key_nonce_b64=kp.encrypted_private_key_nonce_b64,
    )


@app.get("/api/keypair/public/{username}")
def get_public_key(username: str, req: Request, db: Session = Depends(get_db)):
    _get_session_user(db, req)
    username = validate_username(username)
    target = _user_by_username(db, username)
    kp = db.query(models.UserKeypair).filter(models.UserKeypair.user_id == target.id).first() if target else None
    if not target or not kp:
        raise HTTPException(status_code=404, detail="Clave pública de emergencia no disponible para ese usuario")
    return {"public_key_b64": kp.public_key_b64}


@app.post("/api/emergency/grant", response_model=schemas.EmergencyGrantOut)
def create_emergency_grant(payload: schemas.EmergencyGrantIn, req: Request, db: Session = Depends(get_db)):
    """El usuario actual (grantor) designa a otro usuario (grantee) como contacto de emergencia."""
    user = _get_session_user(db, req)
    grantee_username = validate_username(payload.grantee_username)
    grantee = _user_by_username(db, grantee_username)
    if not grantee:
        raise HTTPException(status_code=404, detail="Usuario destinatario no encontrado")
    if grantee.id == user.id:
        raise HTTPException(status_code=400, detail="No puedes designarte a ti mismo")

    validate_b64_bytes(payload.sealed_vault_key_b64, "sealed_vault_key_b64", min_bytes=32, max_bytes=512)

    existing = (
        db.query(models.EmergencyAccessGrant)
        .filter(
            models.EmergencyAccessGrant.grantor_id == user.id,
            models.EmergencyAccessGrant.grantee_id == grantee.id,
        )
        .first()
    )
    if existing:
        existing.sealed_vault_key_b64 = payload.sealed_vault_key_b64
        existing.wait_days = payload.wait_days
        existing.status = "active"
        existing.requested_at = None
        existing.decided_at = None
        db.commit()
        grant = existing
    else:
        grant = models.EmergencyAccessGrant(
            grantor_id=user.id,
            grantee_id=grantee.id,
            sealed_vault_key_b64=payload.sealed_vault_key_b64,
            wait_days=payload.wait_days,
            status="active",
        )
        db.add(grant)
        db.commit()

    _record_event(db, "emergency_grant_created", username=user.username, ip=client_ip(req))
    db.commit()
    return schemas.EmergencyGrantOut(
        id=grant.id, grantee_username=grantee.username, wait_days=grant.wait_days, status=grant.status
    )


@app.get("/api/emergency/given", response_model=list[schemas.EmergencyGrantOut])
def list_given_grants(req: Request, db: Session = Depends(get_db)):
    """Lista a quién el usuario actual ha dado acceso de emergencia (sin consultas N+1)."""
    user = _get_session_user(db, req)
    rows = (
        db.query(models.EmergencyAccessGrant, models.User.username)
        .outerjoin(models.User, models.User.id == models.EmergencyAccessGrant.grantee_id)
        .filter(models.EmergencyAccessGrant.grantor_id == user.id)
        .all()
    )
    return [
        schemas.EmergencyGrantOut(
            id=g.id,
            grantee_username=uname or "?",
            wait_days=g.wait_days,
            status=g.status,
        )
        for g, uname in rows
    ]


@app.get("/api/emergency/received", response_model=list[schemas.EmergencyReceivedOut])
def list_received_grants(req: Request, db: Session = Depends(get_db)):
    """Lista de quién el usuario actual puede recibir acceso de emergencia (sin consultas N+1)."""
    user = _get_session_user(db, req)
    rows = (
        db.query(models.EmergencyAccessGrant, models.User, models.UserKeypair.public_key_b64)
        .outerjoin(models.User, models.User.id == models.EmergencyAccessGrant.grantor_id)
        .outerjoin(models.UserKeypair, models.UserKeypair.user_id == models.EmergencyAccessGrant.grantor_id)
        .filter(models.EmergencyAccessGrant.grantee_id == user.id)
        .all()
    )
    out = []
    for g, grantor, pub_key in rows:
        available_at = None
        if g.status == "request_pending" and g.requested_at:
            req_dt = g.requested_at if g.requested_at.tzinfo else g.requested_at.replace(tzinfo=timezone.utc)
            available_at = (req_dt + timedelta(days=g.wait_days)).isoformat()
        out.append(
            schemas.EmergencyReceivedOut(
                id=g.id,
                grantor_user_id=grantor.id if grantor else None,
                grantor_username=grantor.username if grantor else "?",
                grantor_public_key_b64=pub_key or "",
                wait_days=g.wait_days,
                status=g.status,
                requested_at=g.requested_at.isoformat() if g.requested_at else None,
                available_at=available_at,
            )
        )
    return out


@app.post("/api/emergency/{grant_id}/request")
def request_emergency_access(grant_id: int, req: Request, db: Session = Depends(get_db)):
    """El grantee solicita activar el acceso. Empieza la cuenta atrás de wait_days."""
    user = _get_session_user(db, req)
    grant = (
        db.query(models.EmergencyAccessGrant)
        .filter(models.EmergencyAccessGrant.id == grant_id, models.EmergencyAccessGrant.grantee_id == user.id)
        .first()
    )
    if not grant:
        raise HTTPException(status_code=404, detail="Acceso de emergencia no encontrado")
    if grant.status not in ("active",):
        raise HTTPException(status_code=400, detail="Esta solicitud ya está en otro estado")

    if grant.wait_days == 0:
        grant.status = "granted"
        grant.decided_at = utcnow()
        grant.requested_at = utcnow()
    else:
        grant.status = "request_pending"
        grant.requested_at = utcnow()
    db.commit()
    _record_event(db, "emergency_access_requested", username=user.username, ip=client_ip(req))
    db.commit()
    return {"ok": True}


@app.post("/api/emergency/{grant_id}/approve")
def approve_emergency_access(grant_id: int, req: Request, db: Session = Depends(get_db)):
    """El grantor aprueba manualmente, sin esperar al plazo."""
    user = _get_session_user(db, req)
    grant = (
        db.query(models.EmergencyAccessGrant)
        .filter(models.EmergencyAccessGrant.id == grant_id, models.EmergencyAccessGrant.grantor_id == user.id)
        .first()
    )
    if not grant or grant.status != "request_pending":
        raise HTTPException(status_code=404, detail="Solicitud no encontrada o no pendiente")

    grant.status = "granted"
    grant.decided_at = utcnow()
    db.commit()
    _record_event(db, "emergency_access_approved", username=user.username, ip=client_ip(req))
    db.commit()
    return {"ok": True}


@app.post("/api/emergency/{grant_id}/deny")
def deny_emergency_access(grant_id: int, req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    grant = (
        db.query(models.EmergencyAccessGrant)
        .filter(models.EmergencyAccessGrant.id == grant_id, models.EmergencyAccessGrant.grantor_id == user.id)
        .first()
    )
    if not grant or grant.status != "request_pending":
        raise HTTPException(status_code=404, detail="Solicitud no encontrada o no pendiente")

    grant.status = "active"
    grant.requested_at = None
    grant.decided_at = utcnow()
    db.commit()
    _record_event(db, "emergency_access_denied", username=user.username, ip=client_ip(req))
    db.commit()
    return {"ok": True}


@app.post("/api/emergency/{grant_id}/revoke")
def revoke_emergency_access(grant_id: int, req: Request, db: Session = Depends(get_db)):
    """El grantor revoca el acceso por completo (lo borra)."""
    user = _get_session_user(db, req)
    grant = (
        db.query(models.EmergencyAccessGrant)
        .filter(models.EmergencyAccessGrant.id == grant_id, models.EmergencyAccessGrant.grantor_id == user.id)
        .first()
    )
    if not grant:
        raise HTTPException(status_code=404, detail="Acceso de emergencia no encontrado")
    db.delete(grant)
    db.commit()
    _record_event(db, "emergency_access_revoked", username=user.username, ip=client_ip(req))
    db.commit()
    return {"ok": True}


def _maybe_auto_grant(grant: models.EmergencyAccessGrant) -> bool:
    """Comprueba si una solicitud pendiente ya superó el plazo de espera y la auto-concede."""
    if grant.status != "request_pending" or not grant.requested_at:
        return False
    req_dt = grant.requested_at if grant.requested_at.tzinfo else grant.requested_at.replace(tzinfo=timezone.utc)
    if utcnow() - req_dt >= timedelta(days=grant.wait_days):
        grant.status = "granted"
        grant.decided_at = utcnow()
        return True
    return False


@app.get("/api/emergency/{grant_id}/vault-key")
def get_emergency_vault_key(grant_id: int, req: Request, db: Session = Depends(get_db)):
    """Devuelve el sobre cifrado de la vault key del grantor si el acceso está concedido."""
    user = _get_session_user(db, req)
    grant = (
        db.query(models.EmergencyAccessGrant)
        .filter(models.EmergencyAccessGrant.id == grant_id, models.EmergencyAccessGrant.grantee_id == user.id)
        .first()
    )
    if not grant:
        raise HTTPException(status_code=404, detail="Acceso de emergencia no encontrado")

    if _maybe_auto_grant(grant):
        db.commit()
        _record_event(db, "emergency_access_auto_granted", username=user.username, ip=client_ip(req))
        db.commit()

    if grant.status != "granted":
        raise HTTPException(status_code=403, detail="El acceso todavía no ha sido concedido")

    grantor = db.query(models.User).filter(models.User.id == grant.grantor_id).first()
    return {
        "grantor_user_id": grantor.id if grantor else None,
        "sealed_vault_key_b64": grant.sealed_vault_key_b64,
        "grantor_username": grantor.username if grantor else "?",
    }


@app.get("/api/emergency/{grant_id}/vault-readonly")
def get_emergency_readonly_vault(
    grant_id: int,
    req: Request,
    limit: int = Query(default=2000, ge=1, le=5000),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    """Devuelve el vault cifrado del grantor (solo lectura) si el acceso está concedido."""
    user = _get_session_user(db, req)
    grant = (
        db.query(models.EmergencyAccessGrant)
        .filter(models.EmergencyAccessGrant.id == grant_id, models.EmergencyAccessGrant.grantee_id == user.id)
        .first()
    )
    if not grant:
        raise HTTPException(status_code=403, detail="Acceso no concedido")

    if _maybe_auto_grant(grant):
        db.commit()
        _record_event(db, "emergency_access_auto_granted", username=user.username, ip=client_ip(req))
        db.commit()

    if grant.status != "granted":
        raise HTTPException(status_code=403, detail="Acceso no concedido")

    total_count = (
        db.query(models.VaultRecord)
        .filter(models.VaultRecord.user_id == grant.grantor_id, models.VaultRecord.deleted == False)
        .count()
    )
    records = (
        db.query(models.VaultRecord)
        .filter(models.VaultRecord.user_id == grant.grantor_id, models.VaultRecord.deleted == False)
        .order_by(models.VaultRecord.revision.asc(), models.VaultRecord.id.asc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    vault = db.query(models.VaultBlob).filter(models.VaultBlob.user_id == grant.grantor_id).first()
    return {
        "records": [
            {
                "id": r.id,
                "ciphertext_b64": r.ciphertext_b64,
                "nonce_b64": r.nonce_b64,
                "enc_v": r.enc_v,
                "version": r.version,
            }
            for r in records
        ],
        "total": total_count,
        "has_more": (offset + len(records)) < total_count,
        "vault_ciphertext_b64": vault.vault_ciphertext_b64 if vault else "",
        "vault_nonce_b64": vault.vault_nonce_b64 if vault else "",
        "vault_version": vault.vault_version if vault else 0,
    }


# ── Kit de Recuperación y Olvido de Contraseña ───────────────────────────────

@app.put("/api/auth/recovery-kit")
def setup_recovery_kit(payload: schemas.RecoveryKitSetupIn, req: Request, db: Session = Depends(get_db)):
    """El usuario YA autenticado configura (o regenera) su kit de recuperación."""
    user = _get_session_user(db, req)
    validate_b64_bytes(payload.recovery_wrapped_vault_key_b64, "recovery_wrapped_vault_key_b64", min_bytes=16, max_bytes=2048)
    validate_b64_nonce(payload.recovery_wrapped_nonce_b64)
    validate_verifier_b64(payload.recovery_verifier_b64)

    user.recovery_wrapped_vault_key_b64 = payload.recovery_wrapped_vault_key_b64
    user.recovery_wrapped_nonce_b64 = payload.recovery_wrapped_nonce_b64
    user.recovery_verifier_b64 = payload.recovery_verifier_b64
    user.recovery_kit_created_at = utcnow()
    db.commit()
    _record_event(db, "recovery_kit_created", username=user.username, ip=client_ip(req))
    db.commit()
    return {"ok": True}


@app.get("/api/auth/recovery-kit/status")
def recovery_kit_status(req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    return {
        "configured": user.recovery_wrapped_vault_key_b64 is not None,
        "created_at": user.recovery_kit_created_at.isoformat() if user.recovery_kit_created_at else None,
    }


@app.post("/api/auth/recovery/verify", response_model=schemas.RecoveryVerifyOut)
def verify_recovery_code(payload: schemas.RecoveryVerifyIn, req: Request, db: Session = Depends(get_db)):
    """Paso 1 de la recuperación: valida el verifier del código localmente calculado."""
    _cleanup_expired_recovery_tokens()
    require_rate_limit(recovery_limiter.hit(client_ip(req)))

    username = validate_username(payload.username)
    user = _user_by_username(db, username)

    expected = user.recovery_verifier_b64 if (user and user.recovery_verifier_b64) else _DUMMY_VERIFIER_B64
    ok = constant_time_equals(payload.recovery_verifier_b64, expected)

    if not user or not user.recovery_verifier_b64 or not ok:
        _record_event(db, "recovery_verify_failed", username=username, ip=client_ip(req), success=False)
        db.commit()
        raise HTTPException(status_code=401, detail="Código de recuperación inválido")

    token = secrets.token_urlsafe(32)
    RECOVERY_SESSION_TOKENS[token] = (user.id, time.time() + 600)

    _record_event(db, "recovery_verify_success", username=user.username, ip=client_ip(req), success=True)
    db.commit()

    return schemas.RecoveryVerifyOut(
        recovery_session_token=token,
        recovery_wrapped_vault_key_b64=user.recovery_wrapped_vault_key_b64,
        recovery_wrapped_nonce_b64=user.recovery_wrapped_nonce_b64,
    )


@app.post("/api/auth/recovery/finalize")
def finalize_recovery(payload: schemas.RecoveryFinalizeIn, req: Request, db: Session = Depends(get_db)):
    """Paso 2: establece contraseña maestra nueva e invalida el kit de recuperación (un solo uso)."""
    require_rate_limit(recovery_limiter.hit(f"rec_fin:{client_ip(req)}"))
    if payload.kdf_params is not None:
        _validate_kdf(payload.kdf_params)
    validate_verifier_b64(payload.new_auth_verifier_b64)
    validate_b64_salt(payload.new_vault_key_salt_b64)
    validate_b64_bytes(payload.new_wrapped_vault_key_b64, "new_wrapped_vault_key_b64", min_bytes=16, max_bytes=2048)
    validate_b64_nonce(payload.new_vault_key_iv_b64)

    entry = RECOVERY_SESSION_TOKENS.pop(payload.recovery_session_token, None)
    if not entry:
        raise HTTPException(status_code=401, detail="Token de recuperación inválido o expirado")
    user_id, expires_at = entry
    if time.time() > expires_at:
        raise HTTPException(status_code=401, detail="Token de recuperación expirado")

    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    if payload.kdf_params is not None:
        user.kdf_params_json = json.dumps(payload.kdf_params)

    user.auth_verifier_b64 = hash_auth_verifier(payload.new_auth_verifier_b64)
    user.wrapped_vault_key_b64 = payload.new_wrapped_vault_key_b64
    user.wrapped_vault_key_nonce_b64 = payload.new_vault_key_iv_b64
    user.auth_salt_b64 = payload.new_vault_key_salt_b64

    # Invalidate one-time recovery kit after use
    user.recovery_wrapped_vault_key_b64 = None
    user.recovery_wrapped_nonce_b64 = None
    user.recovery_verifier_b64 = None
    user.recovery_kit_created_at = None

    # Invalidate all active sessions and trusted devices
    db.query(models.Session).filter(models.Session.user_id == user.id).delete(synchronize_session=False)
    db.query(models.TrustedDevice).filter(models.TrustedDevice.user_id == user.id).delete(synchronize_session=False)

    db.commit()
    _record_event(db, "recovery_completed", username=user.username, ip=client_ip(req), success=True)
    fp = hashlib.sha256(payload.new_wrapped_vault_key_b64.encode()).hexdigest()[:12]
    _record_event(db, "vault_key_rewrapped", username=user.username, ip=client_ip(req), detail=fp)
    db.commit()
    return {"ok": True}


def _notify_recovery_request(username: str, ip: str, user_agent: str) -> None:
    """Envia notificación HTML escapada al administrador por SMTP si está configurado."""
    target_email = settings.admin_notify_email.strip()
    if not settings.smtp_host or not target_email:
        logger.info("Recovery notification skipped: SMTP or PV_ADMIN_NOTIFY_EMAIL not configured.")
        return

    current_time_str = utcnow().strftime("%Y-%m-%d %H:%M:%S UTC")
    safe_user = html.escape(username)
    safe_ip = html.escape(ip)
    safe_ua = html.escape(user_agent[:250])

    html_content = f"""
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <title>Solicitud de recuperación de cuenta</title>
    </head>
    <body style="font-family: system-ui, -apple-system, sans-serif; background-color: #0b0f19; color: #f1f5f9; padding: 30px; margin: 0;">
        <div style="max-width: 600px; margin: 0 auto; background-color: #111827; border: 1px solid #1f2937; border-radius: 12px; padding: 30px;">
            <h1 style="color: #a21caf; font-size: 24px; margin-top: 0; border-bottom: 1px solid #1f2937; padding-bottom: 15px; text-align: center;">
                Solicitud de Recuperación de Cuenta
            </h1>
            <p style="font-size: 14px; color: #9ca3af;">
                El usuario <strong>{safe_user}</strong> ha indicado que no recuerda su credencial de acceso y ha solicitado ayuda para recuperar su cuenta.
            </p>
            <h3 style="color: #f1f5f9; font-size: 16px; margin-top: 24px;">Detalles de la solicitud:</h3>
            <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #d1d5db; margin-top: 10px;">
                <tr style="border-bottom: 1px solid #1f2937;">
                    <td style="padding: 8px 0; font-weight: bold; width: 30%;">Fecha/Hora:</td>
                    <td style="padding: 8px 0;">{current_time_str}</td>
                </tr>
                <tr style="border-bottom: 1px solid #1f2937;">
                    <td style="padding: 8px 0; font-weight: bold;">Dirección IP:</td>
                    <td style="padding: 8px 0; font-family: monospace;">{safe_ip}</td>
                </tr>
                <tr>
                    <td style="padding: 8px 0; font-weight: bold;">Navegador/Dispositivo:</td>
                    <td style="padding: 8px 0; font-size: 12px;">{safe_ua}</td>
                </tr>
            </table>
        </div>
    </body>
    </html>
    """

    try:
        msg = MIMEText(html_content, "html", "utf-8")
        msg["Subject"] = Header(f"Private Vault: Aviso de recuperación para {safe_user}", "utf-8")
        msg["From"] = settings.smtp_from
        msg["To"] = target_email

        if settings.smtp_port == 465:
            with smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=10) as server:
                if settings.smtp_user and settings.smtp_password:
                    server.login(settings.smtp_user, settings.smtp_password)
                server.sendmail(settings.smtp_from, [target_email], msg.as_string())
        else:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
                try:
                    server.starttls()
                except Exception:
                    pass
                if settings.smtp_user and settings.smtp_password:
                    server.login(settings.smtp_user, settings.smtp_password)
                server.sendmail(settings.smtp_from, [target_email], msg.as_string())
    except Exception as exc:
        logger.warning("Error sending recovery SMTP email: %s", exc)


@app.post("/api/admin/users/{user_id}/recovery-kit")
def admin_set_recovery_kit(user_id: int, payload: schemas.RecoveryKitSetupIn, req: Request, db: Session = Depends(get_db)):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    validate_b64_bytes(payload.recovery_wrapped_vault_key_b64, "recovery_wrapped_vault_key_b64", min_bytes=16, max_bytes=2048)
    validate_b64_nonce(payload.recovery_wrapped_nonce_b64)
    validate_verifier_b64(payload.recovery_verifier_b64)

    target = db.query(models.User).filter(models.User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    target.recovery_wrapped_vault_key_b64 = payload.recovery_wrapped_vault_key_b64
    target.recovery_wrapped_nonce_b64 = payload.recovery_wrapped_nonce_b64
    target.recovery_verifier_b64 = payload.recovery_verifier_b64
    target.recovery_kit_created_at = utcnow()
    db.commit()

    _record_event(
        db,
        "admin_recovery_kit_issued",
        username=current_user.username,
        ip=client_ip(req),
        detail=f"target={target.username}",
    )
    db.commit()
    return {"ok": True}


@app.post("/api/auth/forgot-password")
def forgot_password(
    payload: schemas.ForgotPasswordIn,
    req: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    ip = client_ip(req)
    require_rate_limit(recovery_limiter.hit(ip))

    username = validate_username(payload.username)
    user = _user_by_username(db, username)
    if user:
        user_agent = req.headers.get("user-agent", "Desconocido")
        background_tasks.add_task(_notify_recovery_request, user.username, ip, user_agent)
        _record_event(db, "forgot_password_request", username=user.username, ip=ip, success=True)

        support_item = models.SupportRequest(
            username=user.username,
            request_type="Olvido de Contraseña",
            message=f"El usuario solicitó asistencia de recuperación desde la IP {ip} ({user_agent[:100]}).",
        )
        db.add(support_item)
        db.commit()

    return {"ok": True}


# ── Panel de Administración ───────────────────────────────────────────────────

@app.get("/api/admin/users")
def admin_list_users(req: Request, db: Session = Depends(get_db)):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    users = db.query(models.User).order_by(models.User.id.asc()).all()
    rec_counts = dict(
        db.query(models.VaultRecord.user_id, func.count(models.VaultRecord.id))
        .filter(models.VaultRecord.deleted == False)
        .group_by(models.VaultRecord.user_id)
        .all()
    )
    sess_counts = dict(
        db.query(models.Session.user_id, func.count(models.Session.id))
        .group_by(models.Session.user_id)
        .all()
    )
    att_bytes = dict(
        db.query(models.Attachment.user_id, func.coalesce(func.sum(models.Attachment.size_bytes), 0))
        .group_by(models.Attachment.user_id)
        .all()
    )
    return [
        {
            "id": u.id,
            "username": u.username,
            "is_admin": u.is_admin or _is_designated_admin(u.username),
            "totp_enabled": bool(u.totp_enabled),
            "recovery_kit_configured": u.recovery_wrapped_vault_key_b64 is not None,
            "records_count": int(rec_counts.get(u.id, 0)),
            "active_sessions": int(sess_counts.get(u.id, 0)),
            "attachment_bytes_used": int(att_bytes.get(u.id, 0) or 0),
            "created_at": u.created_at.isoformat() if hasattr(u.created_at, "isoformat") else str(u.created_at),
        }
        for u in users
    ]


@app.post("/api/admin/users/{user_id}/reset-totp")
def admin_reset_user_totp(user_id: int, req: Request, db: Session = Depends(get_db)):
    """Permite al administrador desactivar el 2FA de un usuario que perdió su teléfono y códigos de respaldo."""
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    target = db.query(models.User).filter(models.User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    target.totp_enabled = False
    target.totp_secret_encrypted = None
    target.totp_backup_codes_json = None
    target.totp_last_used_timestep = None
    _record_event(
        db,
        "admin_reset_totp",
        username=current_user.username,
        ip=client_ip(req),
        detail=f"target={target.username}",
    )
    db.commit()
    return {"ok": True}


@app.post("/api/admin/invites", response_model=schemas.InviteOut)
def admin_create_invite(payload: schemas.InviteCreateIn, req: Request, db: Session = Depends(get_db)):
    """Genera un código de invitación de un solo uso para incorporar familiares o amigos."""
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    raw_bytes = secrets.token_bytes(10)
    b32 = base64.b32encode(raw_bytes).decode("ascii").rstrip("=")
    formatted_code = f"{b32[:4]}-{b32[4:8]}-{b32[8:12]}-{b32[12:16]}"
    expires_at = utcnow() + timedelta(hours=payload.expires_hours)

    inv = models.InviteCode(
        code_hash=hash_invite_code(formatted_code),
        code_prefix=formatted_code[:9] + "…",
        label=(payload.label or "").strip() or None,
        created_by_user_id=current_user.id,
        expires_at=expires_at,
    )
    db.add(inv)
    _record_event(
        db,
        "admin_invite_created",
        username=current_user.username,
        ip=client_ip(req),
        detail=inv.label or inv.code_prefix,
    )
    db.commit()
    db.refresh(inv)
    return schemas.InviteOut(
        id=inv.id,
        code_prefix=inv.code_prefix,
        label=inv.label,
        used_by_username=inv.used_by_username,
        expires_at=inv.expires_at.isoformat() if hasattr(inv.expires_at, "isoformat") else str(inv.expires_at),
        used_at=None,
        created_at=inv.created_at.isoformat() if hasattr(inv.created_at, "isoformat") else str(inv.created_at),
        code=formatted_code,
    )


@app.get("/api/admin/invites", response_model=list[schemas.InviteOut])
def admin_list_invites(req: Request, db: Session = Depends(get_db)):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    rows = db.query(models.InviteCode).order_by(models.InviteCode.created_at.desc()).limit(200).all()
    return [
        schemas.InviteOut(
            id=r.id,
            code_prefix=r.code_prefix,
            label=r.label,
            used_by_username=r.used_by_username,
            expires_at=r.expires_at.isoformat() if hasattr(r.expires_at, "isoformat") else str(r.expires_at) if r.expires_at else None,
            used_at=r.used_at.isoformat() if hasattr(r.used_at, "isoformat") else str(r.used_at) if r.used_at else None,
            created_at=r.created_at.isoformat() if hasattr(r.created_at, "isoformat") else str(r.created_at) if r.created_at else None,
            code=None,
        )
        for r in rows
    ]


@app.delete("/api/admin/invites/{invite_id}")
def admin_revoke_invite(invite_id: int, req: Request, db: Session = Depends(get_db)):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    deleted = db.query(models.InviteCode).filter(models.InviteCode.id == invite_id).delete(synchronize_session=False)
    if not deleted:
        raise HTTPException(status_code=404, detail="Invitación no encontrada")
    db.commit()
    return {"ok": True}


@app.get("/api/admin/security-events")
def admin_list_all_security_events(req: Request, db: Session = Depends(get_db), limit: int = 500):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")
    limit = min(max(limit, 1), 1000)
    events = (
        db.query(models.SecurityEvent)
        .order_by(models.SecurityEvent.created_at.desc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": e.id,
            "username": e.username or "Anónimo",
            "event_type": e.event_type,
            "ip_address": e.ip_address,
            "success": bool(e.success),
            "detail": getattr(e, "detail", None),
            "created_at": e.created_at.isoformat() if hasattr(e.created_at, "isoformat") else str(e.created_at),
        }
        for e in events
    ]


@app.delete("/api/admin/users/{user_id}")
def admin_delete_user(user_id: int, req: Request, db: Session = Depends(get_db)):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    user_to_delete = db.query(models.User).filter(models.User.id == user_id).first()
    if not user_to_delete:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    if _is_designated_admin(user_to_delete.username):
        raise HTTPException(status_code=400, detail="No puedes eliminar al administrador principal")

    deleted_username = user_to_delete.username
    attachment_paths = []
    for att in db.query(models.Attachment).filter(models.Attachment.user_id == user_id).all():
        try:
            attachment_paths.append(_safe_attachment_file_path(att.file_path))
        except Exception as exc:
            logger.warning("Skipping unsafe attachment path during user deletion: %s", exc)

    db.query(models.TrustedDevice).filter(models.TrustedDevice.user_id == user_id).delete(synchronize_session=False)
    db.query(models.Session).filter(models.Session.user_id == user_id).delete(synchronize_session=False)
    db.query(models.VaultRecordVersion).filter(models.VaultRecordVersion.user_id == user_id).delete(synchronize_session=False)
    db.query(models.VaultRecord).filter(models.VaultRecord.user_id == user_id).delete(synchronize_session=False)
    db.query(models.VaultSnapshot).filter(models.VaultSnapshot.user_id == user_id).delete(synchronize_session=False)
    db.query(models.UserKeypair).filter(models.UserKeypair.user_id == user_id).delete(synchronize_session=False)
    db.query(models.EmergencyAccessGrant).filter(
        (models.EmergencyAccessGrant.grantor_id == user_id) | (models.EmergencyAccessGrant.grantee_id == user_id)
    ).delete(synchronize_session=False)
    db.query(models.Attachment).filter(models.Attachment.user_id == user_id).delete(synchronize_session=False)
    db.query(models.VaultBlob).filter(models.VaultBlob.user_id == user_id).delete(synchronize_session=False)

    db.delete(user_to_delete)
    _record_event(
        db,
        "admin_delete_user",
        username=current_user.username,
        ip=client_ip(req),
        detail=f"target={deleted_username}",
    )
    db.commit()

    # Borrar ficheros físicos solo después del commit para no perder datos si falla la transacción
    for p in attachment_paths:
        try:
            if p.exists():
                p.unlink()
        except Exception as exc:
            logger.warning("Failed to delete attachment file: %s", exc)
    user_att_dir = (ATTACHMENTS_ROOT / str(user_id)).resolve()
    if user_att_dir.exists() and user_att_dir.is_relative_to(ATTACHMENTS_ROOT):
        try:
            user_att_dir.rmdir()
        except Exception:
            pass
    return {"ok": True}


@app.post("/api/admin/users/{user_id}/logout-all")
def admin_logout_user(user_id: int, req: Request, db: Session = Depends(get_db)):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    target = db.query(models.User).filter(models.User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")

    db.query(models.Session).filter(models.Session.user_id == user_id).delete(synchronize_session=False)
    # También revocar tokens transitorios de pre-auth/recovery de ese usuario
    for k in [t for t, d in PRE_AUTH_TOKENS.items() if d.get("user_id") == user_id]:
        PRE_AUTH_TOKENS.pop(k, None)
    for k in [t for t, (uid, _) in RECOVERY_SESSION_TOKENS.items() if uid == user_id]:
        RECOVERY_SESSION_TOKENS.pop(k, None)

    _record_event(
        db,
        "admin_logout_user",
        username=current_user.username,
        ip=client_ip(req),
        detail=f"target={target.username}",
    )
    db.commit()
    return {"ok": True}


@app.get("/api/admin/backup/export")
def admin_export_backup(req: Request, db: Session = Depends(get_db)):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    # Lectura consistente en una sola transacción SQLite (sin snapshots partidos)
    db.execute(text("BEGIN DEFERRED"))
    try:
        users = db.query(models.User).all()
        vault_blobs = db.query(models.VaultBlob).all()
        records = db.query(models.VaultRecord).all()
        record_versions = db.query(models.VaultRecordVersion).all()
        attachments = db.query(models.Attachment).all()
        keypairs = db.query(models.UserKeypair).all()
        trusted_devices = db.query(models.TrustedDevice).all()
        emergency_grants = db.query(models.EmergencyAccessGrant).all()
    finally:
        db.rollback()

    records_by_user: dict[int, list[dict]] = defaultdict(list)
    for r in records:
        records_by_user[r.user_id].append(
            {
                "id": r.id,
                "ciphertext_b64": r.ciphertext_b64,
                "nonce_b64": r.nonce_b64,
                "enc_v": r.enc_v,
                "version": r.version,
                "revision": r.revision,
                "deleted": r.deleted,
                "updated_at": r.updated_at.isoformat() if hasattr(r.updated_at, "isoformat") else str(r.updated_at) if r.updated_at else None,
            }
        )

    versions_by_user: dict[int, list[dict]] = defaultdict(list)
    for rv in record_versions:
        versions_by_user[rv.user_id].append(
            {
                "record_id": rv.record_id,
                "version": rv.version,
                "ciphertext_b64": rv.ciphertext_b64,
                "nonce_b64": rv.nonce_b64,
                "enc_v": rv.enc_v,
                "created_at": rv.created_at.isoformat() if hasattr(rv.created_at, "isoformat") else str(rv.created_at) if rv.created_at else None,
            }
        )

    attachments_by_user: dict[int, list[dict]] = defaultdict(list)
    for att in attachments:
        attachments_by_user[att.user_id].append(
            {
                "id": att.id,
                "file_path": att.file_path,
                "size_bytes": att.size_bytes,
                "nonce_b64": att.nonce_b64,
                "created_at": att.created_at.isoformat() if hasattr(att.created_at, "isoformat") else str(att.created_at) if att.created_at else None,
            }
        )

    keypair_by_user: dict[int, dict] = {}
    for kp in keypairs:
        keypair_by_user[kp.user_id] = {
            "public_key_b64": kp.public_key_b64,
            "encrypted_private_key_b64": kp.encrypted_private_key_b64,
            "encrypted_private_key_nonce_b64": kp.encrypted_private_key_nonce_b64,
            "created_at": kp.created_at.isoformat() if hasattr(kp.created_at, "isoformat") else str(kp.created_at) if kp.created_at else None,
        }

    devices_by_user: dict[int, list[dict]] = defaultdict(list)
    for d in trusted_devices:
        devices_by_user[d.user_id].append(
            {
                "device_id": d.device_id,
                "device_name": d.device_name,
                "browser": d.browser,
                "os": d.os,
                "ip_address": d.ip_address,
                "created_at": d.created_at.isoformat() if hasattr(d.created_at, "isoformat") else str(d.created_at) if d.created_at else None,
                "last_used_at": d.last_used_at.isoformat() if hasattr(d.last_used_at, "isoformat") else str(d.last_used_at) if d.last_used_at else None,
            }
        )

    _record_event(db, "admin_backup_export", username=current_user.username, ip=client_ip(req))
    db.commit()

    return {
        "is_admin_backup": True,
        "users": [
            {
                "id": u.id,
                "username": u.username,
                "auth_salt_b64": u.auth_salt_b64,
                "auth_verifier_b64": u.auth_verifier_b64,
                "kdf_params_json": u.kdf_params_json,
                "wrapped_vault_key_b64": u.wrapped_vault_key_b64,
                "wrapped_vault_key_nonce_b64": u.wrapped_vault_key_nonce_b64,
                "totp_enabled": u.totp_enabled,
                "totp_secret_encrypted": u.totp_secret_encrypted,
                "totp_backup_codes_json": u.totp_backup_codes_json,
                "totp_last_used_timestep": u.totp_last_used_timestep,
                "recovery_wrapped_vault_key_b64": u.recovery_wrapped_vault_key_b64,
                "recovery_wrapped_nonce_b64": u.recovery_wrapped_nonce_b64,
                "recovery_verifier_b64": u.recovery_verifier_b64,
                "recovery_kit_created_at": u.recovery_kit_created_at.isoformat() if u.recovery_kit_created_at else None,
                "is_admin": u.is_admin,
                "vault_revision": u.vault_revision,
                "created_at": u.created_at.isoformat() if hasattr(u.created_at, "isoformat") else str(u.created_at),
                "updated_at": u.updated_at.isoformat() if hasattr(u.updated_at, "isoformat") else str(u.updated_at),
                "vault_records": records_by_user[u.id],
                "vault_record_versions": versions_by_user[u.id],
                "attachments": attachments_by_user[u.id],
                "keypair": keypair_by_user.get(u.id),
                "trusted_devices": devices_by_user[u.id],
            }
            for u in users
        ],
        "vault_blobs": [
            {
                "user_id": vb.user_id,
                "vault_ciphertext_b64": vb.vault_ciphertext_b64,
                "vault_nonce_b64": vb.vault_nonce_b64,
                "vault_version": vb.vault_version,
            }
            for vb in vault_blobs
        ],
        "emergency_access_grants": [
            {
                "grantor_id": g.grantor_id,
                "grantee_id": g.grantee_id,
                "sealed_vault_key_b64": g.sealed_vault_key_b64,
                "wait_days": g.wait_days,
                "status": g.status,
                "requested_at": g.requested_at.isoformat() if hasattr(g.requested_at, "isoformat") else str(g.requested_at) if g.requested_at else None,
                "decided_at": g.decided_at.isoformat() if hasattr(g.decided_at, "isoformat") else str(g.decided_at) if g.decided_at else None,
                "created_at": g.created_at.isoformat() if hasattr(g.created_at, "isoformat") else str(g.created_at) if g.created_at else None,
            }
            for g in emergency_grants
        ],
    }


def _parse_iso_dt(val: str | None) -> datetime | None:
    if not val:
        return None
    try:
        return datetime.fromisoformat(val)
    except Exception:
        return None


@app.post("/api/admin/backup/import")
def admin_import_backup(payload: schemas.AdminBackupImportIn, req: Request, db: Session = Depends(get_db)):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    if not payload.is_admin_backup:
        raise HTTPException(status_code=400, detail="Formato de copia de seguridad administrativa no válido")

    if not payload.users:
        raise HTTPException(status_code=400, detail="El backup no contiene ningún usuario; operación cancelada por seguridad")

    admin_in_backup = any(_is_designated_admin(u.username) for u in payload.users)
    if not admin_in_backup:
        raise HTTPException(
            status_code=400,
            detail=f"El backup no incluye la cuenta de administrador ('{settings.admin_username}'). Operación cancelada.",
        )

    active_sid = _extract_session_id(req)
    active_sid_hash = hash_session_token(active_sid) if active_sid else None
    active_username = current_user.username

    try:
        db.execute(text("BEGIN IMMEDIATE"))
        db.query(models.TrustedDevice).delete(synchronize_session=False)
        db.query(models.EmergencyAccessGrant).delete(synchronize_session=False)
        db.query(models.UserKeypair).delete(synchronize_session=False)
        db.query(models.Attachment).delete(synchronize_session=False)
        db.query(models.VaultRecordVersion).delete(synchronize_session=False)
        db.query(models.VaultRecord).delete(synchronize_session=False)
        db.query(models.VaultSnapshot).delete(synchronize_session=False)
        db.query(models.VaultBlob).delete(synchronize_session=False)
        db.query(models.Session).delete(synchronize_session=False)
        db.query(models.User).delete(synchronize_session=False)

        for u in payload.users:
            created_at_dt = _parse_iso_dt(u.created_at)
            updated_at_dt = _parse_iso_dt(u.updated_at)
            recovery_kit_dt = _parse_iso_dt(u.recovery_kit_created_at)

            user = models.User(
                id=u.id,
                username=u.username,
                auth_salt_b64=u.auth_salt_b64,
                auth_verifier_b64=u.auth_verifier_b64,
                kdf_params_json=u.kdf_params_json,
                wrapped_vault_key_b64=u.wrapped_vault_key_b64,
                wrapped_vault_key_nonce_b64=u.wrapped_vault_key_nonce_b64,
                totp_enabled=u.totp_enabled,
                totp_secret_encrypted=u.totp_secret_encrypted,
                totp_backup_codes_json=u.totp_backup_codes_json,
                totp_last_used_timestep=u.totp_last_used_timestep,
                recovery_wrapped_vault_key_b64=u.recovery_wrapped_vault_key_b64,
                recovery_wrapped_nonce_b64=u.recovery_wrapped_nonce_b64,
                recovery_verifier_b64=u.recovery_verifier_b64,
                recovery_kit_created_at=recovery_kit_dt,
                is_admin=u.is_admin,
                vault_revision=getattr(u, "vault_revision", 0),
            )
            if created_at_dt:
                user.created_at = created_at_dt
            if updated_at_dt:
                user.updated_at = updated_at_dt
            db.add(user)

        db.flush()

        for u in payload.users:
            for r in u.vault_records or []:
                rec = models.VaultRecord(
                    user_id=u.id,
                    id=r.id,
                    ciphertext_b64=r.ciphertext_b64,
                    nonce_b64=r.nonce_b64,
                    enc_v=r.enc_v,
                    version=r.version,
                    revision=r.revision,
                    deleted=r.deleted,
                )
                dt = _parse_iso_dt(r.updated_at)
                if dt:
                    rec.updated_at = dt
                db.add(rec)

        db.flush()

        for u in payload.users:
            for rv in u.vault_record_versions or []:
                rec_ver = models.VaultRecordVersion(
                    user_id=u.id,
                    record_id=rv.record_id,
                    version=rv.version,
                    ciphertext_b64=rv.ciphertext_b64,
                    nonce_b64=rv.nonce_b64,
                    enc_v=rv.enc_v,
                )
                dt = _parse_iso_dt(rv.created_at)
                if dt:
                    rec_ver.created_at = dt
                db.add(rec_ver)

            for att in u.attachments or []:
                # Validar que file_path no contenga traversal fuera de ATTACHMENTS_ROOT
                _safe_attachment_file_path(att.file_path)
                att_row = models.Attachment(
                    id=att.id,
                    user_id=u.id,
                    file_path=att.file_path,
                    size_bytes=att.size_bytes,
                    nonce_b64=att.nonce_b64,
                )
                dt = _parse_iso_dt(att.created_at)
                if dt:
                    att_row.created_at = dt
                db.add(att_row)

            if u.keypair:
                kp_row = models.UserKeypair(
                    user_id=u.id,
                    public_key_b64=u.keypair.public_key_b64,
                    encrypted_private_key_b64=u.keypair.encrypted_private_key_b64,
                    encrypted_private_key_nonce_b64=u.keypair.encrypted_private_key_nonce_b64,
                )
                dt = _parse_iso_dt(u.keypair.created_at)
                if dt:
                    kp_row.created_at = dt
                db.add(kp_row)

            for td in u.trusted_devices or []:
                td_row = models.TrustedDevice(
                    user_id=u.id,
                    device_id=td.device_id,
                    device_name=td.device_name,
                    browser=td.browser,
                    os=td.os,
                    ip_address=td.ip_address,
                )
                c_dt = _parse_iso_dt(td.created_at)
                if c_dt:
                    td_row.created_at = c_dt
                l_dt = _parse_iso_dt(td.last_used_at)
                if l_dt:
                    td_row.last_used_at = l_dt
                db.add(td_row)

        for vb in payload.vault_blobs:
            db.add(
                models.VaultBlob(
                    user_id=vb.user_id,
                    vault_ciphertext_b64=vb.vault_ciphertext_b64,
                    vault_nonce_b64=vb.vault_nonce_b64,
                    vault_version=vb.vault_version,
                )
            )

        for eg in payload.emergency_access_grants or []:
            eg_row = models.EmergencyAccessGrant(
                grantor_id=eg.grantor_id,
                grantee_id=eg.grantee_id,
                sealed_vault_key_b64=eg.sealed_vault_key_b64,
                wait_days=eg.wait_days,
                status=eg.status,
                requested_at=_parse_iso_dt(eg.requested_at),
                decided_at=_parse_iso_dt(eg.decided_at),
            )
            dt = _parse_iso_dt(eg.created_at)
            if dt:
                eg_row.created_at = dt
            db.add(eg_row)

        if active_sid_hash:
            admin_user = _user_by_username(db, active_username)
            if admin_user:
                db.add(models.Session(session_id=active_sid_hash, user_id=admin_user.id))

        _record_event(db, "admin_backup_import", username=active_username, ip=client_ip(req))
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        logger.exception("Admin backup import failed: %s", exc)
        raise HTTPException(status_code=500, detail="Restauración cancelada y revertida por error interno")

    return {"ok": True}


@app.post("/api/admin/users/create")
def admin_create_user(payload: schemas.RegisterFinishIn, req: Request, db: Session = Depends(get_db)):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    username = validate_username(payload.username)
    if _user_by_username(db, username):
        raise HTTPException(status_code=409, detail="El usuario ya existe")

    _validate_kdf(payload.kdf_params)
    validate_b64_salt(payload.auth_salt_b64)
    validate_verifier_b64(payload.auth_verifier_b64)
    validate_b64_bytes(payload.wrapped_vault_key_b64, "wrapped_vault_key_b64", min_bytes=16, max_bytes=2048)
    validate_b64_nonce(payload.wrapped_vault_key_nonce_b64)

    user = models.User(
        username=username,
        auth_salt_b64=payload.auth_salt_b64,
        auth_verifier_b64=hash_auth_verifier(payload.auth_verifier_b64),
        kdf_params_json=json.dumps(payload.kdf_params),
        wrapped_vault_key_b64=payload.wrapped_vault_key_b64,
        wrapped_vault_key_nonce_b64=payload.wrapped_vault_key_nonce_b64,
        is_admin=False,
    )
    try:
        db.add(user)
        db.flush()

        db.add(
            models.VaultBlob(
                user_id=user.id,
                vault_ciphertext_b64="",
                vault_nonce_b64="",
                vault_version=0,
            )
        )
        if payload.sealed_emergency_vault_key_b64:
            validate_b64_bytes(payload.sealed_emergency_vault_key_b64, "sealed_emergency_vault_key_b64", min_bytes=32, max_bytes=512)
            db.add(
                models.EmergencyAccessGrant(
                    grantor_id=user.id,
                    grantee_id=current_user.id,
                    sealed_vault_key_b64=payload.sealed_emergency_vault_key_b64,
                    wait_days=0,
                    status="granted",
                    decided_at=utcnow(),
                )
            )

        _record_event(
            db,
            "admin_create_user",
            username=current_user.username,
            ip=client_ip(req),
            detail=f"target={username}",
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="El usuario ya existe")
    return {"ok": True}


@app.delete("/api/users/me")
def delete_self_account(response: Response, req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    if _is_designated_admin(user.username):
        raise HTTPException(status_code=400, detail="El administrador principal no puede eliminar su propia cuenta")

    attachment_paths = []
    for att in db.query(models.Attachment).filter(models.Attachment.user_id == user.id).all():
        try:
            attachment_paths.append(_safe_attachment_file_path(att.file_path))
        except Exception as exc:
            logger.warning("Skipping unsafe attachment path on self-delete: %s", exc)

    user_id = user.id
    deleted_name = user.username
    db.query(models.TrustedDevice).filter(models.TrustedDevice.user_id == user_id).delete(synchronize_session=False)
    db.query(models.Session).filter(models.Session.user_id == user_id).delete(synchronize_session=False)
    db.query(models.VaultRecordVersion).filter(models.VaultRecordVersion.user_id == user_id).delete(synchronize_session=False)
    db.query(models.VaultRecord).filter(models.VaultRecord.user_id == user_id).delete(synchronize_session=False)
    db.query(models.VaultSnapshot).filter(models.VaultSnapshot.user_id == user_id).delete(synchronize_session=False)
    db.query(models.UserKeypair).filter(models.UserKeypair.user_id == user_id).delete(synchronize_session=False)
    db.query(models.EmergencyAccessGrant).filter(
        (models.EmergencyAccessGrant.grantor_id == user_id) | (models.EmergencyAccessGrant.grantee_id == user_id)
    ).delete(synchronize_session=False)
    db.query(models.Attachment).filter(models.Attachment.user_id == user_id).delete(synchronize_session=False)
    db.query(models.VaultBlob).filter(models.VaultBlob.user_id == user_id).delete(synchronize_session=False)

    db.delete(user)
    _record_event(db, "account_deleted", username=deleted_name, ip=client_ip(req))
    db.commit()

    for p in attachment_paths:
        try:
            if p.exists():
                p.unlink()
        except Exception as exc:
            logger.warning("Failed to delete attachment on self-delete: %s", exc)
    user_att_dir = (ATTACHMENTS_ROOT / str(user_id)).resolve()
    if user_att_dir.exists() and user_att_dir.is_relative_to(ATTACHMENTS_ROOT):
        try:
            user_att_dir.rmdir()
        except Exception:
            pass

    _clear_auth_cookies(response)
    return {"ok": True}


# ── Trusted Devices Endpoints ─────────────────────────────────────────────────

def parse_user_agent(ua_string: str | None) -> tuple[str, str]:
    if not ua_string:
        return "Dispositivo genérico", "Navegador genérico"
    ua = ua_string.lower()

    if "windows phone" in ua:
        os_name = "Windows Phone"
    elif "win" in ua:
        os_name = "Windows"
    elif "android" in ua:
        os_name = "Android"
    elif "iphone" in ua or "ipad" in ua or "ipod" in ua:
        os_name = "iOS"
    elif "mac" in ua:
        os_name = "macOS"
    elif "linux" in ua:
        os_name = "Linux"
    else:
        os_name = "SO Genérico"

    if "edg/" in ua or "edge/" in ua:
        browser = "Edge"
    elif "opr/" in ua or "opera/" in ua:
        browser = "Opera"
    elif "chrome" in ua or "crios" in ua:
        browser = "Chrome"
    elif "firefox" in ua or "fxios" in ua:
        browser = "Firefox"
    elif "safari" in ua and "chrome" not in ua and "chromium" not in ua:
        browser = "Safari"
    else:
        browser = "Navegador Genérico"

    return os_name, browser


@app.get("/api/auth/trusted-devices")
def list_trusted_devices(req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    devices = db.query(models.TrustedDevice).filter(models.TrustedDevice.user_id == user.id).all()
    return [
        {
            "id": d.id,
            "device_id": d.device_id,
            "device_name": d.device_name,
            "browser": d.browser,
            "os": d.os,
            "ip_address": d.ip_address,
            "created_at": d.created_at.isoformat() if hasattr(d.created_at, "isoformat") else str(d.created_at),
            "last_used_at": d.last_used_at.isoformat() if hasattr(d.last_used_at, "isoformat") else str(d.last_used_at),
        }
        for d in devices
    ]


@app.post("/api/auth/trusted-devices")
def register_trusted_device(payload: schemas.RegisterTrustedDeviceIn, req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    os_name, browser_name = parse_user_agent(req.headers.get("user-agent"))

    existing = (
        db.query(models.TrustedDevice)
        .filter(models.TrustedDevice.user_id == user.id, models.TrustedDevice.device_id == payload.device_id)
        .first()
    )
    if existing:
        existing.device_name = payload.device_name
        existing.browser = browser_name
        existing.os = os_name
        existing.ip_address = client_ip(req)
        existing.last_used_at = utcnow()
    else:
        db.add(
            models.TrustedDevice(
                user_id=user.id,
                device_id=payload.device_id,
                device_name=payload.device_name,
                browser=browser_name,
                os=os_name,
                ip_address=client_ip(req),
            )
        )
    db.commit()
    return {"ok": True}


@app.post("/api/auth/trusted-devices/verify")
def verify_trusted_device(payload: schemas.VerifyTrustedDeviceIn, req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    device = (
        db.query(models.TrustedDevice)
        .filter(models.TrustedDevice.user_id == user.id, models.TrustedDevice.device_id == payload.device_id)
        .first()
    )
    if not device:
        return {"valid": False}
    device.last_used_at = utcnow()
    db.commit()
    return {"valid": True}


@app.delete("/api/auth/trusted-devices/{device_id}")
def revoke_trusted_device(device_id: str, req: Request, db: Session = Depends(get_db)):
    user = _get_session_user(db, req)
    db.query(models.TrustedDevice).filter(
        models.TrustedDevice.user_id == user.id,
        models.TrustedDevice.device_id == device_id,
    ).delete(synchronize_session=False)
    db.commit()
    return {"ok": True}


# ── Reportes de Errores y Asistencia ──────────────────────────────────────────

@app.post("/api/reports/bugs")
def submit_bug_report(payload: schemas.ErrorReportIn, req: Request, db: Session = Depends(get_db)):
    require_rate_limit(support_limiter.hit(client_ip(req)))
    authenticated_user = _get_session_user(db, req)
    username = authenticated_user.username

    attachments_data = None
    if payload.attachments:
        validated_atts = []
        for a in payload.attachments:
            mt = a.mime_type.lower().strip()
            if mt not in _ALLOWED_REPORT_MIME_TYPES:
                raise HTTPException(
                    status_code=400,
                    detail="Tipo de imagen no permitido en reportes (solo PNG, JPEG o WebP)",
                )
            b64_part = a.data_b64.split(",", 1)[1] if "," in a.data_b64 else a.data_b64
            try:
                raw_img = base64.b64decode(b64_part, validate=True)
            except Exception:
                raise HTTPException(status_code=400, detail="Imagen adjunta corrupta (base64 inválido)")
            if not verify_image_magic_bytes(raw_img, mt):
                raise HTTPException(
                    status_code=400,
                    detail="El contenido del archivo no coincide con una imagen PNG, JPEG o WebP válida",
                )
            validated_atts.append(a.model_dump())
        attachments_data = json.dumps(validated_atts)

    db.add(
        models.ErrorReport(
            username=username,
            title=payload.title,
            description=payload.description,
            attachments_json=attachments_data,
        )
    )
    db.commit()
    return {"ok": True}


@app.get("/api/admin/reports/bugs")
def get_admin_bug_reports(
    req: Request,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")
    reports = (
        db.query(models.ErrorReport)
        .order_by(models.ErrorReport.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [
        {
            "id": r.id,
            "username": r.username,
            "title": r.title,
            "description": r.description,
            "attachments": json.loads(r.attachments_json) if r.attachments_json else [],
            "created_at": r.created_at.isoformat() if hasattr(r.created_at, "isoformat") else str(r.created_at),
        }
        for r in reports
    ]


@app.delete("/api/admin/reports/bugs/{report_id}")
def delete_admin_bug_report(report_id: int, req: Request, db: Session = Depends(get_db)):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")
    db.query(models.ErrorReport).filter(models.ErrorReport.id == report_id).delete(synchronize_session=False)
    db.commit()
    return {"ok": True}


@app.post("/api/support/request")
def create_support_request(payload: schemas.SupportRequestIn, req: Request, db: Session = Depends(get_db)):
    require_rate_limit(support_limiter.hit(client_ip(req)))
    req_obj = models.SupportRequest(
        username=payload.username,
        request_type=payload.request_type,
        message=payload.message,
        contact_info=payload.contact_info,
        status="pending",
    )
    db.add(req_obj)
    db.commit()
    db.refresh(req_obj)
    return {"ok": True, "id": req_obj.id, "message": "Solicitud enviada correctamente al administrador."}


@app.get("/api/admin/support-requests")
def get_admin_support_requests(
    req: Request,
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    requests = (
        db.query(models.SupportRequest)
        .order_by(models.SupportRequest.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return [
        {
            "id": r.id,
            "username": r.username,
            "request_type": r.request_type,
            "message": r.message,
            "contact_info": r.contact_info,
            "status": r.status,
            "created_at": r.created_at.isoformat() if hasattr(r.created_at, "isoformat") else str(r.created_at),
        }
        for r in requests
    ]


@app.delete("/api/admin/support-requests/{request_id}")
def delete_admin_support_request(request_id: int, req: Request, db: Session = Depends(get_db)):
    current_user = _get_session_user(db, req)
    if not current_user.is_admin and not _is_designated_admin(current_user.username):
        raise HTTPException(status_code=403, detail="Forbidden")

    db.query(models.SupportRequest).filter(models.SupportRequest.id == request_id).delete(synchronize_session=False)
    db.commit()
    return {"ok": True}
