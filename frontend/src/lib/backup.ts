import type { KdfParams } from './crypto'
import { saveOrDownloadFile } from './saveFile'

export type VaultBackupV1 = {
  format: 'private-vault-backup-v1'
  exported_at: string
  username: string
  auth_salt_b64: string
  kdf_params: KdfParams
  wrapped_vault_key_b64: string
  wrapped_vault_key_nonce_b64: string
  vault_ciphertext_b64: string
  vault_nonce_b64: string
  vault_version: number
}

export type VaultBackupRecord = {
  id: string
  version: number
  enc_v: number
  ciphertext_b64: string
  nonce_b64: string
}

export type VaultBackupV2 = {
  format: 'private-vault-backup-v2'
  exported_at: string
  username: string
  auth_salt_b64: string
  kdf_params: KdfParams
  wrapped_vault_key_b64: string
  wrapped_vault_key_nonce_b64: string
  vault_revision: number
  records: VaultBackupRecord[]
}

export type ParsedBackup = VaultBackupV1 | VaultBackupV2

export function buildBackup(payload: Omit<VaultBackupV1, 'format' | 'exported_at'>): VaultBackupV1 {
  return {
    format: 'private-vault-backup-v1',
    exported_at: new Date().toISOString(),
    ...payload,
  }
}

export function buildBackupV2(payload: Omit<VaultBackupV2, 'format' | 'exported_at'>): VaultBackupV2 {
  return {
    format: 'private-vault-backup-v2',
    exported_at: new Date().toISOString(),
    ...payload,
  }
}

export function downloadBackup(data: VaultBackupV1 | VaultBackupV2): void {
  const filename = `private-vault-backup-${data.username}-${data.exported_at.slice(0, 10)}.json`
  void saveOrDownloadFile(filename, JSON.stringify(data, null, 2), 'application/json')
}

export function parseBackupFile(text: string): ParsedBackup {
  const data = JSON.parse(text) as any
  if (data.format === 'private-vault-backup-v2') {
    if (!Array.isArray(data.records) || !data.wrapped_vault_key_b64) {
      throw new Error('Backup v2 incompleto')
    }
    return data as VaultBackupV2
  }
  if (data.format === 'private-vault-backup-v1') {
    if (!data.vault_ciphertext_b64 || !data.wrapped_vault_key_b64) {
      throw new Error('Backup v1 incompleto')
    }
    return data as VaultBackupV1
  }
  throw new Error('Formato de backup no reconocido')
}

export function downloadAdminBackup(data: any): void {
  const filename = `private-vault-admin-backup-${new Date().toISOString().slice(0, 10)}.json`
  void saveOrDownloadFile(filename, JSON.stringify(data, null, 2), 'application/json')
}
