from __future__ import annotations

from pydantic import BaseModel, Field


class RegisterStartIn(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    invite_code: str | None = Field(default=None, max_length=64)
    bootstrap_token: str | None = Field(default=None, max_length=128)


class RegistrationPolicyOut(BaseModel):
    mode: str  # "closed" | "invite" | "open"
    allow_self_register: bool
    requires_invite: bool
    admin_exists: bool


class RegisterStartOut(BaseModel):
    username: str
    auth_salt_b64: str
    kdf_params: dict


class AuthParamsOut(BaseModel):
    username: str
    auth_salt_b64: str
    kdf_params: dict


class RegisterFinishIn(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    auth_salt_b64: str
    auth_verifier_b64: str
    wrapped_vault_key_b64: str
    wrapped_vault_key_nonce_b64: str
    kdf_params: dict
    sealed_emergency_vault_key_b64: str | None = None
    invite_code: str | None = Field(default=None, max_length=64)
    bootstrap_token: str | None = Field(default=None, max_length=128)


class LoginIn(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    auth_verifier_b64: str


class MeOut(BaseModel):
    username: str
    is_admin: bool = False


class VerifyPasswordIn(BaseModel):
    auth_verifier_b64: str


# ─── Schemas v2 (Vault por registro) ──────────────────────────────────────────

class SyncRecordOut(BaseModel):
    id: str
    ciphertext_b64: str
    nonce_b64: str
    enc_v: int
    version: int
    revision: int
    deleted: bool
    updated_at: str | None = None


class SyncResponseOut(BaseModel):
    records: list[SyncRecordOut]
    current_revision: int
    has_more: bool
    next_cursor: str | None = None


class RecordPutIn(BaseModel):
    ciphertext_b64: str
    nonce_b64: str
    enc_v: int = 2
    base_version: int = Field(default=0, ge=0)


class RecordPutOut(BaseModel):
    id: str
    version: int
    revision: int
    updated_at: str | None = None


class BatchOperation(BaseModel):
    op: str  # "upsert" | "delete"
    id: str
    ciphertext_b64: str = ""
    nonce_b64: str = ""
    enc_v: int = 2
    base_version: int = Field(default=0, ge=0)


class BatchPutIn(BaseModel):
    operations: list[BatchOperation]


class BatchPutOut(BaseModel):
    success: bool
    applied: int
    current_revision: int
    versions: dict[str, int] = Field(default_factory=dict)


class RecordVersionOut(BaseModel):
    version: int
    ciphertext_b64: str
    nonce_b64: str
    enc_v: int
    created_at: str | None = None


class ChangePasswordIn(BaseModel):
    current_auth_verifier_b64: str
    auth_salt_b64: str
    auth_verifier_b64: str
    wrapped_vault_key_b64: str
    wrapped_vault_key_nonce_b64: str
    kdf_params: dict


class RegisterTrustedDeviceIn(BaseModel):
    device_id: str = Field(min_length=8, max_length=64)
    device_name: str = Field(min_length=1, max_length=128)


class VerifyTrustedDeviceIn(BaseModel):
    device_id: str = Field(min_length=8, max_length=64)


class SecurityStatusOut(BaseModel):
    username: str
    session_active: bool
    active_sessions: int
    vault_version: int = 0
    vault_revision: int = 0
    vault_updated_at: str | None = None


class VaultKeyOut(BaseModel):
    wrapped_vault_key_b64: str
    wrapped_vault_key_nonce_b64: str
    vault_revision: int


class SessionInfoOut(BaseModel):
    session_id_prefix: str
    created_at: str
    last_seen_at: str
    is_current: bool


class TotpSetupOut(BaseModel):
    qr_data_url: str
    secret: str


class TotpVerifyIn(BaseModel):
    code: str


class TotpBackupCodesOut(BaseModel):
    backup_codes: list[str]


class TotpStatusOut(BaseModel):
    totp_enabled: bool


class LoginTotpIn(BaseModel):
    totp_code: str
    session_token: str


class AttachmentUploadOut(BaseModel):
    id: str
    ok: bool


class KeypairUploadIn(BaseModel):
    public_key_b64: str
    encrypted_private_key_b64: str
    encrypted_private_key_nonce_b64: str


class KeypairOut(BaseModel):
    public_key_b64: str
    encrypted_private_key_b64: str
    encrypted_private_key_nonce_b64: str


class EmergencyGrantIn(BaseModel):
    grantee_username: str
    sealed_vault_key_b64: str
    wait_days: int = Field(ge=0, le=90, default=7)


class EmergencyGrantOut(BaseModel):
    id: int
    grantee_username: str
    wait_days: int
    status: str


class EmergencyReceivedOut(BaseModel):
    id: int
    grantor_user_id: int | None = None
    grantor_username: str
    grantor_public_key_b64: str
    wait_days: int
    status: str
    requested_at: str | None
    available_at: str | None


class RecoveryKitSetupIn(BaseModel):
    recovery_wrapped_vault_key_b64: str
    recovery_wrapped_nonce_b64: str
    recovery_verifier_b64: str


class RecoveryVerifyIn(BaseModel):
    username: str
    recovery_verifier_b64: str


class RecoveryVerifyOut(BaseModel):
    recovery_session_token: str
    recovery_wrapped_vault_key_b64: str
    recovery_wrapped_nonce_b64: str


class RecoveryFinalizeIn(BaseModel):
    recovery_session_token: str
    new_auth_verifier_b64: str
    new_wrapped_vault_key_b64: str
    new_vault_key_iv_b64: str
    new_vault_key_salt_b64: str
    kdf_params: dict | None = None


class ForgotPasswordIn(BaseModel):
    username: str = Field(min_length=3, max_length=64)


class AdminBackupRecordIn(BaseModel):
    id: str
    ciphertext_b64: str
    nonce_b64: str
    enc_v: int = 2
    version: int = 1
    revision: int = 1
    deleted: bool = False
    updated_at: str | None = None


class AdminBackupRecordVersionIn(BaseModel):
    record_id: str
    version: int
    ciphertext_b64: str
    nonce_b64: str
    enc_v: int = 2
    created_at: str | None = None


class AdminBackupAttachmentIn(BaseModel):
    id: str
    file_path: str
    size_bytes: int
    nonce_b64: str
    created_at: str | None = None


class AdminBackupKeypairIn(BaseModel):
    public_key_b64: str
    encrypted_private_key_b64: str
    encrypted_private_key_nonce_b64: str
    created_at: str | None = None


class AdminBackupTrustedDeviceIn(BaseModel):
    device_id: str
    device_name: str
    browser: str
    os: str
    ip_address: str | None = None
    created_at: str | None = None
    last_used_at: str | None = None


class AdminBackupEmergencyGrantIn(BaseModel):
    grantor_id: int
    grantee_id: int
    sealed_vault_key_b64: str
    wait_days: int = 7
    status: str = "active"
    requested_at: str | None = None
    decided_at: str | None = None
    created_at: str | None = None


class AdminBackupUserIn(BaseModel):
    id: int
    username: str
    auth_salt_b64: str
    auth_verifier_b64: str
    kdf_params_json: str
    wrapped_vault_key_b64: str
    wrapped_vault_key_nonce_b64: str
    totp_enabled: bool = False
    totp_secret_encrypted: str | None = None
    totp_backup_codes_json: str | None = None
    totp_last_used_timestep: int | None = None
    recovery_wrapped_vault_key_b64: str | None = None
    recovery_wrapped_nonce_b64: str | None = None
    recovery_verifier_b64: str | None = None
    recovery_kit_created_at: str | None = None
    is_admin: bool = False
    vault_revision: int = 0
    created_at: str | None = None
    updated_at: str | None = None
    vault_records: list[AdminBackupRecordIn] = []
    vault_record_versions: list[AdminBackupRecordVersionIn] = []
    attachments: list[AdminBackupAttachmentIn] = []
    keypair: AdminBackupKeypairIn | None = None
    trusted_devices: list[AdminBackupTrustedDeviceIn] = []


class AdminBackupVaultBlobIn(BaseModel):
    user_id: int
    vault_ciphertext_b64: str
    vault_nonce_b64: str
    vault_version: int


class AdminBackupImportIn(BaseModel):
    is_admin_backup: bool
    users: list[AdminBackupUserIn]
    vault_blobs: list[AdminBackupVaultBlobIn] = []
    emergency_access_grants: list[AdminBackupEmergencyGrantIn] | None = None


class ErrorReportAttachmentIn(BaseModel):
    filename: str = Field(min_length=1, max_length=200)
    mime_type: str = Field(min_length=1, max_length=100)
    data_b64: str = Field(min_length=1, max_length=2_100_000)


class ErrorReportIn(BaseModel):
    sender_name: str | None = Field(default=None, max_length=200)
    title: str = Field(min_length=3, max_length=256)
    description: str = Field(min_length=5, max_length=10000)
    attachments: list[ErrorReportAttachmentIn] | None = Field(default=None, max_length=3)


class SupportRequestIn(BaseModel):
    username: str = Field(min_length=1, max_length=200)
    request_type: str = Field(default="asistencia", min_length=1, max_length=64)
    message: str = Field(min_length=5, max_length=10000)
    contact_info: str | None = Field(default=None, max_length=256)


class InviteCreateIn(BaseModel):
    label: str | None = Field(default=None, max_length=128)
    expires_hours: int = Field(default=72, ge=1, le=24 * 90)


class InviteOut(BaseModel):
    id: int
    code_prefix: str
    label: str | None = None
    used_by_username: str | None = None
    expires_at: str | None = None
    used_at: str | None = None
    created_at: str | None = None
    code: str | None = None
