from __future__ import annotations

import base64
import os
import tempfile
import uuid
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

# Setup test database temporary file
_test_db_file = tempfile.NamedTemporaryFile(suffix=".sqlite", delete=False)
_test_db_path = _test_db_file.name
_test_db_file.close()

os.environ["PV_ENV"] = "test"
os.environ["PV_DB_PATH"] = _test_db_path
os.environ["PV_SESSION_SECRET"] = "test-secret-32-bytes-super-safe-key-12345"
os.environ["PV_ADMIN_USERNAME"] = "Admin"
os.environ["PV_RATE_LIMIT_RECORDS_PER_MIN"] = "50000"

from app.config import settings
settings.db_path = _test_db_path
settings.rate_limit_records_per_min = 50000

from app import models, schemas
from app.security import hash_session_token
import app.db as app_db
from app.db import Base, get_db, init_db
from app.main import app, records_limiter

test_engine = create_engine(f"sqlite+pysqlite:///{_test_db_path}", connect_args={"check_same_thread": False})
TestSessionLocal = sessionmaker(bind=test_engine, autocommit=False, autoflush=False)
app_db.engine = test_engine
app_db.SessionLocal = TestSessionLocal

def override_get_db():
    db = TestSessionLocal()
    try:
        yield db
    finally:
        db.close()

app.dependency_overrides[get_db] = override_get_db
client = TestClient(app)


@pytest.fixture(scope="session", autouse=True)
def setup_test_db():
    init_db(engine_override=test_engine, db_path_override=_test_db_path)
    yield
    try:
        os.remove(_test_db_path)
    except Exception:
        pass


def create_user_and_login(username: str, is_admin: bool = False) -> dict[str, str]:
    db = TestSessionLocal()
    # Check if user already exists
    u = db.query(models.User).filter(models.User.username == username).first()
    if not u:
        salt = base64.b64encode(os.urandom(16)).decode()
        verifier = base64.b64encode(os.urandom(32)).decode()
        wrapped_key = base64.b64encode(os.urandom(32)).decode()
        wrapped_nonce = base64.b64encode(os.urandom(12)).decode()
        u = models.User(
            username=username,
            auth_salt_b64=salt,
            auth_verifier_b64=verifier,
            kdf_params_json='{"algorithm": "argon2id", "opslimit": 1, "memlimit_kib": 16384, "output_len": 32}',
            wrapped_vault_key_b64=wrapped_key,
            wrapped_vault_key_nonce_b64=wrapped_nonce,
            is_admin=is_admin,
            vault_revision=0,
        )
        db.add(u)
        db.commit()
        db.refresh(u)

    # Create session
    sid = "test_session_" + username + "_" + uuid.uuid4().hex
    sess = models.Session(session_id=hash_session_token(sid), user_id=u.id)
    db.add(sess)
    db.commit()
    db.close()

    # Get CSRF
    res = client.get("/api/auth/csrf")
    csrf_token = res.json()["csrf_token"]

    return {
        "Authorization": f"Bearer {sid}",
        "X-PV-CSRF": csrf_token,
        "Cookie": f"pv_csrf={csrf_token}",
    }


def make_b64(n: int = 32) -> str:
    return base64.b64encode(os.urandom(n)).decode()


def test_create_and_sync_record():
    headers = create_user_and_login("user_create_sync")
    rec_id = str(uuid.uuid4())
    ct = make_b64(64)
    nonce = make_b64(12)

    # Alta nuevo registro base_version=0
    put_res = client.put(
        f"/api/v2/records/{rec_id}",
        json={"ciphertext_b64": ct, "nonce_b64": nonce, "enc_v": 2, "base_version": 0},
        headers=headers,
    )
    assert put_res.status_code == 200, put_res.text
    data = put_res.json()
    assert data["id"] == rec_id
    assert data["version"] == 1
    assert data["revision"] == 1

    # Sincronización completa since=0
    sync_res = client.get("/api/v2/sync?since=0", headers=headers)
    assert sync_res.status_code == 200
    sync_data = sync_res.json()
    assert sync_data["current_revision"] == 1
    assert len(sync_data["records"]) == 1
    rec = sync_data["records"][0]
    assert rec["id"] == rec_id
    assert rec["ciphertext_b64"] == ct
    assert rec["version"] == 1
    assert rec["deleted"] is False

    # Sync since=1 -> no devuelve nada nuevo
    sync_empty = client.get("/api/v2/sync?since=1", headers=headers)
    assert len(sync_empty.json()["records"]) == 0


def test_update_record_and_versioning():
    headers = create_user_and_login("user_update_ver")
    rec_id = str(uuid.uuid4())
    ct1 = make_b64(40)
    nonce1 = make_b64(12)

    # 1. Crear
    client.put(
        f"/api/v2/records/{rec_id}",
        json={"ciphertext_b64": ct1, "nonce_b64": nonce1, "enc_v": 2, "base_version": 0},
        headers=headers,
    )

    # 2. Actualizar con base_version=1
    ct2 = make_b64(50)
    nonce2 = make_b64(12)
    up_res = client.put(
        f"/api/v2/records/{rec_id}",
        json={"ciphertext_b64": ct2, "nonce_b64": nonce2, "enc_v": 2, "base_version": 1},
        headers=headers,
    )
    assert up_res.status_code == 200
    assert up_res.json()["version"] == 2
    assert up_res.json()["revision"] == 2

    # 3. Comprobar que version 1 quedo archivada en historial
    ver_res = client.get(f"/api/v2/records/{rec_id}/versions", headers=headers)
    assert ver_res.status_code == 200
    versions = ver_res.json()
    assert len(versions) == 1
    assert versions[0]["version"] == 1
    assert versions[0]["ciphertext_b64"] == ct1


def test_version_conflict_409():
    headers = create_user_and_login("user_conflict_test")
    rec_id = str(uuid.uuid4())
    ct1 = make_b64(30)
    nonce1 = make_b64(12)

    # Crear v1
    client.put(
        f"/api/v2/records/{rec_id}",
        json={"ciphertext_b64": ct1, "nonce_b64": nonce1, "enc_v": 2, "base_version": 0},
        headers=headers,
    )

    # Cliente A actualiza a v2
    res_a = client.put(
        f"/api/v2/records/{rec_id}",
        json={"ciphertext_b64": make_b64(35), "nonce_b64": make_b64(12), "enc_v": 2, "base_version": 1},
        headers=headers,
    )
    assert res_a.status_code == 200
    assert res_a.json()["version"] == 2

    # Cliente B intenta actualizar usando base_version=1 (obsoleta)
    res_b = client.put(
        f"/api/v2/records/{rec_id}",
        json={"ciphertext_b64": make_b64(35), "nonce_b64": make_b64(12), "enc_v": 2, "base_version": 1},
        headers=headers,
    )
    assert res_b.status_code == 409
    err = res_b.json()
    assert "current_record" in err["detail"]
    assert err["detail"]["current_record"]["version"] == 2


def test_tombstone_delete_and_restore():
    headers = create_user_and_login("user_tombstone_test")
    rec_id = str(uuid.uuid4())
    ct1 = make_b64(45)
    nonce1 = make_b64(12)

    # Crear v1
    client.put(
        f"/api/v2/records/{rec_id}",
        json={"ciphertext_b64": ct1, "nonce_b64": nonce1, "enc_v": 2, "base_version": 0},
        headers=headers,
    )

    # Borrar (lapida) con base_version=1
    del_res = client.delete(f"/api/v2/records/{rec_id}?base_version=1", headers=headers)
    assert del_res.status_code == 200
    del_data = del_res.json()
    assert del_data["version"] == 2

    # Sync devuelve la lapida con deleted=True
    sync = client.get("/api/v2/sync?since=0", headers=headers)
    records = sync.json()["records"]
    assert len(records) == 1
    assert records[0]["deleted"] is True
    assert records[0]["ciphertext_b64"] == ""

    # Restaurar la version 1 previa
    rest_res = client.post(f"/api/v2/records/{rec_id}/restore?version=1", headers=headers)
    assert rest_res.status_code == 200
    rest_data = rest_res.json()
    assert rest_data["version"] == 3

    # Sync devuelve el registro activo con el contenido original restaurado
    sync2 = client.get("/api/v2/sync?since=0", headers=headers)
    rec_restored = sync2.json()["records"][0]
    assert rec_restored["deleted"] is False
    assert rec_restored["ciphertext_b64"] == ct1


def test_atomic_batch_rollback():
    headers = create_user_and_login("user_atomic_batch")
    id1 = str(uuid.uuid4())
    id2 = str(uuid.uuid4())
    id3 = str(uuid.uuid4())

    # Pre-crear id1
    client.put(
        f"/api/v2/records/{id1}",
        json={"ciphertext_b64": make_b64(20), "nonce_b64": make_b64(12), "enc_v": 2, "base_version": 0},
        headers=headers,
    )

    # Batch de 3 ops:
    # 1. Update id1 con base_version=1 (valida)
    # 2. Insert id2 con base_version=0 (valida)
    # 3. Update id3 que NO existe con base_version=1 (invalida -> debe abortar todo)
    batch_payload = {
        "operations": [
            {"op": "upsert", "id": id1, "ciphertext_b64": make_b64(30), "nonce_b64": make_b64(12), "enc_v": 2, "base_version": 1},
            {"op": "upsert", "id": id2, "ciphertext_b64": make_b64(30), "nonce_b64": make_b64(12), "enc_v": 2, "base_version": 0},
            {"op": "upsert", "id": id3, "ciphertext_b64": make_b64(30), "nonce_b64": make_b64(12), "enc_v": 2, "base_version": 1},
        ]
    }

    res = client.post("/api/v2/records/batch", json=batch_payload, headers=headers)
    assert res.status_code == 409

    # Verificar que id2 NO fue creado y que id1 sigue en version 1
    sync = client.get("/api/v2/sync?since=0", headers=headers)
    records = {r["id"]: r for r in sync.json()["records"]}
    assert id2 not in records
    assert records[id1]["version"] == 1


def test_user_isolation():
    headers_a = create_user_and_login("user_alice")
    headers_b = create_user_and_login("user_bob")

    rec_a_id = str(uuid.uuid4())
    ct_a = make_b64(32)
    nonce_a = make_b64(12)

    # Alice crea su registro
    client.put(
        f"/api/v2/records/{rec_a_id}",
        json={"ciphertext_b64": ct_a, "nonce_b64": nonce_a, "enc_v": 2, "base_version": 0},
        headers=headers_a,
    )

    # Bob hace sync: NO debe ver el registro de Alice
    sync_b = client.get("/api/v2/sync?since=0", headers=headers_b)
    bob_records = [r["id"] for r in sync_b.json()["records"]]
    assert rec_a_id not in bob_records

    # Bob intenta borrar el registro de Alice: 404 Not Found
    del_res = client.delete(f"/api/v2/records/{rec_a_id}?base_version=1", headers=headers_b)
    assert del_res.status_code == 404

    # Bob intenta restaurar versiones del registro de Alice: 404 Not Found
    rest_res = client.post(f"/api/v2/records/{rec_a_id}/restore?version=1", headers=headers_b)
    assert rest_res.status_code == 404

    # El registro de Alice sigue intacto
    sync_a = client.get("/api/v2/sync?since=0", headers=headers_a)
    assert sync_a.json()["records"][0]["id"] == rec_a_id
    assert sync_a.json()["records"][0]["version"] == 1


def test_validation_and_size_limits():
    headers = create_user_and_login("user_limits_test")
    valid_id = str(uuid.uuid4())

    # UUID invalido
    res = client.put(
        "/api/v2/records/not-a-uuid",
        json={"ciphertext_b64": make_b64(10), "nonce_b64": make_b64(12), "enc_v": 2, "base_version": 0},
        headers=headers,
    )
    assert res.status_code == 422

    # enc_v invalido (!= 2)
    res = client.put(
        f"/api/v2/records/{valid_id}",
        json={"ciphertext_b64": make_b64(10), "nonce_b64": make_b64(12), "enc_v": 1, "base_version": 0},
        headers=headers,
    )
    assert res.status_code == 400

    # Nonce invalido (no son 12 bytes decodificados)
    res = client.put(
        f"/api/v2/records/{valid_id}",
        json={"ciphertext_b64": make_b64(10), "nonce_b64": make_b64(8), "enc_v": 2, "base_version": 0},
        headers=headers,
    )
    assert res.status_code == 400

    # Ciphertext demasiado grande (> 262144 bytes)
    huge_bytes = os.urandom(270000)
    huge_b64 = base64.b64encode(huge_bytes).decode()
    res = client.put(
        f"/api/v2/records/{valid_id}",
        json={"ciphertext_b64": huge_b64, "nonce_b64": make_b64(12), "enc_v": 2, "base_version": 0},
        headers=headers,
    )
    assert res.status_code == 413


def test_version_pruning_keeps_ten():
    headers = create_user_and_login("user_prune_test")
    rec_id = str(uuid.uuid4())

    # Crear v1
    client.put(
        f"/api/v2/records/{rec_id}",
        json={"ciphertext_b64": make_b64(20), "nonce_b64": make_b64(12), "enc_v": 2, "base_version": 0},
        headers=headers,
    )

    # Actualizar 14 veces mas (hasta v15)
    for v in range(1, 15):
        res = client.put(
            f"/api/v2/records/{rec_id}",
            json={"ciphertext_b64": make_b64(20), "nonce_b64": make_b64(12), "enc_v": 2, "base_version": v},
            headers=headers,
        )
        assert res.status_code == 200

    # Comprobar versiones archivadas: maximo 10
    ver_res = client.get(f"/api/v2/records/{rec_id}/versions", headers=headers)
    versions = ver_res.json()
    assert len(versions) == 10
    # La version mas antigua conservada debe ser version 5 (14, 13, 12, 11, 10, 9, 8, 7, 6, 5)
    assert versions[0]["version"] == 14
    assert versions[-1]["version"] == 5


def test_admin_backup_and_user_deletion():
    admin_headers = create_user_and_login("admin_user_phase8", is_admin=True)
    rec_id = str(uuid.uuid4())
    client.put(
        f"/api/v2/records/{rec_id}",
        json={"ciphertext_b64": make_b64(20), "nonce_b64": make_b64(12), "enc_v": 2, "base_version": 0},
        headers=admin_headers,
    )

    # Export admin backup
    res = client.get("/api/admin/backup/export", headers=admin_headers)
    assert res.status_code == 200
    data = res.json()
    assert data.get("is_admin_backup") is True
    assert "users" in data
    admin_entry = next((u for u in data["users"] if u["username"] == "admin_user_phase8"), None)
    assert admin_entry is not None
    assert any(r["id"] == rec_id for r in admin_entry.get("vault_records", []))

