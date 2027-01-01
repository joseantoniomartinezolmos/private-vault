"""Backup en caliente seguro (WAL-safe) de SQLite + adjuntos cifrados de Private Vault.

Uso típico en servidor Linux (con cron o manual):
  docker exec pv-backend python -m scripts.backup_server --output-dir /data/backups --keep 14
  # o localmente:
  python -m scripts.backup_server --db-path data/pv.sqlite --attachments-dir data/attachments --output-dir backups
"""
from __future__ import annotations

import argparse
import os
import sqlite3
import sys
import tarfile
import tempfile
from datetime import datetime, timezone
from pathlib import Path

_backend_root = Path(__file__).resolve().parents[1]
if str(_backend_root) not in sys.path:
    sys.path.insert(0, str(_backend_root))

from app.config import settings


def create_server_backup(
    db_path: Path,
    attachments_dir: Path,
    output_dir: Path,
    keep: int = 14,
) -> Path:
    """Crea un archivo .tar.gz consistente usando sqlite3.Connection.backup() en caliente."""
    if not db_path.exists():
        raise FileNotFoundError(f"Base de datos no encontrada: {db_path}")

    output_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    archive_path = output_dir / f"pv-backup-{stamp}.tar.gz"

    with tempfile.TemporaryDirectory(prefix="pv-backup-") as tmp_dir_str:
        tmp_db = Path(tmp_dir_str) / "pv.sqlite"
        src = sqlite3.connect(str(db_path), timeout=30)
        dst = sqlite3.connect(str(tmp_db))
        try:
            src.backup(dst)
            dst.execute("PRAGMA integrity_check")
            check = dst.execute("PRAGMA quick_check").fetchone()
            if not check or check[0] != "ok":
                raise RuntimeError(f"Verificación de integridad SQLite fallida: {check}")
        finally:
            dst.close()
            src.close()

        with tarfile.open(archive_path, "w:gz") as tar:
            tar.add(tmp_db, arcname="pv.sqlite")
            if attachments_dir.exists() and attachments_dir.is_dir():
                tar.add(attachments_dir, arcname="attachments")

    # Rotación de copias antiguas si keep > 0
    if keep > 0:
        archives = sorted(output_dir.glob("pv-backup-*.tar.gz"), reverse=True)
        for old in archives[keep:]:
            try:
                old.unlink()
            except OSError:
                pass

    return archive_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Backup en caliente WAL-safe de Private Vault.")
    parser.add_argument("--db-path", type=str, default=None, help="Ruta a pv.sqlite")
    parser.add_argument("--attachments-dir", type=str, default=None, help="Ruta a attachments/")
    parser.add_argument("--output-dir", type=str, required=True, help="Directorio destino de copias .tar.gz")
    parser.add_argument("--keep", type=int, default=14, help="Número de copias recientes a conservar (0 = sin límite)")
    args = parser.parse_args()

    db_path = Path(args.db_path).resolve() if args.db_path else settings.resolved_db_path
    if args.attachments_dir:
        att_dir = Path(args.attachments_dir).resolve()
    else:
        raw_att = Path(settings.attachments_dir)
        att_dir = raw_att.resolve() if raw_att.is_absolute() else (_backend_root.parent / raw_att).resolve()

    out_dir = Path(args.output_dir).resolve()
    archive = create_server_backup(db_path, att_dir, out_dir, keep=args.keep)
    size_kb = archive.stat().st_size / 1024
    print(f"Backup creado y verificado: {archive} ({size_kb:.1f} KiB)")


if __name__ == "__main__":
    main()
