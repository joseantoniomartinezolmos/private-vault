from __future__ import annotations

import logging
import sqlite3
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from .config import settings

logger = logging.getLogger("pv.db")


class Base(DeclarativeBase):
    pass


engine = create_engine(
    f"sqlite+pysqlite:///{settings.resolved_db_path}",
    connect_args={"check_same_thread": False, "timeout": 30},
    pool_size=2,
    max_overflow=4,
    pool_recycle=1800,
)


@event.listens_for(engine, "connect")
def _set_sqlite_pragmas(dbapi_connection, connection_record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA busy_timeout=30000")
    cursor.execute("PRAGMA synchronous=NORMAL")
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.execute("PRAGMA wal_autocheckpoint=100")
    cursor.execute("PRAGMA temp_store=MEMORY")
    cursor.execute("PRAGMA cache_size=-4000")
    cursor.execute("PRAGMA mmap_size=0")
    cursor.execute("PRAGMA journal_size_limit=8388608")
    cursor.close()


SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False)


def _migrate_trusted_devices_unique_constraint(cursor: sqlite3.Cursor) -> None:
    """Migra trusted_devices si tenía UNIQUE global sobre device_id a UNIQUE(user_id, device_id)."""
    try:
        idx_rows = cursor.execute("PRAGMA index_list(trusted_devices)").fetchall()
    except Exception:
        return
    needs_migration = False
    for row in idx_rows:
        # row: (seq, name, unique, origin, partial)
        idx_name = row[1]
        is_unique = bool(row[2])
        if not is_unique:
            continue
        cols = [c[2] for c in cursor.execute(f"PRAGMA index_info('{idx_name}')").fetchall()]
        if cols == ["device_id"]:
            needs_migration = True
            break
    if not needs_migration:
        return

    logger.info("Migrating trusted_devices to composite UNIQUE(user_id, device_id)")
    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS trusted_devices_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            device_id VARCHAR(64) NOT NULL,
            device_name VARCHAR(128) NOT NULL,
            browser VARCHAR(64) NOT NULL,
            os VARCHAR(64) NOT NULL,
            ip_address VARCHAR(64),
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            last_used_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT uq_trusted_devices_user_device UNIQUE (user_id, device_id)
        )
        """
    )
    cursor.execute(
        """
        INSERT OR IGNORE INTO trusted_devices_new (id, user_id, device_id, device_name, browser, os, ip_address, created_at, last_used_at)
        SELECT id, user_id, device_id, device_name, browser, os, ip_address, created_at, last_used_at FROM trusted_devices
        """
    )
    cursor.execute("DROP TABLE trusted_devices")
    cursor.execute("ALTER TABLE trusted_devices_new RENAME TO trusted_devices")
    cursor.execute("CREATE INDEX IF NOT EXISTS ix_trusted_devices_user_id ON trusted_devices(user_id)")
    cursor.execute("CREATE INDEX IF NOT EXISTS ix_trusted_devices_device_id ON trusted_devices(device_id)")


def init_db(engine_override=None, db_path_override=None) -> None:
    from . import models  # noqa: F401

    target_engine = engine_override or engine
    db_file = Path(db_path_override) if db_path_override else settings.resolved_db_path
    if db_file.parent and str(db_file.parent) not in ("", "."):
        db_file.parent.mkdir(parents=True, exist_ok=True)

    Base.metadata.create_all(bind=target_engine)

    conn = sqlite3.connect(str(db_file), timeout=30)
    cursor = conn.cursor()
    cursor.execute("PRAGMA busy_timeout=30000")
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA synchronous=NORMAL")
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.execute("PRAGMA wal_autocheckpoint=100")

    existing = [row[1] for row in cursor.execute("PRAGMA table_info(users)").fetchall()]
    if "totp_enabled" not in existing:
        cursor.execute("ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0")
    if "totp_secret_encrypted" not in existing:
        cursor.execute("ALTER TABLE users ADD COLUMN totp_secret_encrypted TEXT")
    if "totp_backup_codes_json" not in existing:
        cursor.execute("ALTER TABLE users ADD COLUMN totp_backup_codes_json TEXT")
    if "totp_last_used_timestep" not in existing:
        cursor.execute("ALTER TABLE users ADD COLUMN totp_last_used_timestep INTEGER")
    if "recovery_wrapped_vault_key_b64" not in existing:
        cursor.execute("ALTER TABLE users ADD COLUMN recovery_wrapped_vault_key_b64 TEXT")
    if "recovery_wrapped_nonce_b64" not in existing:
        cursor.execute("ALTER TABLE users ADD COLUMN recovery_wrapped_nonce_b64 TEXT")
    if "recovery_verifier_b64" not in existing:
        cursor.execute("ALTER TABLE users ADD COLUMN recovery_verifier_b64 TEXT")
    if "recovery_kit_created_at" not in existing:
        cursor.execute("ALTER TABLE users ADD COLUMN recovery_kit_created_at DATETIME")
    if "is_admin" not in existing:
        cursor.execute("ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0")
    if "vault_revision" not in existing:
        cursor.execute("ALTER TABLE users ADD COLUMN vault_revision INTEGER NOT NULL DEFAULT 0")

    # Enforce case-insensitive uniqueness on users.username
    try:
        cursor.execute("CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username_lower ON users(LOWER(username))")
    except Exception as exc:
        logger.warning("Could not create uq_users_username_lower index (check duplicate case-variant users): %s", exc)

    # Composite indexes for high-volume v2 queries
    try:
        cursor.execute("CREATE INDEX IF NOT EXISTS ix_vault_records_user_revision_id ON vault_records(user_id, revision, id)")
        cursor.execute("CREATE INDEX IF NOT EXISTS ix_vault_records_user_deleted ON vault_records(user_id, deleted)")
        cursor.execute("CREATE INDEX IF NOT EXISTS ix_sessions_user_seen ON sessions(user_id, last_seen_at)")
        cursor.execute("CREATE INDEX IF NOT EXISTS ix_sessions_created_at ON sessions(created_at)")
        cursor.execute("CREATE INDEX IF NOT EXISTS ix_security_events_user_created ON security_events(username, created_at)")
        cursor.execute("CREATE INDEX IF NOT EXISTS ix_error_reports_created_at ON error_reports(created_at)")
        cursor.execute("CREATE INDEX IF NOT EXISTS ix_support_requests_created_at ON support_requests(created_at)")
    except Exception as exc:
        logger.warning("Index migration notice: %s", exc)

    _migrate_trusted_devices_unique_constraint(cursor)

    # Purge any legacy plaintext columns
    try:
        cursor.execute("UPDATE users SET plaintext_password = NULL, plaintext_vault = NULL")
    except Exception:
        pass
    for _col in ("plaintext_password", "plaintext_vault"):
        try:
            cursor.execute(f"ALTER TABLE users DROP COLUMN {_col}")
        except Exception:
            pass

    # Set designated admin as admin automatically only when auto_seed_admin is enabled
    if settings.auto_seed_admin:
        cursor.execute("UPDATE users SET is_admin = 1 WHERE LOWER(username) = LOWER(?)", (settings.admin_username,))

    cursor.execute(
        """
        CREATE TABLE IF NOT EXISTS vault_snapshots (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            vault_version INTEGER NOT NULL,
            vault_ciphertext_b64 TEXT NOT NULL,
            vault_nonce_b64 TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
        """
    )

    try:
        existing_reports = [row[1] for row in cursor.execute("PRAGMA table_info(error_reports)").fetchall()]
        if existing_reports and "attachments_json" not in existing_reports:
            cursor.execute("ALTER TABLE error_reports ADD COLUMN attachments_json TEXT")
    except Exception as e:
        logger.warning("Error migrating error_reports table: %s", e)

    try:
        sr_cols = [row[1] for row in cursor.execute("PRAGMA table_info(support_requests)").fetchall()]
        if sr_cols and "status" not in sr_cols:
            cursor.execute("ALTER TABLE support_requests ADD COLUMN status VARCHAR(32) DEFAULT 'pending'")
    except Exception:
        pass

    try:
        existing_events = [row[1] for row in cursor.execute("PRAGMA table_info(security_events)").fetchall()]
        if existing_events and "detail" not in existing_events:
            cursor.execute("ALTER TABLE security_events ADD COLUMN detail TEXT")
    except Exception as e:
        logger.warning("Error migrating security_events table: %s", e)

    conn.commit()
    try:
        cursor.execute("PRAGMA wal_checkpoint(PASSIVE)")
    except Exception as e:
        logger.debug("wal_checkpoint passive notice: %s", e)
    finally:
        conn.close()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
