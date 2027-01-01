from __future__ import annotations

import base64
import os
import tempfile
import uuid
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import models
from app.db import Base
from scripts.reset_keep_admin import run_reset


def test_reset_keep_admin_synthetic_db():
    temp_dir = tempfile.mkdtemp()
    db_file = os.path.join(temp_dir, "test_synthetic.sqlite")
    attachments_dir = os.path.join(temp_dir, "attachments")
    os.makedirs(attachments_dir, exist_ok=True)

    # 1. Crear base de datos sintetica
    engine = create_engine(f"sqlite:///{db_file}")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()

    salt_str = base64.b64encode(os.urandom(16)).decode()
    verifier_str = base64.b64encode(os.urandom(32)).decode()
    wrapped_key_str = base64.b64encode(os.urandom(32)).decode()
    wrapped_nonce_str = base64.b64encode(os.urandom(12)).decode()
    recov_key_str = base64.b64encode(os.urandom(32)).decode()
    recov_verif_str = base64.b64encode(os.urandom(32)).decode()

    # Usuario Admin (Admin)
    admin = models.User(
        username="Admin",
        auth_salt_b64=salt_str,
        auth_verifier_b64=verifier_str,
        kdf_params_json='{"algorithm": "argon2id", "opslimit": 1, "memlimit_kib": 16384, "output_len": 32}',
        wrapped_vault_key_b64=wrapped_key_str,
        wrapped_vault_key_nonce_b64=wrapped_nonce_str,
        totp_enabled=True,
        totp_secret_encrypted="encrypted_totp_secret_data",
        totp_backup_codes_json='["code1", "code2"]',
        recovery_wrapped_vault_key_b64=recov_key_str,
        recovery_wrapped_nonce_b64=wrapped_nonce_str,
        recovery_verifier_b64=recov_verif_str,
        is_admin=True,
        vault_revision=15,
    )
    # Usuario regular 1
    user1 = models.User(
        username="alice",
        auth_salt_b64=base64.b64encode(os.urandom(16)).decode(),
        auth_verifier_b64=base64.b64encode(os.urandom(32)).decode(),
        kdf_params_json='{}',
        wrapped_vault_key_b64="w1",
        wrapped_vault_key_nonce_b64="n1",
        is_admin=False,
        vault_revision=3,
    )
    # Usuario regular 2
    user2 = models.User(
        username="bob",
        auth_salt_b64=base64.b64encode(os.urandom(16)).decode(),
        auth_verifier_b64=base64.b64encode(os.urandom(32)).decode(),
        kdf_params_json='{}',
        wrapped_vault_key_b64="w2",
        wrapped_vault_key_nonce_b64="n2",
        is_admin=False,
        vault_revision=5,
    )
    db.add_all([admin, user1, user2])
    db.commit()

    # Añadir blobs
    db.add(models.VaultBlob(user_id=admin.id, vault_ciphertext_b64="admin_old_vault", vault_nonce_b64="nonce", vault_version=4))
    db.add(models.VaultBlob(user_id=user1.id, vault_ciphertext_b64="alice_vault", vault_nonce_b64="nonce", vault_version=1))
    db.add(models.VaultBlob(user_id=user2.id, vault_ciphertext_b64="bob_vault", vault_nonce_b64="nonce", vault_version=1))

    # Añadir snapshots
    db.add(models.VaultSnapshot(user_id=admin.id, vault_version=1, vault_ciphertext_b64="ct", vault_nonce_b64="n"))
    db.add(models.VaultSnapshot(user_id=user1.id, vault_version=1, vault_ciphertext_b64="ct", vault_nonce_b64="n"))

    # Añadir sesiones
    db.add(models.Session(session_id="admin_sess", user_id=admin.id))
    db.add(models.Session(session_id="alice_sess", user_id=user1.id))

    # Añadir concesiones de emergencia
    db.add(models.EmergencyAccessGrant(grantor_id=admin.id, grantee_id=user1.id, sealed_vault_key_b64="sealed", status="active"))

    # Añadir registros v2 y versiones
    rec_id = str(uuid.uuid4())
    db.add(models.VaultRecord(user_id=admin.id, id=rec_id, ciphertext_b64="ct", nonce_b64="n", enc_v=2, version=2, revision=2))
    db.add(models.VaultRecordVersion(user_id=admin.id, record_id=rec_id, version=1, ciphertext_b64="ct_v1", nonce_b64="n", enc_v=2))

    # Añadir adjuntos en BD y archivos físicos
    att_file = os.path.join(attachments_dir, "test_file.bin")
    with open(att_file, "wb") as f:
        f.write(b"encrypted_attachment_payload")
    db.add(models.Attachment(id=str(uuid.uuid4()), user_id=user1.id, file_path="test_file.bin", size_bytes=28, nonce_b64="n"))

    # Añadir reportes y eventos de seguridad
    db.add(models.ErrorReport(username="alice", title="test", description="desc"))
    db.add(models.SupportRequest(username="bob", request_type="help", message="need help"))
    db.add(models.SecurityEvent(event_type="login", username="Admin", success=1))

    db.commit()
    db.close()

    # Archivo de backup verificado simulado
    dummy_backup = os.path.join(temp_dir, "backup_simulated.json")
    with open(dummy_backup, "w") as f:
        f.write('{"backup": true}')

    # 2. Ejecutar reset en modo simulacion (--dry-run)
    res_dry = run_reset(
        execute=False,
        db_override=db_file,
        attachments_override=attachments_dir,
    )
    assert res_dry == 0
    # Comprobar que en dry-run NO se borro nada
    db_check = Session()
    assert db_check.query(models.User).count() == 3
    db_check.close()

    # 3. Ejecutar reset real (--execute)
    res_exec = run_reset(
        execute=True,
        confirm_admin="Admin",
        backup_path=dummy_backup,
        wipe_events=False,
        db_override=db_file,
        attachments_override=attachments_dir,
    )
    assert res_exec == 0

    # 4. Verificaciones exhaustivas post-reset
    db_after = Session()

    # Exactamente 1 usuario: Admin
    users = db_after.query(models.User).all()
    assert len(users) == 1
    admin_after = users[0]
    assert admin_after.username == "Admin"
    assert admin_after.is_admin is True

    # Claves, TOTP, verificadores y kits de recuperacion INTACTOS
    assert admin_after.auth_verifier_b64 == verifier_str
    assert admin_after.auth_salt_b64 == salt_str
    assert admin_after.wrapped_vault_key_b64 == wrapped_key_str
    assert admin_after.wrapped_vault_key_nonce_b64 == wrapped_nonce_str
    assert admin_after.totp_enabled is True
    assert admin_after.totp_secret_encrypted == "encrypted_totp_secret_data"
    assert admin_after.totp_backup_codes_json == '["code1", "code2"]'
    assert admin_after.recovery_wrapped_vault_key_b64 == recov_key_str
    assert admin_after.recovery_verifier_b64 == recov_verif_str

    # Boveda del admin vaciada y revision reiniciada a 0
    assert admin_after.vault_revision == 0
    admin_blob = db_after.query(models.VaultBlob).filter(models.VaultBlob.user_id == admin_after.id).first()
    assert admin_blob.vault_ciphertext_b64 == ""
    assert admin_blob.vault_nonce_b64 == ""
    assert admin_blob.vault_version == 0

    # Todo lo demas vacio
    assert db_after.query(models.Session).count() == 0
    assert db_after.query(models.EmergencyAccessGrant).count() == 0
    assert db_after.query(models.VaultSnapshot).count() == 0
    assert db_after.query(models.VaultRecord).count() == 0
    assert db_after.query(models.VaultRecordVersion).count() == 0
    assert db_after.query(models.Attachment).count() == 0
    assert db_after.query(models.ErrorReport).count() == 0
    assert db_after.query(models.SupportRequest).count() == 0

    # Eventos de seguridad se conservaron (wipe_events=False)
    assert db_after.query(models.SecurityEvent).count() == 1

    # Archivo adjunto fisico eliminado del disco
    assert not os.path.exists(att_file)

    db_after.close()


def test_reset_attachments_safety_and_decoy_protection():
    temp_dir = tempfile.mkdtemp()
    db_file = os.path.join(temp_dir, "pv.sqlite")
    attachments_dir = os.path.join(temp_dir, "attachments")
    os.makedirs(attachments_dir, exist_ok=True)

    # 1. Crear base de datos minima con admin Admin
    engine = create_engine(f"sqlite:///{db_file}")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()

    admin = models.User(
        username="Admin",
        auth_salt_b64=base64.b64encode(os.urandom(16)).decode(),
        auth_verifier_b64=base64.b64encode(os.urandom(32)).decode(),
        kdf_params_json='{}',
        wrapped_vault_key_b64="w",
        wrapped_vault_key_nonce_b64="n",
        is_admin=True,
        vault_revision=1,
    )
    user = models.User(
        username="victim",
        auth_salt_b64=base64.b64encode(os.urandom(16)).decode(),
        auth_verifier_b64=base64.b64encode(os.urandom(32)).decode(),
        kdf_params_json='{}',
        wrapped_vault_key_b64="w",
        wrapped_vault_key_nonce_b64="n",
        is_admin=False,
        vault_revision=1,
    )
    db.add_all([admin, user])
    db.commit()
    db.close()

    dummy_backup = os.path.join(temp_dir, "backup.json")
    with open(dummy_backup, "w") as f:
        f.write('{"backup": true}')

    # Caso A: Directorio vacío o espacios -> DEBE ABORTAR
    res_empty = run_reset(
        execute=True,
        confirm_admin="Admin",
        backup_path=dummy_backup,
        db_override=db_file,
        attachments_override="",
    )
    assert res_empty == 1
    # Comprobar que NO se borró nada
    db_chk = Session()
    assert db_chk.query(models.User).count() == 2
    db_chk.close()

    # Caso B: Directorio igual al de la base de datos (temp_dir) -> DEBE ABORTAR
    res_same = run_reset(
        execute=True,
        confirm_admin="Admin",
        backup_path=dummy_backup,
        db_override=db_file,
        attachments_override=temp_dir,
    )
    assert res_same == 1
    db_chk = Session()
    assert db_chk.query(models.User).count() == 2
    db_chk.close()

    # Caso C: Directorio padre del directorio de la BD -> DEBE ABORTAR
    parent_dir = os.path.dirname(os.path.abspath(temp_dir))
    res_parent = run_reset(
        execute=True,
        confirm_admin="Admin",
        backup_path=dummy_backup,
        db_override=db_file,
        attachments_override=parent_dir,
    )
    assert res_parent == 1
    db_chk = Session()
    assert db_chk.query(models.User).count() == 2
    db_chk.close()

    # Caso D: Directorio raíz "/" -> DEBE ABORTAR
    res_root = run_reset(
        execute=True,
        confirm_admin="Admin",
        backup_path=dummy_backup,
        db_override=db_file,
        attachments_override="/",
    )
    assert res_root == 1
    db_chk = Session()
    assert db_chk.query(models.User).count() == 2
    db_chk.close()

    # Caso E: Archivo señuelo "pv.sqlite" dentro del directorio de adjuntos válido
    decoy_file = os.path.join(attachments_dir, "pv.sqlite")
    with open(decoy_file, "wb") as f:
        f.write(b"DECOY_DO_NOT_DELETE")

    orphan_regular_file = os.path.join(attachments_dir, "orphan.dat")
    with open(orphan_regular_file, "wb") as f:
        f.write(b"ORPHAN_TO_CLEAN")

    # Dry-run debe reportar 1 archivo huérfano (el orphan.dat, ignorando pv.sqlite)
    res_dry = run_reset(
        execute=False,
        db_override=db_file,
        attachments_override=attachments_dir,
    )
    assert res_dry == 0
    assert os.path.exists(decoy_file)
    assert os.path.exists(orphan_regular_file)

    # Reset real con execute=True
    res_exec = run_reset(
        execute=True,
        confirm_admin="Admin",
        backup_path=dummy_backup,
        db_override=db_file,
        attachments_override=attachments_dir,
    )
    assert res_exec == 0

    # Verificación crítica:
    # 1. El archivo regular huérfano SÍ fue eliminado
    assert not os.path.exists(orphan_regular_file)
    # 2. El señuelo "pv.sqlite" NUNCA se borra
    assert os.path.exists(decoy_file)
    with open(decoy_file, "rb") as f:
        assert f.read() == b"DECOY_DO_NOT_DELETE"

    # 3. Y la BD del admin se preservó mientras se eliminó a victim
    db_final = Session()
    assert db_final.query(models.User).count() == 1
    assert db_final.query(models.User).first().username == "Admin"
    db_final.close()
