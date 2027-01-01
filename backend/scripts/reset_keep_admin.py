from __future__ import annotations

import argparse
import os
import sqlite3
import sys
from pathlib import Path

# Add backend directory to sys.path if not present
_backend_root = Path(__file__).resolve().parents[1]
if str(_backend_root) not in sys.path:
    sys.path.insert(0, str(_backend_root))

from app.config import settings
from app.db import SessionLocal, engine
from app import models
from sqlalchemy import create_engine, event, func, text
from sqlalchemy.orm import sessionmaker


def validate_attachments_dir(attachments_dir_path: str | Path | None, resolved_db: Path) -> tuple[bool, str]:
    """Valida la seguridad del directorio de adjuntos antes de cualquier acción.
    Debe ABORTAR si el directorio resuelto:
    - Es vacío o no especificado.
    - Es la raíz ('/').
    - Es igual al directorio de la base de datos.
    - Contiene el archivo de la base de datos.
    - No es un subdirectorio estricto del directorio que contiene pv.sqlite.
    """
    if not attachments_dir_path or not str(attachments_dir_path).strip():
        return False, "El directorio de adjuntos no está especificado o está vacío."

    try:
        res_att = Path(attachments_dir_path).resolve()
    except Exception as e:
        return False, f"Ruta de adjuntos no válida: {e}"

    res_db = resolved_db.resolve()
    db_dir = res_db.parent.resolve()

    # 1. Es la raíz "/" (o raíz de unidad)
    if str(res_att) in ("/", "\\") or res_att == res_att.parent or res_att == Path(res_att.root):
        return False, f"El directorio de adjuntos no puede ser la raíz ('{res_att}')."

    # 2. Es igual al directorio de la base de datos
    if res_att == db_dir:
        return False, f"El directorio de adjuntos ('{res_att}') no puede ser igual al directorio de la base de datos ('{db_dir}')."

    # 3. Contiene el archivo de la base de datos
    try:
        if res_db == res_att or res_db.is_relative_to(res_att):
            return False, f"El directorio de adjuntos ('{res_att}') contiene el archivo de la base de datos ('{res_db}')."
    except (ValueError, AttributeError):
        pass

    # 4. Debe ser un subdirectorio estricto del directorio que contiene la base de datos
    try:
        is_strict_sub = res_att.is_relative_to(db_dir) and res_att != db_dir
    except (ValueError, AttributeError):
        is_strict_sub = False

    if not is_strict_sub:
        return False, (
            f"El directorio de adjuntos ('{res_att}') debe ser un subdirectorio estricto "
            f"del directorio de la base de datos ('{db_dir}')."
        )

    return True, ""


def get_orphan_files_to_clean(attachments_dir: Path) -> list[Path]:
    """Obtiene los archivos huérfanos regulares a eliminar:
    - Solo archivos regulares (no enlaces simbólicos).
    - No sigue enlaces simbólicos.
    - NUNCA toca archivos cuyo nombre empiece por 'pv.sqlite'.
    """
    orphans: list[Path] = []
    if not attachments_dir.exists():
        return orphans

    for root, _dirs, files in os.walk(str(attachments_dir), followlinks=False):
        for f in files:
            p = Path(root) / f
            # NUNCA tocar enlaces simbólicos
            if p.is_symlink():
                continue
            # NUNCA tocar archivos que empiecen por 'pv.sqlite'
            if f.startswith("pv.sqlite"):
                continue
            # Solo archivos regulares
            if p.is_file():
                orphans.append(p)

    return orphans


def run_reset(
    execute: bool = False,
    confirm_admin: str | None = None,
    backup_path: str | None = None,
    wipe_events: bool = False,
    db_override: str | None = None,
    attachments_override: str | None = None,
) -> int:
    resolved_db = Path(db_override) if db_override else settings.resolved_db_path
    if not resolved_db.exists():
        print(f"ERROR: Base de datos no encontrada en {resolved_db}")
        return 1

    # Resolución del directorio de adjuntos
    if attachments_override is not None:
        raw_att = attachments_override
    else:
        raw_att = settings.attachments_dir

    if not raw_att or not str(raw_att).strip():
        print("ERROR: Directorio de adjuntos no especificado o vacío.")
        return 1

    attachments_dir = Path(raw_att)
    if not attachments_dir.is_absolute():
        attachments_dir = (_backend_root.parent / attachments_dir).resolve()

    # 1. VALIDACIÓN ESTRICTA DEL DIRECTORIO DE ADJUNTOS ANTES DE CUALQUIER ACCIÓN
    valid, err_msg = validate_attachments_dir(attachments_dir, resolved_db)
    if not valid:
        print(f"ERROR DE SEGURIDAD EN DIRECTORIO DE ADJUNTOS: {err_msg}")
        return 1

    custom_engine = None
    if db_override:
        custom_engine = create_engine(f"sqlite+pysqlite:///{resolved_db}")

        @event.listens_for(custom_engine, "connect")
        def _set_custom_pragmas(dbapi_connection, _connection_record):
            cur = dbapi_connection.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA busy_timeout=30000")
            cur.close()

        CustomSession = sessionmaker(bind=custom_engine, autocommit=False, autoflush=False)
        db = CustomSession()
    else:
        db = SessionLocal()

    try:
        # Identificar al administrador con func.lower() exacto
        admin_users = (
            db.query(models.User)
            .filter(
                models.User.is_admin == True,
                func.lower(models.User.username) == func.lower(settings.admin_username),
            )
            .all()
        )

        if len(admin_users) != 1:
            print(
                f"ERROR: Se esperaba exactamente 1 cuenta administradora con username '{settings.admin_username}' "
                f"y is_admin=True. Se encontraron: {len(admin_users)}"
            )
            return 1

        admin = admin_users[0]
        admin_id = admin.id
        admin_name = str(admin.username)

        # Recopilar recuentos actuales
        users_to_delete = (
            db.query(models.User).filter(models.User.id != admin_id).count()
        )
        sessions_count = db.query(models.Session).count()
        grants_count = db.query(models.EmergencyAccessGrant).count()
        snapshots_count = db.query(models.VaultSnapshot).count()
        records_count = db.query(models.VaultRecord).count()
        record_versions_count = db.query(models.VaultRecordVersion).count()
        attachments = db.query(models.Attachment).all()
        attachments_count = len(attachments)
        error_reports_count = db.query(models.ErrorReport).count()
        support_requests_count = db.query(models.SupportRequest).count()
        security_events_count = db.query(models.SecurityEvent).count()

        # Calcular archivos huérfanos que serían barridos
        potential_orphans = get_orphan_files_to_clean(attachments_dir)

        print("==================================================")
        print("    PRIVATE VAULT — SCRIPT DE RESET SEGURO        ")
        print("==================================================")
        print(f"Base de datos: {resolved_db}")
        print(f"Directorio de adjuntos: {attachments_dir}")
        print(f"Cuenta Administradora detectada: ID {admin.id} | Usuario: {admin.username}")
        print("--------------------------------------------------")
        print(f"Usuarios no-admin a eliminar:         {users_to_delete}")
        print(f"Sesiones activas a cerrar:             {sessions_count}")
        print(f"Concesiones de emergencia a purgar:    {grants_count}")
        print(f"Snapshots v1 a purgar:                 {snapshots_count}")
        print(f"Registros v2 a purgar:                 {records_count}")
        print(f"Versiones de registros v2 a purgar:    {record_versions_count}")
        print(f"Archivos adjuntos en BD a eliminar:    {attachments_count}")
        print(f"Reportes de errores a limpiar:         {error_reports_count}")
        print(f"Solicitudes de soporte a limpiar:      {support_requests_count}")
        print(f"Eventos de seguridad a conservar:      {security_events_count} (wipe={wipe_events})")
        print(f"Archivos huérfanos que borraría el barrido: {len(potential_orphans)}")
        print("--------------------------------------------------")

        if not execute:
            print("MODO SIMULACIÓN (--dry-run). No se ha modificado ningún dato.")
            print("Para ejecutar de verdad:")
            print(
                f"  python -m scripts.reset_keep_admin --execute --confirm-admin {admin.username} --backup-path <ruta_backup>"
            )
            return 0

        # MODO EJECUCIÓN: Validaciones estrictas
        if not confirm_admin or confirm_admin.strip().lower() != admin.username.lower():
            print(f"ERROR: --confirm-admin debe coincidir exactamente con '{admin.username}'")
            return 1

        if not backup_path:
            print("ERROR: --backup-path es obligatorio para el reset real.")
            return 1

        bp = Path(backup_path)
        if not bp.exists():
            print(f"ERROR: La ruta de backup especificada '{backup_path}' no existe.")
            return 1

        if bp.is_file() and bp.stat().st_size == 0:
            print(f"ERROR: El archivo de backup '{backup_path}' está vacío.")
            return 1
        elif bp.is_dir() and not any(bp.iterdir()):
            print(f"ERROR: El directorio de backup '{backup_path}' está vacío.")
            return 1

        print("INICIANDO RESET REAL...")

        # Recoger rutas de archivos físicos de adjuntos
        attachment_files = [att.file_path for att in attachments]

        # Transacción BEGIN IMMEDIATE
        db.execute(text("BEGIN IMMEDIATE"))

        # 1. Borrar sesiones
        db.query(models.Session).delete(synchronize_session=False)

        # 2. Concesiones de emergencia
        db.query(models.EmergencyAccessGrant).delete(synchronize_session=False)

        # 3. Snapshots v1
        db.query(models.VaultSnapshot).delete(synchronize_session=False)

        # 4. Registros v2 y versiones
        db.query(models.VaultRecordVersion).delete(synchronize_session=False)
        db.query(models.VaultRecord).delete(synchronize_session=False)

        # 5. Filas de attachments
        db.query(models.Attachment).delete(synchronize_session=False)

        # 6. Blobs v1 de usuarios no admin
        db.query(models.VaultBlob).filter(models.VaultBlob.user_id != admin_id).delete(synchronize_session=False)

        # 7. Reportes y solicitudes de soporte
        db.query(models.ErrorReport).delete(synchronize_session=False)
        db.query(models.SupportRequest).delete(synchronize_session=False)

        # 8. Usuarios no admin (cascada limpia trusted_devices, keypairs de no-admin)
        db.query(models.User).filter(models.User.id != admin_id).delete(synchronize_session=False)

        # 9. Admin se conserva: resetear su vault_revision a 0 y vaciar su vault_blobs
        admin_user = db.query(models.User).filter(models.User.id == admin_id).first()
        if admin_user:
            admin_user.vault_revision = 0
            admin_blob = db.query(models.VaultBlob).filter(models.VaultBlob.user_id == admin_id).first()
            if admin_blob:
                admin_blob.vault_ciphertext_b64 = ""
                admin_blob.vault_nonce_b64 = ""
                admin_blob.vault_version = 0

        # 10. Limpieza de security_events solo si se indicó expresamente
        if wipe_events:
            db.query(models.SecurityEvent).delete(synchronize_session=False)

        db.commit()
        print("Transacción en base de datos completada con éxito.")

        # Eliminación de archivos físicos de adjuntos (conocidos)
        deleted_files = 0
        for rel_path in attachment_files:
            try:
                # Evitar traversal o borrar archivos pv.sqlite
                if Path(rel_path).name.startswith("pv.sqlite"):
                    continue
                full_path = (attachments_dir / rel_path).resolve()
                if not full_path.is_relative_to(attachments_dir.resolve()):
                    continue
                if full_path.is_symlink():
                    continue
                if full_path.is_file():
                    full_path.unlink()
                    deleted_files += 1
            except Exception as e:
                print(f"Aviso al eliminar archivo {rel_path}: {e}")

        # Barrer directorio de adjuntos por huérfanos (respetando restricciones de seguridad)
        orphans_cleaned = 0
        orphans_to_delete = get_orphan_files_to_clean(attachments_dir)
        for p in orphans_to_delete:
            try:
                p.unlink()
                orphans_cleaned += 1
            except Exception as e:
                print(f"Aviso al eliminar huérfano {p}: {e}")

        # Limpiar subdirectorios vacíos dentro de attachments_dir sin borrar attachments_dir
        if attachments_dir.exists():
            for root, dirs, _files in os.walk(str(attachments_dir), topdown=False, followlinks=False):
                for d in dirs:
                    dp = Path(root) / d
                    if dp.is_symlink():
                        continue
                    try:
                        dp.rmdir()
                    except Exception:
                        pass

        # Checkpoint WAL y VACUUM
        try:
            db.execute(text("PRAGMA wal_checkpoint(TRUNCATE)"))
            db.commit()
        except Exception as e:
            print("Aviso al ejecutar wal_checkpoint:", e)

        db.close()
        if custom_engine is not None:
            custom_engine.dispose()

        # VACUUM con conexión sqlite3 directa
        try:
            conn = sqlite3.connect(str(resolved_db))
            conn.execute("VACUUM")
            conn.close()
            print("VACUUM completado.")
        except Exception as e:
            print("Aviso en VACUUM:", e)

        print("==================================================")
        print("           RESET COMPLETADO CON ÉXITO             ")
        print("==================================================")
        print(f"Cuenta admin '{admin_name}' intacta (claves y auth preservados).")
        print(f"Bóveda del admin vaciada (vault_revision = 0).")
        print(f"Archivos físicos de adjuntos eliminados: {deleted_files}")
        print(f"Archivos huérfanos eliminados: {orphans_cleaned}")
        return 0

    except Exception as e:
        db.rollback()
        print(f"ERROR CRÍTICO DURANTE EL RESET: {e}")
        return 1
    finally:
        db.close()


def main():
    parser = argparse.ArgumentParser(
        description="Reset de Private Vault preservando únicamente la cuenta de administrador."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        default=True,
        help="Modo simulación (por defecto). Solo imprime recuentos.",
    )
    parser.add_argument(
        "--execute",
        action="store_true",
        default=False,
        help="Ejecuta el reset real en la base de datos.",
    )
    parser.add_argument(
        "--confirm-admin",
        type=str,
        help="Nombre de usuario del administrador para confirmar ejecución.",
    )
    parser.add_argument(
        "--backup-path",
        type=str,
        help="Ruta al archivo o carpeta de backup verificado.",
    )
    parser.add_argument(
        "--wipe-events",
        action="store_true",
        default=False,
        help="Limpia también la tabla de eventos de auditoría (por defecto se conserva).",
    )
    parser.add_argument(
        "--db-path",
        type=str,
        default=None,
        help="Ruta alternativa de base de datos SQLite.",
    )
    parser.add_argument(
        "--attachments-dir",
        type=str,
        default=None,
        help="Ruta alternativa de directorio de adjuntos.",
    )

    args = parser.parse_args()
    is_execute = args.execute
    ret = run_reset(
        execute=is_execute,
        confirm_admin=args.confirm_admin,
        backup_path=args.backup_path,
        wipe_events=args.wipe_events,
        db_override=args.db_path,
        attachments_override=args.attachments_dir,
    )
    sys.exit(ret)


if __name__ == "__main__":
    main()
