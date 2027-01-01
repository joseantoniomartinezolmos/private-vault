from __future__ import annotations

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


class User(Base):
    __tablename__ = "users"
    __table_args__ = (UniqueConstraint("username", name="uq_users_username"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False)

    # Auth verifier computed on client and hashed server-side with PBKDF2-HMAC-SHA256
    auth_salt_b64: Mapped[str] = mapped_column(String(64), nullable=False)
    auth_verifier_b64: Mapped[str] = mapped_column(String(256), nullable=False)
    kdf_params_json: Mapped[str] = mapped_column(String(512), nullable=False)

    wrapped_vault_key_b64: Mapped[str] = mapped_column(String(4096), nullable=False)
    wrapped_vault_key_nonce_b64: Mapped[str] = mapped_column(String(256), nullable=False)

    totp_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    totp_secret_encrypted: Mapped[str | None] = mapped_column(String(512), nullable=True)
    totp_backup_codes_json: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    totp_last_used_timestep: Mapped[int | None] = mapped_column(Integer, nullable=True)

    recovery_wrapped_vault_key_b64: Mapped[str | None] = mapped_column(String(256), nullable=True)
    recovery_wrapped_nonce_b64: Mapped[str | None] = mapped_column(String(64), nullable=True)
    recovery_verifier_b64: Mapped[str | None] = mapped_column(String(64), nullable=True)
    recovery_kit_created_at: Mapped[str | None] = mapped_column(DateTime(timezone=True), nullable=True)

    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    vault_revision: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[str] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    vault: Mapped["VaultBlob"] = relationship(back_populates="user", uselist=False, cascade="all, delete")
    vault_records: Mapped[list["VaultRecord"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    trusted_devices: Mapped[list["TrustedDevice"]] = relationship(
        "TrustedDevice", back_populates="user", cascade="all, delete-orphan"
    )


class VaultRecord(Base):
    """Registro individual cifrado (v2). Un registro opaco por entrada o carpeta."""

    __tablename__ = "vault_records"
    __table_args__ = (
        Index("ix_vault_records_user_revision", "user_id", "revision"),
        Index("ix_vault_records_user_revision_id", "user_id", "revision", "id"),
        Index("ix_vault_records_user_deleted", "user_id", "deleted"),
    )

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    id: Mapped[str] = mapped_column(String(36), primary_key=True)  # UUID v4 generado por el cliente

    ciphertext_b64: Mapped[str] = mapped_column(Text, nullable=False, default="")
    nonce_b64: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    enc_v: Mapped[int] = mapped_column(Integer, nullable=False, default=2)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    revision: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    deleted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    updated_at: Mapped[str] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    user: Mapped[User] = relationship(back_populates="vault_records")


class VaultRecordVersion(Base):
    """Historial de versiones de cada registro del vault."""

    __tablename__ = "vault_record_versions"
    __table_args__ = (
        ForeignKeyConstraint(
            ["user_id", "record_id"],
            ["vault_records.user_id", "vault_records.id"],
            ondelete="CASCADE",
            name="fk_vault_record_versions_record",
        ),
        Index("ix_vault_record_versions_user_record", "user_id", "record_id"),
        Index("ix_vault_record_versions_user_record_ver", "user_id", "record_id", "version"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    record_id: Mapped[str] = mapped_column(String(36), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    ciphertext_b64: Mapped[str] = mapped_column(Text, nullable=False)
    nonce_b64: Mapped[str] = mapped_column(String(64), nullable=False)
    enc_v: Mapped[int] = mapped_column(Integer, nullable=False, default=2)
    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())


class VaultBlob(Base):
    __tablename__ = "vault_blobs"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)

    vault_ciphertext_b64: Mapped[str] = mapped_column(String(2_000_000), nullable=False, default="")
    vault_nonce_b64: Mapped[str] = mapped_column(String(256), nullable=False, default="")
    vault_version: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    updated_at: Mapped[str] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    user: Mapped[User] = relationship(back_populates="vault")


class VaultSnapshot(Base):
    """Historial de las últimas 5 versiones del vault (v1 heredado)."""

    __tablename__ = "vault_snapshots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    vault_version: Mapped[int] = mapped_column(Integer, nullable=False)
    vault_ciphertext_b64: Mapped[str] = mapped_column(String(2_000_000), nullable=False)
    vault_nonce_b64: Mapped[str] = mapped_column(String(256), nullable=False)
    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Session(Base):
    __tablename__ = "sessions"
    __table_args__ = (
        Index("ix_sessions_user_seen", "user_id", "last_seen_at"),
        Index("ix_sessions_created_at", "created_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(String(128), nullable=False, unique=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_seen_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SecurityEvent(Base):
    __tablename__ = "security_events"
    __table_args__ = (Index("ix_security_events_user_created", "username", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    ip_address: Mapped[str | None] = mapped_column(String(64), nullable=True)
    success: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    detail: Mapped[str | None] = mapped_column(String(256), nullable=True)
    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)


class Attachment(Base):
    """Archivo adjunto cifrado. El servidor solo almacena bytes cifrados; nunca ve
    el nombre de archivo real, tipo MIME, ni contenido."""

    __tablename__ = "attachments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)  # UUID generado en cliente
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    file_path: Mapped[str] = mapped_column(String(512), nullable=False)  # ruta relativa en disco
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    nonce_b64: Mapped[str] = mapped_column(String(256), nullable=False)
    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())


class UserKeypair(Base):
    """Par de claves X25519 por usuario, usado únicamente para Acceso de Emergencia."""

    __tablename__ = "user_keypairs"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    public_key_b64: Mapped[str] = mapped_column(String(128), nullable=False)
    encrypted_private_key_b64: Mapped[str] = mapped_column(String(256), nullable=False)
    encrypted_private_key_nonce_b64: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())


class EmergencyAccessGrant(Base):
    """Relación de acceso de emergencia: grantor da acceso a grantee."""

    __tablename__ = "emergency_access_grants"
    __table_args__ = (UniqueConstraint("grantor_id", "grantee_id", name="uq_emergency_pair"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    grantor_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    grantee_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    sealed_vault_key_b64: Mapped[str] = mapped_column(String(512), nullable=False)
    wait_days: Mapped[int] = mapped_column(Integer, nullable=False, default=7)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active")
    requested_at: Mapped[str | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decided_at: Mapped[str | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())


class TrustedDevice(Base):
    __tablename__ = "trusted_devices"
    __table_args__ = (UniqueConstraint("user_id", "device_id", name="uq_trusted_devices_user_device"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    device_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    device_name: Mapped[str] = mapped_column(String(128), nullable=False)
    browser: Mapped[str] = mapped_column(String(64), nullable=False)
    os: Mapped[str] = mapped_column(String(64), nullable=False)
    ip_address: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_used_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    user: Mapped[User] = relationship(back_populates="trusted_devices")


class ErrorReport(Base):
    __tablename__ = "error_reports"
    __table_args__ = (Index("ix_error_reports_created_at", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(256), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    attachments_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SupportRequest(Base):
    __tablename__ = "support_requests"
    __table_args__ = (Index("ix_support_requests_created_at", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), nullable=False)
    request_type: Mapped[str] = mapped_column(String(64), nullable=False, default="asistencia")
    message: Mapped[str] = mapped_column(Text, nullable=False)
    contact_info: Mapped[str | None] = mapped_column(String(256), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending")
    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())


class InviteCode(Base):
    """Códigos de invitación de un solo uso para alta privada de familiares y amigos."""

    __tablename__ = "invite_codes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    code_prefix: Mapped[str] = mapped_column(String(16), nullable=False)
    label: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    used_by_username: Mapped[str | None] = mapped_column(String(64), nullable=True)
    expires_at: Mapped[str | None] = mapped_column(DateTime(timezone=True), nullable=True)
    used_at: Mapped[str | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[str] = mapped_column(DateTime(timezone=True), server_default=func.now())
