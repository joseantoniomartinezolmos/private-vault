from __future__ import annotations

import base64
import json
import os
import tempfile
import uuid

import pyotp
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import models
from app.config import settings
from app.db import get_db, init_db
from app.main import app, login_limiter, recovery_limiter, register_limiter
from app.security import hash_session_token


def make_b64(n: int = 32) -> str:
    return base64.b64encode(os.urandom(n)).decode()


@pytest.fixture(scope="module", autouse=True)
def isolated_security_test_env():
    tmp = tempfile.NamedTemporaryFile(suffix=".sqlite", delete=False)
    db_path = tmp.name
    tmp.close()

    eng = create_engine(f"sqlite+pysqlite:///{db_path}", connect_args={"check_same_thread": False})
    SessionMaker = sessionmaker(bind=eng, autocommit=False, autoflush=False)
    init_db(engine_override=eng, db_path_override=db_path)

    prev_override = app.dependency_overrides.get(get_db)
    prev_login_max = login_limiter.max
    prev_reg_max = register_limiter.max
    prev_rec_max = recovery_limiter.max
    prev_reg_mode = settings.registration_mode

    def _override_db():
        db = SessionMaker()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_db
    login_limiter.max = 50000
    register_limiter.max = 50000
    recovery_limiter.max = 50000
    settings.registration_mode = "open"

    # Attach to module globals for helpers
    globals()["_SecSession"] = SessionMaker
    globals()["_sec_client"] = TestClient(app)

    yield

    if prev_override is not None:
        app.dependency_overrides[get_db] = prev_override
    else:
        app.dependency_overrides.pop(get_db, None)
    login_limiter.max = prev_login_max
    register_limiter.max = prev_reg_max
    recovery_limiter.max = prev_rec_max
    settings.registration_mode = prev_reg_mode
    eng.dispose()
    try:
        os.remove(db_path)
    except Exception:
        pass


def _create_user_and_login(username: str, is_admin: bool = False) -> dict[str, str]:
    db = globals()["_SecSession"]()
    u = db.query(models.User).filter(models.User.username == username).first()
    if not u:
        u = models.User(
            username=username,
            auth_salt_b64=make_b64(16),
            auth_verifier_b64=make_b64(32),
            kdf_params_json=json.dumps({"algorithm": "argon2id", "opslimit": 2, "memlimit_kib": 65536, "output_len": 32}),
            wrapped_vault_key_b64=make_b64(32),
            wrapped_vault_key_nonce_b64=make_b64(12),
            is_admin=is_admin,
            vault_revision=0,
        )
        db.add(u)
        db.commit()
        db.refresh(u)

    sid = "sec_test_sess_" + username + "_" + uuid.uuid4().hex
    db.add(models.Session(session_id=hash_session_token(sid), user_id=u.id))
    db.commit()
    db.close()

    c = globals()["_sec_client"]
    csrf_token = c.get("/api/auth/csrf").json()["csrf_token"]
    return {
        "Authorization": f"Bearer {sid}",
        "X-PV-CSRF": csrf_token,
        "Cookie": f"pv_csrf={csrf_token}",
    }


def test_case_insensitive_username_uniqueness_blocks_admin_escalation():
    c = globals()["_sec_client"]
    db = globals()["_SecSession"]()
    existing_admin = db.query(models.User).filter(models.User.username == "Admin").first()
    if not existing_admin:
        db.add(
            models.User(
                username="Admin",
                auth_salt_b64=make_b64(16),
                auth_verifier_b64=make_b64(32),
                kdf_params_json=json.dumps({"algorithm": "argon2id", "opslimit": 2, "memlimit_kib": 65536, "output_len": 32}),
                wrapped_vault_key_b64=make_b64(32),
                wrapped_vault_key_nonce_b64=make_b64(12),
                is_admin=True,
                vault_revision=0,
            )
        )
        db.commit()
    db.close()

    # Attempt to register "admin" (lowercase variant) -> must fail 409
    r1 = c.post("/api/auth/register/start", json={"username": "admin"})
    assert r1.status_code == 409

    r2 = c.post(
        "/api/auth/register/finish",
        json={
            "username": "aDmIn",
            "auth_salt_b64": make_b64(16),
            "auth_verifier_b64": make_b64(32),
            "wrapped_vault_key_b64": make_b64(32),
            "wrapped_vault_key_nonce_b64": make_b64(12),
            "kdf_params": {"algorithm": "argon2id", "opslimit": 2, "memlimit_kib": 65536, "output_len": 32},
        },
    )
    assert r2.status_code == 409


def test_change_password_requires_current_verifier():
    c = globals()["_sec_client"]
    uname = f"pwchange_{uuid.uuid4().hex[:6]}"
    current_verifier = make_b64(32)
    res_start = c.post("/api/auth/register/start", json={"username": uname})
    assert res_start.status_code == 200
    salt = res_start.json()["auth_salt_b64"]

    res_fin = c.post(
        "/api/auth/register/finish",
        json={
            "username": uname,
            "auth_salt_b64": salt,
            "auth_verifier_b64": current_verifier,
            "wrapped_vault_key_b64": make_b64(48),
            "wrapped_vault_key_nonce_b64": make_b64(12),
            "kdf_params": {"algorithm": "argon2id", "opslimit": 2, "memlimit_kib": 65536, "output_len": 32},
        },
    )
    assert res_fin.status_code == 200
    sid = res_fin.json()["session_id"]

    # Session stored in DB must be SHA-256 hashed, NOT plaintext sid
    db = globals()["_SecSession"]()
    sess = db.query(models.Session).filter(models.Session.session_id == hash_session_token(sid)).first()
    plain_sess = db.query(models.Session).filter(models.Session.session_id == sid).first()
    db.close()
    assert sess is not None
    assert plain_sess is None

    headers = {"Authorization": f"Bearer {sid}"}

    # 1. Wrong current verifier -> 401
    bad = c.put(
        "/api/auth/password",
        json={
            "current_auth_verifier_b64": make_b64(32),
            "auth_salt_b64": make_b64(16),
            "auth_verifier_b64": make_b64(32),
            "wrapped_vault_key_b64": make_b64(48),
            "wrapped_vault_key_nonce_b64": make_b64(12),
            "kdf_params": {"algorithm": "argon2id", "opslimit": 2, "memlimit_kib": 65536, "output_len": 32},
        },
        headers=headers,
    )
    assert bad.status_code == 401

    # 2. Correct current verifier -> 200
    good = c.put(
        "/api/auth/password",
        json={
            "current_auth_verifier_b64": current_verifier,
            "auth_salt_b64": make_b64(16),
            "auth_verifier_b64": make_b64(32),
            "wrapped_vault_key_b64": make_b64(48),
            "wrapped_vault_key_nonce_b64": make_b64(12),
            "kdf_params": {"algorithm": "argon2id", "opslimit": 2, "memlimit_kib": 65536, "output_len": 32},
        },
        headers=headers,
    )
    assert good.status_code == 200


def test_totp_setup_post_only_anti_replay_and_preauth_lockout():
    c = globals()["_sec_client"]
    uname = f"totpuser_{uuid.uuid4().hex[:6]}"
    verifier = make_b64(32)
    c.post(
        "/api/auth/register/finish",
        json={
            "username": uname,
            "auth_salt_b64": make_b64(16),
            "auth_verifier_b64": verifier,
            "wrapped_vault_key_b64": make_b64(48),
            "wrapped_vault_key_nonce_b64": make_b64(12),
            "kdf_params": {"algorithm": "argon2id", "opslimit": 2, "memlimit_kib": 65536, "output_len": 32},
        },
    )
    login_res = c.post("/api/auth/login", json={"username": uname, "auth_verifier_b64": verifier})
    sid = login_res.json()["session_id"]
    headers = {"Authorization": f"Bearer {sid}"}

    # GET on /api/auth/totp/setup must not succeed (405)
    assert c.get("/api/auth/totp/setup", headers=headers).status_code == 405

    # POST works
    setup_res = c.post("/api/auth/totp/setup", headers=headers)
    assert setup_res.status_code == 200
    secret = setup_res.json()["secret"]

    totp = pyotp.TOTP(secret)
    code = totp.now()
    verify_res = c.post("/api/auth/totp/verify", json={"code": code}, headers=headers)
    assert verify_res.status_code == 200
    assert len(verify_res.json()["backup_codes"]) == 8

    # Login again triggers pre_auth_token
    pre_res = c.post("/api/auth/login", json={"username": uname, "auth_verifier_b64": verifier})
    assert pre_res.status_code == 200
    assert pre_res.json()["totp_required"] is True
    pre_token = pre_res.json()["pre_auth_token"]

    # Replaying the exact same TOTP code from the same timestep used in verify MUST fail!
    replay_res = c.post("/api/auth/login/totp", json={"session_token": pre_token, "totp_code": code})
    assert replay_res.status_code == 401

    # 4 more wrong attempts exhausts the 5-attempt cap and invalidates pre_token
    for _ in range(4):
        c.post("/api/auth/login/totp", json={"session_token": pre_token, "totp_code": "000000"})

    # 6th attempt -> token invalidated (401 or 429)
    exhausted = c.post("/api/auth/login/totp", json={"session_token": pre_token, "totp_code": code})
    assert exhausted.status_code in (401, 429)


def test_recovery_kit_single_use_and_kdf_update():
    c = globals()["_sec_client"]
    uname = f"recov_{uuid.uuid4().hex[:6]}"
    verifier = make_b64(32)
    reg_res = c.post(
        "/api/auth/register/finish",
        json={
            "username": uname,
            "auth_salt_b64": make_b64(16),
            "auth_verifier_b64": verifier,
            "wrapped_vault_key_b64": make_b64(48),
            "wrapped_vault_key_nonce_b64": make_b64(12),
            "kdf_params": {"algorithm": "argon2id", "opslimit": 1, "memlimit_kib": 16384, "output_len": 32},
        },
    )
    assert reg_res.status_code == 200, reg_res.text
    login_res = c.post("/api/auth/login", json={"username": uname, "auth_verifier_b64": verifier})
    assert login_res.status_code == 200, login_res.text
    headers = {"Authorization": f"Bearer {login_res.json()['session_id']}"}

    rec_verifier = make_b64(32)
    rk_res = c.put(
        "/api/auth/recovery-kit",
        json={
            "recovery_wrapped_vault_key_b64": make_b64(48),
            "recovery_wrapped_nonce_b64": make_b64(12),
            "recovery_verifier_b64": rec_verifier,
        },
        headers=headers,
    )
    assert rk_res.status_code == 200

    # Step 1 verify
    v_res = c.post("/api/auth/recovery/verify", json={"username": uname, "recovery_verifier_b64": rec_verifier})
    assert v_res.status_code == 200
    rec_token = v_res.json()["recovery_session_token"]

    # Step 2 finalize with upgraded KDF
    new_kdf = {"algorithm": "argon2id", "opslimit": 3, "memlimit_kib": 65536, "output_len": 32}
    f_res = c.post(
        "/api/auth/recovery/finalize",
        json={
            "recovery_session_token": rec_token,
            "new_auth_verifier_b64": make_b64(32),
            "new_wrapped_vault_key_b64": make_b64(48),
            "new_vault_key_iv_b64": make_b64(12),
            "new_vault_key_salt_b64": make_b64(16),
            "kdf_params": new_kdf,
        },
    )
    assert f_res.status_code == 200

    # Recovery kit must now be cleared (one-time use)
    reuse = c.post("/api/auth/recovery/verify", json={"username": uname, "recovery_verifier_b64": rec_verifier})
    assert reuse.status_code == 401

    # KDF params must be updated
    params_res = c.get(f"/api/auth/params/{uname}")
    assert params_res.status_code == 200
    assert params_res.json()["kdf_params"] == new_kdf


def test_trusted_device_shared_across_users_and_sync_cursor_validation():
    c = globals()["_sec_client"]
    h1 = _create_user_and_login(f"td_u1_{uuid.uuid4().hex[:5]}")
    h2 = _create_user_and_login(f"td_u2_{uuid.uuid4().hex[:5]}")
    shared_device_id = "shared-device-" + uuid.uuid4().hex

    r1 = c.post("/api/auth/trusted-devices", json={"device_id": shared_device_id, "device_name": "Shared PC"}, headers=h1)
    r2 = c.post("/api/auth/trusted-devices", json={"device_id": shared_device_id, "device_name": "Shared PC"}, headers=h2)
    assert r1.status_code == 200
    assert r2.status_code == 200

    # Invalid cursor must return 400 (never silently swallowed)
    bad_cur = c.get("/api/v2/sync?since=0&cursor=malformed_cursor", headers=h1)
    assert bad_cur.status_code == 400

    # Forgot password exempt from CSRF
    fp = c.post("/api/auth/forgot-password", json={"username": "nonexistent_user_xyz"})
    assert fp.status_code == 200

    # Health check clean
    hc = c.get("/api/health")
    assert hc.status_code == 200
    assert hc.json()["database"] == "ok"


def test_batch_body_size_limit_and_bug_report_mime_whitelist():
    c = globals()["_sec_client"]
    h = _create_user_and_login(f"batchlim_{uuid.uuid4().hex[:5]}")
    orig = settings.batch_max_body_bytes
    try:
        settings.batch_max_body_bytes = 256
        res = c.post(
            "/api/v2/records/batch",
            json={
                "operations": [
                    {
                        "op": "upsert",
                        "id": str(uuid.uuid4()),
                        "ciphertext_b64": make_b64(300),
                        "nonce_b64": make_b64(12),
                        "enc_v": 2,
                        "base_version": 0,
                    }
                ]
            },
            headers=h,
        )
        assert res.status_code == 413
    finally:
        settings.batch_max_body_bytes = orig

    # Unauthenticated bug report without CSRF is blocked (403) and with CSRF is rejected (401)
    unauth_bug = c.post(
        "/api/reports/bugs",
        json={"title": "Test report", "description": "Unauthenticated attempt"},
    )
    assert unauth_bug.status_code in (401, 403)

    csrf_token = c.get("/api/auth/csrf").json()["csrf_token"]
    unauth_bug_csrf = c.post(
        "/api/reports/bugs",
        json={"title": "Test report", "description": "Unauthenticated attempt"},
        headers={"X-PV-CSRF": csrf_token, "Cookie": f"pv_csrf={csrf_token}"},
    )
    assert unauth_bug_csrf.status_code == 401

    # Disallowed MIME type like image/svg+xml must be rejected (400) when authenticated
    bad_bug = c.post(
        "/api/reports/bugs",
        json={
            "title": "Test report",
            "description": "Testing attachment mime check",
            "attachments": [
                {
                    "filename": "xss.svg",
                    "mime_type": "image/svg+xml",
                    "data_b64": base64.b64encode(b"<svg/>").decode(),
                }
            ],
        },
        headers=h,
    )
    assert bad_bug.status_code == 400

    # Fake PNG (wrong magic bytes) must also be rejected (400)
    fake_png = c.post(
        "/api/reports/bugs",
        json={
            "title": "Fake PNG",
            "description": "Payload is not a valid PNG",
            "attachments": [
                {
                    "filename": "fake.png",
                    "mime_type": "image/png",
                    "data_b64": base64.b64encode(b"<html>not a png</html>").decode(),
                }
            ],
        },
        headers=h,
    )
    assert fake_png.status_code == 400


def test_private_registration_modes_invites_and_verifier_hashing():
    c = globals()["_sec_client"]
    admin_h = _create_user_and_login("Admin", is_admin=True)
    prev_mode = settings.registration_mode
    try:
        # 1. Closed mode blocks public self-registration
        settings.registration_mode = "closed"
        pol = c.get("/api/auth/registration-policy").json()
        assert pol["mode"] == "closed"
        assert pol["allow_self_register"] is False
        assert c.post("/api/auth/register/start", json={"username": "stranger_99"}).status_code == 403

        # 2. Invite mode blocks without invite, allows with valid single-use invite
        settings.registration_mode = "invite"
        assert c.post("/api/auth/register/start", json={"username": "family_member"}).status_code == 403

        inv_res = c.post("/api/admin/invites", json={"label": "Hermano", "expires_hours": 24}, headers=admin_h)
        assert inv_res.status_code == 200
        invite_code = inv_res.json()["code"]
        assert invite_code

        uname = f"fam_{uuid.uuid4().hex[:6]}"
        verifier = make_b64(32)
        rs = c.post("/api/auth/register/start", json={"username": uname, "invite_code": invite_code})
        assert rs.status_code == 200
        rf = c.post(
            "/api/auth/register/finish",
            json={
                "username": uname,
                "auth_salt_b64": rs.json()["auth_salt_b64"],
                "auth_verifier_b64": verifier,
                "wrapped_vault_key_b64": make_b64(48),
                "wrapped_vault_key_nonce_b64": make_b64(12),
                "kdf_params": {"algorithm": "argon2id", "opslimit": 2, "memlimit_kib": 65536, "output_len": 32},
                "invite_code": invite_code,
            },
        )
        assert rf.status_code == 200

        # Reusing the same single-use invite must fail
        assert c.post("/api/auth/register/start", json={"username": "second_try", "invite_code": invite_code}).status_code == 403

        # Verifier must be stored PBKDF2-hashed, NOT verbatim
        db = globals()["_SecSession"]()
        u = db.query(models.User).filter(models.User.username == uname).first()
        db.close()
        assert u is not None
        assert u.auth_verifier_b64.startswith("pbkdf2_sha256$")
        assert u.auth_verifier_b64 != verifier

        # Login with raw verifier succeeds against hashed DB row
        lg = c.post("/api/auth/login", json={"username": uname, "auth_verifier_b64": verifier})
        assert lg.status_code == 200

        # Legacy raw verifier transparently upgrades on login
        legacy_name = f"legacy_{uuid.uuid4().hex[:6]}"
        legacy_verifier = make_b64(32)
        db = globals()["_SecSession"]()
        db.add(
            models.User(
                username=legacy_name,
                auth_salt_b64=make_b64(16),
                auth_verifier_b64=legacy_verifier,
                kdf_params_json=json.dumps({"algorithm": "argon2id", "opslimit": 2, "memlimit_kib": 65536, "output_len": 32}),
                wrapped_vault_key_b64=make_b64(48),
                wrapped_vault_key_nonce_b64=make_b64(12),
                is_admin=False,
                vault_revision=0,
            )
        )
        db.commit()
        db.close()

        lg_leg = c.post("/api/auth/login", json={"username": legacy_name, "auth_verifier_b64": legacy_verifier})
        assert lg_leg.status_code == 200
        db = globals()["_SecSession"]()
        upgraded = db.query(models.User).filter(models.User.username == legacy_name).first()
        db.close()
        assert upgraded is not None and upgraded.auth_verifier_b64.startswith("pbkdf2_sha256$")
    finally:
        settings.registration_mode = prev_mode


def test_admin_reset_totp_and_server_backup_script():
    from pathlib import Path
    from scripts.backup_server import create_server_backup

    c = globals()["_sec_client"]
    admin_h = _create_user_and_login("Admin", is_admin=True)
    users_res = c.get("/api/admin/users", headers=admin_h)
    assert users_res.status_code == 200
    assert any("totp_enabled" in u and "records_count" in u for u in users_res.json())

    # Test reset-totp endpoint on a user
    target_id = users_res.json()[0]["id"]
    rst = c.post(f"/api/admin/users/{target_id}/reset-totp", headers=admin_h)
    assert rst.status_code == 200

    # Test WAL-safe backup_server script on a temp DB
    with tempfile.TemporaryDirectory() as td:
        td_path = Path(td)
        db_f = td_path / "pv.sqlite"
        att_d = td_path / "attachments"
        out_d = td_path / "backups"
        att_d.mkdir()
        (att_d / "sample.bin").write_bytes(b"encrypted-bytes")
        eng = create_engine(f"sqlite+pysqlite:///{db_f}")
        init_db(engine_override=eng, db_path_override=str(db_f))
        eng.dispose()

        archive = create_server_backup(db_f, att_d, out_d, keep=5)
        assert archive.exists() and archive.stat().st_size > 0
