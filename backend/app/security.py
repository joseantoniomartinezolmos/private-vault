from __future__ import annotations

import base64
import hashlib
import hmac
import io
import ipaddress
import json
import os
import re
import secrets
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from functools import lru_cache

import pyotp
import qrcode
from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from fastapi import HTTPException, Request

from .config import settings

CSRF_COOKIE = "pv_csrf"
CSRF_HEADER = "X-PV-CSRF"

_USERNAME_RE = re.compile(r"^[a-zA-Z0-9._-]{3,64}$")

_CSRF_EXEMPT_PATHS = frozenset(
    {
        "/api/auth/register/start",
        "/api/auth/register/finish",
        "/api/auth/login",
        "/api/auth/login/totp",
        "/api/auth/csrf",
        "/api/auth/recovery/verify",
        "/api/auth/recovery/finalize",
        "/api/auth/forgot-password",
        "/api/support/request",
    }
)


@lru_cache(maxsize=8)
def _parse_trusted_proxy_nets(spec: str) -> tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...]:
    nets: list[ipaddress.IPv4Network | ipaddress.IPv6Network] = []
    for raw in spec.split(","):
        item = raw.strip()
        if not item:
            continue
        try:
            nets.append(ipaddress.ip_network(item, strict=False))
        except ValueError:
            continue
    return tuple(nets)


def b64rand(nbytes: int) -> str:
    return base64.b64encode(os.urandom(nbytes)).decode("ascii")


def constant_time_equals(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("utf-8"), b.encode("utf-8"))


def new_session_id() -> str:
    return secrets.token_urlsafe(48)


def hash_session_token(sid: str) -> str:
    """Devuelve el digest SHA-256 hex para almacenar y buscar sesiones de forma segura en BD."""
    return hashlib.sha256(sid.encode("utf-8")).hexdigest()


_VERIFIER_HASH_PREFIX = "pbkdf2_sha256$"
_VERIFIER_PBKDF2_ITERS = 100_000


def hash_auth_verifier(raw_verifier_b64: str) -> str:
    """Hashea server-side el auth_verifier_b64 con PBKDF2-HMAC-SHA256 + salt aleatorio de 16 bytes."""
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", raw_verifier_b64.encode("utf-8"), salt, _VERIFIER_PBKDF2_ITERS)
    salt_b64 = base64.b64encode(salt).decode("ascii")
    dk_b64 = base64.b64encode(dk).decode("ascii")
    return f"{_VERIFIER_HASH_PREFIX}{salt_b64}${dk_b64}"


def verify_auth_verifier(provided_b64: str, stored: str) -> tuple[bool, bool]:
    """Verifica auth_verifier_b64 soportando formato hasheado PBKDF2 y legacy raw base64.
    Devuelve (is_valid, needs_upgrade).
    """
    if stored.startswith(_VERIFIER_HASH_PREFIX):
        parts = stored.split("$")
        if len(parts) != 3:
            return False, False
        try:
            salt = base64.b64decode(parts[1], validate=True)
            expected_dk = base64.b64decode(parts[2], validate=True)
        except Exception:
            return False, False
        dk = hashlib.pbkdf2_hmac("sha256", provided_b64.encode("utf-8"), salt, _VERIFIER_PBKDF2_ITERS)
        return hmac.compare_digest(dk, expected_dk), False
    # Legacy raw verifier: constant-time compare and mark for transparent upgrade
    ok = constant_time_equals(provided_b64, stored)
    return ok, ok


def hash_invite_code(code: str) -> str:
    normalized = code.strip().upper().replace(" ", "").replace("-", "")
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def verify_image_magic_bytes(raw: bytes, mime_type: str) -> bool:
    """Verifica que los bytes decodificados coincidan realmente con PNG, JPEG o WebP."""
    mt = mime_type.lower().strip()
    if mt == "image/png":
        return len(raw) >= 8 and raw[:8] == b"\x89PNG\r\n\x1a\n"
    if mt == "image/jpeg":
        return len(raw) >= 3 and raw[:3] == b"\xff\xd8\xff"
    if mt == "image/webp":
        return len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"
    return False


def new_csrf_token() -> str:
    return secrets.token_urlsafe(32)


def validate_csrf(cookie: str | None, header: str | None) -> bool:
    if not cookie or not header:
        return False
    return constant_time_equals(cookie, header)


def csrf_exempt_path(path: str) -> bool:
    normalized = path.rstrip("/")
    return normalized in _CSRF_EXEMPT_PATHS


def validate_username(username: str) -> str:
    u = username.strip()
    if not _USERNAME_RE.fullmatch(u):
        raise HTTPException(status_code=422, detail="Invalid username format")
    return u


def validate_b64_salt(auth_salt_b64: str) -> None:
    try:
        raw = base64.b64decode(auth_salt_b64, validate=True)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid auth_salt_b64")
    if len(raw) != 16:
        raise HTTPException(status_code=400, detail="Invalid salt length")


def validate_verifier_b64(auth_verifier_b64: str) -> None:
    try:
        raw = base64.b64decode(auth_verifier_b64, validate=True)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid auth_verifier_b64")
    if len(raw) != 32:
        raise HTTPException(status_code=400, detail="Invalid verifier length")


def validate_b64_bytes(value_b64: str, field_name: str, *, min_bytes: int = 1, max_bytes: int = 4096) -> bytes:
    if not value_b64:
        raise HTTPException(status_code=400, detail=f"Invalid {field_name}: empty")
    try:
        raw = base64.b64decode(value_b64, validate=True)
    except Exception:
        raise HTTPException(status_code=400, detail=f"Invalid {field_name} (must be base64)")
    if len(raw) < min_bytes or len(raw) > max_bytes:
        raise HTTPException(status_code=400, detail=f"Invalid {field_name} length")
    return raw


def validate_uuid4(val: str) -> str:
    try:
        parsed = uuid.UUID(val, version=4)
        if str(parsed).lower() != val.lower():
            raise ValueError()
        return str(parsed).lower()
    except Exception:
        raise HTTPException(status_code=422, detail="Invalid UUID v4 format")


def validate_b64_nonce(nonce_b64: str) -> None:
    try:
        raw = base64.b64decode(nonce_b64, validate=True)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid nonce_b64 (must be base64)")
    if len(raw) != 12:
        raise HTTPException(status_code=400, detail="Invalid nonce length (must be 12 bytes)")


def validate_b64_ciphertext(ciphertext_b64: str, max_bytes: int) -> None:
    if not ciphertext_b64:
        raise HTTPException(status_code=400, detail="ciphertext_b64 cannot be empty")
    if len(ciphertext_b64) > max_bytes * 4 // 3 + 128:
        raise HTTPException(status_code=413, detail="Ciphertext exceeds maximum allowed size")
    try:
        raw = base64.b64decode(ciphertext_b64, validate=True)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid ciphertext_b64 (must be base64)")
    if len(raw) > max_bytes:
        raise HTTPException(status_code=413, detail="Ciphertext exceeds maximum allowed size")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def session_expired(
    last_seen_at: datetime | None,
    idle_days: int,
    *,
    created_at: datetime | None = None,
    max_lifetime_days: int | None = None,
) -> bool:
    if not last_seen_at:
        return True
    now = utcnow()
    seen = last_seen_at if last_seen_at.tzinfo else last_seen_at.replace(tzinfo=timezone.utc)
    if now - seen > timedelta(days=idle_days):
        return True
    if created_at and max_lifetime_days and max_lifetime_days > 0:
        created = created_at if created_at.tzinfo else created_at.replace(tzinfo=timezone.utc)
        if now - created > timedelta(days=max_lifetime_days):
            return True
    return False


class SlidingWindowRateLimiter:
    def __init__(
        self,
        max_per_minute: int = 60,
        window_seconds: float = 60.0,
        max_hits: int | None = None,
        max_keys: int = 10000,
    ):
        self.max = max_hits if max_hits is not None else max_per_minute
        self.window = window_seconds
        self.max_keys = max_keys
        self._events: dict[str, deque[float]] = defaultdict(deque)

    def _prune_stale(self, now: float) -> None:
        window_start = now - self.window
        stale_keys = [
            k for k, q in self._events.items() if not q or q[-1] < window_start
        ]
        for k in stale_keys:
            self._events.pop(k, None)
        if len(self._events) > self.max_keys:
            # Drop oldest active keys if still exceeding cap
            overflow = len(self._events) - self.max_keys
            for k in list(self._events.keys())[:overflow]:
                self._events.pop(k, None)

    def hit(self, key: str) -> bool:
        now = time.time()
        if len(self._events) > self.max_keys:
            self._prune_stale(now)
        window_start = now - self.window
        q = self._events[key]
        while q and q[0] < window_start:
            q.popleft()
        if len(q) >= self.max:
            return False
        q.append(now)
        return True


def _is_trusted_proxy(peer_ip: str) -> bool:
    try:
        ip = ipaddress.ip_address(peer_ip)
    except ValueError:
        return False
    nets = _parse_trusted_proxy_nets(settings.trusted_proxies)
    return any(ip in net for net in nets)


def client_ip(req: Request) -> str:
    """Extrae la IP real del cliente respetando proxies de confianza sin confiar en la izquierda de XFF."""
    peer_ip = req.client.host if req.client and req.client.host else "unknown"
    proxy_is_trusted = _is_trusted_proxy(peer_ip)

    if proxy_is_trusted:
        if settings.trust_cloudflare_header:
            cf_ip = req.headers.get("cf-connecting-ip")
            if cf_ip and cf_ip.strip():
                candidate = cf_ip.strip()
                try:
                    ipaddress.ip_address(candidate)
                    return candidate
                except ValueError:
                    pass
        xff = req.headers.get("x-forwarded-for")
        if xff and xff.strip():
            # Walk right-to-left and pick the first non-trusted-proxy hop
            hops = [h.strip() for h in xff.split(",") if h.strip()]
            for hop in reversed(hops):
                try:
                    ipaddress.ip_address(hop)
                except ValueError:
                    continue
                if not _is_trusted_proxy(hop):
                    return hop
            if hops:
                return hops[-1]
    return peer_ip


def require_rate_limit(allowed: bool) -> None:
    if not allowed:
        raise HTTPException(status_code=429, detail="Too many requests")


@lru_cache(maxsize=4)
def _derive_fernet_key(secret_str: str) -> bytes:
    """Deriva y cachea la clave Fernet a partir de PV_SESSION_SECRET."""
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=b"pv-totp-server-v1",
        iterations=100000,
    )
    return base64.urlsafe_b64encode(kdf.derive(secret_str.encode("utf-8")))


def _get_server_fernet() -> Fernet | MultiFernet:
    keys: list[Fernet] = []
    if settings.totp_encryption_key.strip():
        keys.append(Fernet(_derive_fernet_key(settings.totp_encryption_key.strip())))
    keys.append(Fernet(_derive_fernet_key(settings.session_secret)))
    return MultiFernet(keys) if len(keys) > 1 else keys[0]


def encrypt_totp_secret(totp_secret: str) -> str:
    return _get_server_fernet().encrypt(totp_secret.encode("utf-8")).decode("ascii")


def decrypt_totp_secret(encrypted: str | None) -> str:
    if not encrypted:
        raise HTTPException(status_code=400, detail="Secreto 2FA no configurado")
    try:
        return _get_server_fernet().decrypt(encrypted.encode("ascii")).decode("utf-8")
    except InvalidToken:
        raise HTTPException(
            status_code=500,
            detail="No se pudo descifrar el secreto 2FA (revisa PV_SESSION_SECRET / PV_TOTP_ENCRYPTION_KEY o solicita reinicio 2FA al administrador).",
        )


def generate_totp_secret() -> str:
    return pyotp.random_base32()


def generate_totp_qr_data_url(username: str, secret: str) -> str:
    totp = pyotp.TOTP(secret)
    uri = totp.provisioning_uri(name=username, issuer_name="Private Vault")
    qr = qrcode.QRCode(box_size=8, border=2)
    qr.add_data(uri)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def verify_totp_code_with_timestep(secret: str, code: str) -> tuple[bool, int | None]:
    """Verifica el código TOTP en ventana [-1, 0, +1] y devuelve (valido, timestep_usado)."""
    clean_code = code.strip().replace(" ", "")
    if not clean_code.isdigit() or len(clean_code) != 6:
        return False, None
    totp = pyotp.TOTP(secret)
    now = int(time.time())
    current_step = now // totp.interval
    matched_step: int | None = None
    for offset in (-1, 0, 1):
        step = current_step + offset
        expected = totp.at(step * totp.interval)
        if hmac.compare_digest(clean_code, expected):
            matched_step = step
    return (matched_step is not None), matched_step


def verify_totp_code(secret: str, code: str) -> bool:
    ok, _ = verify_totp_code_with_timestep(secret, code)
    return ok


def generate_backup_codes() -> tuple[list[str], list[str]]:
    codes_plain = []
    codes_hashed = []
    for _ in range(8):
        code = base64.b32encode(os.urandom(10)).decode().lower().rstrip("=")
        formatted = f"{code[:5]}-{code[5:10]}"
        codes_plain.append(formatted)
        h = hashlib.sha256(formatted.replace("-", "").encode("utf-8")).hexdigest()
        codes_hashed.append(h)
    return codes_plain, codes_hashed


def verify_backup_code(stored_hashes_json: str, code: str) -> tuple[bool, str]:
    normalized = code.lower().replace(" ", "").replace("-", "")
    code_hash = hashlib.sha256(normalized.encode("utf-8")).hexdigest()
    hashes_list: list[str] = json.loads(stored_hashes_json)
    matched_idx = -1
    for idx, stored in enumerate(hashes_list):
        if hmac.compare_digest(code_hash, stored):
            matched_idx = idx
    if matched_idx >= 0:
        hashes_list.pop(matched_idx)
        return True, json.dumps(hashes_list)
    return False, stored_hashes_json
