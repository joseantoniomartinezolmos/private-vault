import type { KdfParams } from './crypto'
import { ensureCsrf, getCsrfToken, clearCsrf, refreshCsrfAfterAuth } from './csrf'
import { getApiBaseUrl, isNativeRuntime, setCustomApiBaseUrl, DEFAULT_NATIVE_SERVER_URL } from './apiBase'

export { getApiBaseUrl, isNativeRuntime, setCustomApiBaseUrl, DEFAULT_NATIVE_SERVER_URL }

function getApiBase(): string {
  return getApiBaseUrl()
}

export class VersionConflictError extends Error {
  currentRecord: SyncRecord
  constructor(msg: string, currentRecord: SyncRecord) {
    super(msg)
    this.name = 'VersionConflictError'
    this.currentRecord = currentRecord
  }
}

export type SyncRecord = {
  id: string
  version: number
  revision: number
  deleted: boolean
  ciphertext_b64: string
  nonce_b64: string
  enc_v: number
  updated_at: string
}

export type SyncResponse = {
  records: SyncRecord[]
  next_cursor: string | null
  has_more: boolean
  current_revision: number
}

export type RecordPutIn = {
  ciphertext_b64: string
  nonce_b64: string
  enc_v: number
  base_version: number
}

export type RecordPutOut = {
  ok: boolean
  id: string
  version: number
  revision: number
  updated_at: string
}

export type BatchOperation = {
  op: 'upsert' | 'delete'
  id: string
  base_version: number
  ciphertext_b64?: string
  nonce_b64?: string
  enc_v?: number
}

export type BatchPutIn = {
  operations: BatchOperation[]
}

export type BatchPutOut = {
  success: boolean
  applied: number
  current_revision: number
  versions?: Record<string, number>
}

export type RecordVersionOut = {
  version: number
  ciphertext_b64: string
  nonce_b64: string
  enc_v: number
  created_at: string
}

let _memorySessionId: string | null = null

export function setSessionId(id: string | null): void {
  // En navegadores web confiamos en la cookie HttpOnly (no exponemos session_id en sessionStorage ante XSS).
  // Solo persistimos session_id en clientes nativos (Tauri / Capacitor) que envían Authorization/X-PV-Session.
  if (!isNativeRuntime()) {
    _memorySessionId = null
    try { sessionStorage.removeItem('pv_session_id') } catch {}
    return
  }
  _memorySessionId = id
  if (id) {
    try { sessionStorage.setItem('pv_session_id', id) } catch {}
  } else {
    try { sessionStorage.removeItem('pv_session_id') } catch {}
  }
}

export function getSessionId(): string | null {
  if (!isNativeRuntime()) return null
  if (_memorySessionId) return _memorySessionId
  try {
    const saved = sessionStorage.getItem('pv_session_id')
    if (saved) {
      _memorySessionId = saved
      return saved
    }
  } catch {}
  return null
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const method = init?.method ?? 'GET'
  const needsCsrf = ['POST', 'PUT', 'DELETE', 'PATCH'].includes(method.toUpperCase())
  const exempt = [
    '/api/auth/register/start',
    '/api/auth/register/finish',
    '/api/auth/login',
    '/api/auth/login/totp',
    '/api/auth/recovery/verify',
    '/api/auth/recovery/finalize',
    '/api/auth/forgot-password',
    '/api/support/request',
  ]
  const sid = getSessionId()
  if (needsCsrf && !exempt.includes(path) && !sid) {
    await ensureCsrf()
  }

  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...(init?.headers as Record<string, string> | undefined),
  }
  const token = getCsrfToken()
  if (token && needsCsrf && !exempt.includes(path) && !sid) {
    headers['X-PV-CSRF'] = token
  }

  if (sid) {
    headers['X-PV-Session'] = sid
    headers['Authorization'] = `Bearer ${sid}`
  }

  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    credentials: 'include',
    headers,
  })
  if (!res.ok) {
    const text = await res.text()
    let detail = text.trim()

    if (res.status === 502) {
      throw new Error('Error 502 (Bad Gateway): el backend no está disponible o todavía se está iniciando. Comprueba que la API esté activa.')
    }
    if (res.status === 503) {
      throw new Error('Error 503: servicio no disponible temporalmente. Comprueba los contenedores o el proceso del backend.')
    }
    if (res.status === 504) {
      throw new Error('Error 504: tiempo de espera agotado al conectar con el backend.')
    }

    // Si la respuesta es una página HTML (error 502/503/404 de Nginx/Cloudflare)
    if (detail.startsWith('<') || detail.includes('<!DOCTYPE') || detail.includes('<!doctype')) {
      if (res.status === 404) {
        throw new Error('Error 404: La ruta del servidor backend no existe.')
      }
      throw new Error(`Error de conexión con el servidor (${res.status} ${res.statusText}). Comprueba que el backend esté activo.`)
    }

    let parsedBody: Record<string, unknown> | null = null
    try {
      parsedBody = JSON.parse(text)
      if (typeof parsedBody?.detail === 'string') {
        detail = parsedBody.detail
      } else if (Array.isArray(parsedBody?.detail)) {
        const msgs = (parsedBody.detail as Array<{ loc?: unknown[]; msg?: string }>)
          .map((d) => {
            const field = Array.isArray(d.loc) ? String(d.loc[d.loc.length - 1] ?? '') : ''
            return field ? `${field}: ${d.msg ?? 'valor no válido'}` : d.msg ?? 'valor no válido'
          })
          .filter(Boolean)
        if (msgs.length > 0) detail = msgs.join(' · ')
      }
    } catch {
      /* respuesta no JSON */
    }

    if (res.status === 409) {
      const detailObj = parsedBody?.detail as Record<string, unknown> | undefined
      if (
        detailObj &&
        typeof detailObj === 'object' &&
        (detailObj.error === 'VERSION_CONFLICT' || detailObj.current_record)
      ) {
        throw new VersionConflictError('Conflicto de versión del registro', detailObj.current_record as SyncRecord)
      }
    }

    if (res.status === 404 && detail === 'User not found') {
      throw new Error('No existe ese usuario. Usa «Crear cuenta» o comprueba el nombre.')
    }
    if (res.status === 409 && detail === 'User already exists') {
      throw new Error('Ese usuario ya existe. Inicia sesión o elige otro nombre.')
    }
    if (res.status === 401 && detail === 'Invalid credentials') {
      throw new Error('Contraseña maestra incorrecta.')
    }
    if (
      res.status === 401 &&
      (detail === 'Not authenticated' || detail === 'Session expired' || detail === 'Invalid session')
    ) {
      throw new Error('Sesión expirada. Vuelve a iniciar sesión.')
    }
    if (res.status === 403 && detail === 'CSRF validation failed') {
      clearCsrf()
      throw new Error('Error de seguridad (CSRF). Recarga la página.')
    }
    if (res.status === 409 && detail.startsWith('Vault version conflict')) {
      throw new Error('Conflicto de versión del vault. Recarga y vuelve a guardar.')
    }
    if (res.status === 422) {
      if (detail === 'Invalid username format') {
        throw new Error('Nombre de usuario no válido (solo letras, números, . _ - , mínimo 3 caracteres).')
      }
      throw new Error(detail || 'Datos no válidos. Revisa los campos introducidos.')
    }
    if (res.status === 429) {
      throw new Error(detail || 'Demasiados intentos. Espera un momento.')
    }

    throw new Error(detail || `${res.status} ${res.statusText}`)
  }

  const rawText = await res.text()
  if (rawText.trim().startsWith('<') || rawText.includes('<!DOCTYPE') || rawText.includes('<!doctype')) {
    throw new Error('La respuesta del servidor no es válida (se recibió HTML en lugar de JSON). Comprueba la configuración de Nginx y del backend en el servidor.')
  }
  try {
    return JSON.parse(rawText) as T
  } catch {
    throw new Error('Error al procesar la respuesta del servidor (JSON no válido).')
  }
}

export { ensureCsrf, clearCsrf }

export type RegistrationPolicy = {
  mode: 'closed' | 'invite' | 'open' | string
  allow_self_register: boolean
  requires_invite: boolean
  admin_exists: boolean
}

export async function getRegistrationPolicy(): Promise<RegistrationPolicy> {
  return api('/api/auth/registration-policy')
}

export async function registerStart(
  username: string,
  inviteCode?: string,
): Promise<{
  username: string
  auth_salt_b64: string
  kdf_params: KdfParams
}> {
  return api('/api/auth/register/start', {
    method: 'POST',
    body: JSON.stringify({ username, invite_code: inviteCode || undefined }),
  })
}

export async function registerFinish(payload: {
  username: string
  auth_salt_b64: string
  auth_verifier_b64: string
  wrapped_vault_key_b64: string
  wrapped_vault_key_nonce_b64: string
  kdf_params: KdfParams
  invite_code?: string
  bootstrap_token?: string
}): Promise<{ ok: boolean }> {
  const r = await api<{ ok: boolean; csrf_token?: string; session_id?: string }>('/api/auth/register/finish', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  if (r.session_id) setSessionId(r.session_id)
  refreshCsrfAfterAuth(r.csrf_token)
  return r
}

export async function authParams(username: string): Promise<{
  username: string
  auth_salt_b64: string
  kdf_params: KdfParams
}> {
  return api(`/api/auth/params/${encodeURIComponent(username)}`)
}

export type LoginResult =
  | { ok: boolean; csrf_token?: string; session_id?: string }
  | { totp_required: true; pre_auth_token: string }

export async function login(username: string, auth_verifier_b64: string): Promise<LoginResult> {
  const r = await api<LoginResult>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, auth_verifier_b64 }),
  })
  if ('ok' in r && r.ok) {
    if (r.session_id) setSessionId(r.session_id)
    refreshCsrfAfterAuth(r.csrf_token)
  }
  return r
}

export async function loginTotp(sessionToken: string, totpCode: string): Promise<{ ok: boolean; csrf_token?: string; session_id?: string }> {
  const r = await api<{ ok: boolean; csrf_token?: string; session_id?: string }>('/api/auth/login/totp', {
    method: 'POST',
    body: JSON.stringify({ session_token: sessionToken, totp_code: totpCode }),
  })
  if (r.session_id) setSessionId(r.session_id)
  refreshCsrfAfterAuth(r.csrf_token)
  return r
}

export async function totpSetup(): Promise<{ qr_data_url: string; secret: string }> {
  return api('/api/auth/totp/setup', { method: 'POST', body: JSON.stringify({}) })
}

export async function totpVerify(code: string): Promise<{ backup_codes: string[] }> {
  return api('/api/auth/totp/verify', {
    method: 'POST',
    body: JSON.stringify({ code }),
  })
}

export async function totpDisable(code: string) {
  return api('/api/auth/totp/disable', {
    method: 'POST',
    body: JSON.stringify({ code }),
  })
}

export async function totpStatus(): Promise<{ totp_enabled: boolean }> {
  return api('/api/auth/totp/status')
}



export async function logout(): Promise<{ ok: boolean }> {
  const r = await api<{ ok: boolean }>('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) })
  clearCsrf()
  setSessionId(null)
  return r
}

export async function logoutAll(): Promise<{ ok: boolean }> {
  const r = await api<{ ok: boolean }>('/api/auth/logout-all', { method: 'POST', body: JSON.stringify({}) })
  clearCsrf()
  setSessionId(null)
  return r
}

export async function me(): Promise<{ username: string; is_admin: boolean }> {
  return api('/api/auth/me')
}

export async function verifyCurrentPassword(auth_verifier_b64: string): Promise<{ ok: boolean }> {
  return api('/api/auth/verify-password', { method: 'POST', body: JSON.stringify({ auth_verifier_b64 }) })
}

export async function changePassword(payload: {
  current_auth_verifier_b64: string
  auth_salt_b64: string
  auth_verifier_b64: string
  wrapped_vault_key_b64: string
  wrapped_vault_key_nonce_b64: string
  kdf_params: KdfParams
}): Promise<{ ok: boolean; csrf_token?: string; session_id?: string }> {
  const r = await api<{ ok: boolean; csrf_token?: string; session_id?: string }>('/api/auth/password', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
  if (r.session_id) setSessionId(r.session_id)
  refreshCsrfAfterAuth(r.csrf_token)
  return r
}

export type TrustedDeviceOut = {
  id: number
  device_id: string
  device_name: string
  browser: string
  os: string
  ip_address: string | null
  created_at: string
  last_used_at: string
}

export async function listTrustedDevices(): Promise<TrustedDeviceOut[]> {
  return api('/api/auth/trusted-devices')
}

export async function registerTrustedDevice(payload: { device_id: string; device_name: string }): Promise<{ ok: boolean }> {
  return api('/api/auth/trusted-devices', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function verifyTrustedDevice(deviceId: string): Promise<{ valid: boolean }> {
  return api('/api/auth/trusted-devices/verify', {
    method: 'POST',
    body: JSON.stringify({ device_id: deviceId }),
  })
}

export async function revokeTrustedDevice(deviceId: string): Promise<{ ok: boolean }> {
  return api(`/api/auth/trusted-devices/${encodeURIComponent(deviceId)}`, {
    method: 'DELETE',
  })
}

export async function getSecurityStatus(): Promise<{
  username: string
  session_active: boolean
  active_sessions: number
  vault_version: number
  vault_revision?: number
  vault_updated_at: string | null
}> {
  return api('/api/security/status')
}

// ── Vault v2 Endpoints ───────────────────────────────────────────────────────

export async function v2Sync(since: number = 0, cursor?: string): Promise<SyncResponse> {
  const query = new URLSearchParams()
  query.set('since', since.toString())
  if (cursor) query.set('cursor', cursor)
  return api(`/api/v2/sync?${query.toString()}`)
}

export async function v2PutRecord(recordId: string, payload: RecordPutIn): Promise<RecordPutOut> {
  return api(`/api/v2/records/${encodeURIComponent(recordId)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}

export async function v2Batch(payload: BatchPutIn): Promise<BatchPutOut> {
  return api('/api/v2/records/batch', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function v2DeleteRecord(
  recordId: string,
  baseVersion: number,
): Promise<{ ok: boolean; id: string; version: number; revision: number }> {
  return api(`/api/v2/records/${encodeURIComponent(recordId)}?base_version=${baseVersion}`, {
    method: 'DELETE',
  })
}

export async function v2RestoreRecord(
  recordId: string,
  version: number,
): Promise<{ id: string; version: number; revision: number; updated_at?: string }> {
  return api(`/api/v2/records/${encodeURIComponent(recordId)}/restore?version=${version}`, {
    method: 'POST',
  })
}

export async function v2GetRecordVersions(recordId: string): Promise<RecordVersionOut[]> {
  return api(`/api/v2/records/${encodeURIComponent(recordId)}/versions`)
}

export async function v2GetVaultKey(): Promise<{
  wrapped_vault_key_b64: string
  wrapped_vault_key_nonce_b64: string
  vault_revision: number
}> {
  return api('/api/v2/vault-key')
}

export type SecurityEvent = {
  event_type: string
  ip_address: string
  success: boolean
  created_at: string
  detail?: string | null
}

export async function getSecurityEvents(): Promise<SecurityEvent[]> {
  return api('/api/security/events')
}



// ── Archivos Adjuntos ────────────────────────────────────────────────────────

export async function uploadAttachment(blob: Blob, nonceB64: string): Promise<string> {
  await ensureCsrf()
  const form = new FormData()
  form.append('file', blob, 'attachment.bin')
  form.append('nonce_b64', nonceB64)
  const headers: Record<string, string> = {}
  const token = getCsrfToken()
  if (token) {
    headers['X-PV-CSRF'] = token
  }
  const sid = getSessionId()
  if (sid) {
    headers['X-PV-Session'] = sid
    headers['Authorization'] = `Bearer ${sid}`
  }
  const res = await fetch(`${getApiBase()}/api/attachments`, {
    method: 'POST',
    credentials: 'include',
    headers,
    body: form,
  })
  if (!res.ok) {
    let msg = 'Error al subir el adjunto'
    try {
      const errBody = (await res.json()) as { detail?: string }
      if (typeof errBody?.detail === 'string' && errBody.detail) msg = errBody.detail
    } catch {
      /* ignore */
    }
    throw new Error(msg)
  }
  const data = (await res.json()) as { id: string }
  return data.id
}

export async function downloadAttachment(id: string): Promise<{ bytes: Uint8Array; nonceB64: string }> {
  const headers: Record<string, string> = {}
  const sid = getSessionId()
  if (sid) {
    headers['X-PV-Session'] = sid
    headers['Authorization'] = `Bearer ${sid}`
  }
  const res = await fetch(`${getApiBase()}/api/attachments/${id}`, { credentials: 'include', headers })
  if (!res.ok) throw new Error('Error al descargar el adjunto')
  const nonceB64 = res.headers.get('X-PV-Nonce') ?? ''
  const buf = await res.arrayBuffer()
  return { bytes: new Uint8Array(buf), nonceB64 }
}

export async function deleteAttachment(id: string): Promise<void> {
  await ensureCsrf()
  const headers: Record<string, string> = {}
  const token = getCsrfToken()
  if (token) {
    headers['X-PV-CSRF'] = token
  }
  const sid = getSessionId()
  if (sid) {
    headers['X-PV-Session'] = sid
    headers['Authorization'] = `Bearer ${sid}`
  }
  const res = await fetch(`${getApiBase()}/api/attachments/${id}`, {
    method: 'DELETE',
    credentials: 'include',
    headers,
  })
  if (!res.ok) throw new Error('Error al eliminar el adjunto')
}

// ── Acceso de Emergencia ──────────────────────────────────────────────────────

export type KeypairUploadIn = {
  public_key_b64: string
  encrypted_private_key_b64: string
  encrypted_private_key_nonce_b64: string
}

export type KeypairOut = {
  public_key_b64: string
  encrypted_private_key_b64: string
  encrypted_private_key_nonce_b64: string
}

export type EmergencyGrantIn = {
  grantee_username: string
  sealed_vault_key_b64: string
  wait_days: number
}

export type EmergencyGrantOut = {
  id: number
  grantee_username: string
  wait_days: number
  status: string
}

export type EmergencyReceivedOut = {
  id: number
  grantor_user_id?: number
  grantor_username: string
  grantor_public_key_b64: string
  wait_days: number
  status: string
  requested_at: string | null
  available_at: string | null
}

export async function uploadKeypair(payload: KeypairUploadIn): Promise<{ ok: boolean }> {
  return api('/api/keypair', { method: 'PUT', body: JSON.stringify(payload) })
}

export async function getOwnKeypair(): Promise<KeypairOut> {
  return api('/api/keypair')
}

export async function getPublicKey(username: string): Promise<{ public_key_b64: string }> {
  return api(`/api/keypair/public/${encodeURIComponent(username)}`)
}

export async function createEmergencyGrant(payload: EmergencyGrantIn): Promise<EmergencyGrantOut> {
  return api('/api/emergency/grant', { method: 'POST', body: JSON.stringify(payload) })
}

export async function listGivenGrants(): Promise<EmergencyGrantOut[]> {
  return api('/api/emergency/given')
}

export async function listReceivedGrants(): Promise<EmergencyReceivedOut[]> {
  return api('/api/emergency/received')
}

export async function requestEmergencyAccess(grantId: number): Promise<{ ok: boolean }> {
  return api(`/api/emergency/${grantId}/request`, { method: 'POST', body: JSON.stringify({}) })
}

export async function approveEmergencyAccess(grantId: number): Promise<{ ok: boolean }> {
  return api(`/api/emergency/${grantId}/approve`, { method: 'POST', body: JSON.stringify({}) })
}

export async function denyEmergencyAccess(grantId: number): Promise<{ ok: boolean }> {
  return api(`/api/emergency/${grantId}/deny`, { method: 'POST', body: JSON.stringify({}) })
}

export async function revokeEmergencyAccess(grantId: number): Promise<{ ok: boolean }> {
  return api(`/api/emergency/${grantId}/revoke`, { method: 'POST', body: JSON.stringify({}) })
}

export async function getEmergencyVaultKey(grantId: number): Promise<{
  grantor_user_id?: number
  sealed_vault_key_b64: string
  grantor_username: string
}> {
  return api(`/api/emergency/${grantId}/vault-key`)
}

export async function getEmergencyReadonlyVault(
  grantId: number,
  offset = 0,
  limit = 2000,
): Promise<{
  records?: {
    id: string
    ciphertext_b64: string
    nonce_b64: string
    enc_v: number
    version: number
  }[]
  total?: number
  has_more?: boolean
  vault_ciphertext_b64?: string
  vault_nonce_b64?: string
  vault_version?: number
}> {
  return api(`/api/emergency/${grantId}/vault-readonly?offset=${offset}&limit=${limit}`)
}

export async function setupRecoveryKit(payload: {
  recovery_wrapped_vault_key_b64: string
  recovery_wrapped_nonce_b64: string
  recovery_verifier_b64: string
}): Promise<{ ok: boolean }> {
  return api('/api/auth/recovery-kit', { method: 'PUT', body: JSON.stringify(payload) })
}

export async function getRecoveryKitStatus(): Promise<{
  configured: boolean
  created_at: string | null
}> {
  return api('/api/auth/recovery-kit/status')
}

export async function verifyRecoveryCode(payload: {
  username: string
  recovery_verifier_b64: string
}): Promise<{
  recovery_session_token: string
  recovery_wrapped_vault_key_b64: string
  recovery_wrapped_nonce_b64: string
}> {
  return api('/api/auth/recovery/verify', { method: 'POST', body: JSON.stringify(payload) })
}

export async function finalizeRecovery(payload: {
  recovery_session_token: string
  new_auth_verifier_b64: string
  new_wrapped_vault_key_b64: string
  new_vault_key_iv_b64: string
  new_vault_key_salt_b64: string
  kdf_params?: KdfParams
}): Promise<{ ok: boolean }> {
  return api('/api/auth/recovery/finalize', { method: 'POST', body: JSON.stringify(payload) })
}

export type AdminUser = {
  id: number
  username: string
  is_admin: boolean
  totp_enabled?: boolean
  recovery_kit_configured?: boolean
  records_count?: number
  active_sessions?: number
  attachment_bytes_used?: number
  created_at: string
}

export async function getAdminUsers(): Promise<AdminUser[]> {
  return api('/api/admin/users')
}

export async function resetUserTotpAdmin(userId: number): Promise<{ ok: boolean }> {
  return api(`/api/admin/users/${userId}/reset-totp`, { method: 'POST', body: JSON.stringify({}) })
}

export type AdminInvite = {
  id: number
  code_prefix: string
  label: string | null
  used_by_username: string | null
  expires_at: string | null
  used_at: string | null
  created_at: string | null
  code?: string | null
}

export async function createInviteAdmin(payload: { label?: string; expires_hours?: number }): Promise<AdminInvite> {
  return api('/api/admin/invites', { method: 'POST', body: JSON.stringify(payload) })
}

export async function listInvitesAdmin(): Promise<AdminInvite[]> {
  return api('/api/admin/invites')
}

export async function revokeInviteAdmin(inviteId: number): Promise<{ ok: boolean }> {
  return api(`/api/admin/invites/${inviteId}`, { method: 'DELETE' })
}

export async function deleteUserAdmin(userId: number): Promise<{ ok: boolean }> {
  return api(`/api/admin/users/${userId}`, { method: 'DELETE' })
}

export async function logoutUserAdmin(userId: number): Promise<{ ok: boolean }> {
  return api(`/api/admin/users/${userId}/logout-all`, { method: 'POST', body: JSON.stringify({}) })
}

export async function createUserAdmin(payload: {
  username: string
  auth_salt_b64: string
  auth_verifier_b64: string
  wrapped_vault_key_b64: string
  wrapped_vault_key_nonce_b64: string
  kdf_params: KdfParams
  sealed_emergency_vault_key_b64?: string
}): Promise<{ ok: boolean }> {
  return api('/api/admin/users/create', { method: 'POST', body: JSON.stringify(payload) })
}

export async function adminSetRecoveryKit(
  userId: number,
  payload: {
    recovery_wrapped_vault_key_b64: string
    recovery_wrapped_nonce_b64: string
    recovery_verifier_b64: string
  }
): Promise<{ ok: boolean }> {
  return api(`/api/admin/users/${userId}/recovery-kit`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function deleteSelfAccount(): Promise<{ ok: boolean }> {
  return api('/api/users/me', { method: 'DELETE' })
}

export async function forgotPassword(username: string): Promise<{ ok: boolean }> {
  return api('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ username }) })
}

export async function getAdminBackup(): Promise<any> {
  return api('/api/admin/backup/export')
}

export async function importAdminBackup(payload: any): Promise<{ ok: boolean }> {
  return api('/api/admin/backup/import', { method: 'POST', body: JSON.stringify(payload) })
}

export async function getAdminSecurityEvents(): Promise<(SecurityEvent & { id: number; username: string })[]> {
  return api('/api/admin/security-events')
}

export type BugReportAttachment = {
  filename: string
  mime_type: string
  data_b64: string
}

export type BugReport = {
  id: number
  username: string
  title: string
  description: string
  attachments?: BugReportAttachment[]
  created_at: string
}

export async function submitBugReport(title: string, description: string, attachments: BugReportAttachment[]): Promise<{ ok: boolean }> {
  return api('/api/reports/bugs', { method: 'POST', body: JSON.stringify({ title, description, attachments }) })
}

export async function getAdminBugReports(): Promise<BugReport[]> {
  return api('/api/admin/reports/bugs')
}

export async function deleteBugReportAdmin(reportId: number): Promise<{ ok: boolean }> {
  return api(`/api/admin/reports/bugs/${reportId}`, { method: 'DELETE' })
}

export type SupportRequest = {
  id: number
  username: string
  request_type: string
  message: string
  contact_info?: string
  status: string
  created_at: string
}

export async function submitSupportRequest(payload: {
  username: string
  request_type?: string
  message: string
  contact_info?: string
}): Promise<{ ok: boolean; message: string }> {
  return api('/api/support/request', { method: 'POST', body: JSON.stringify(payload) })
}

export async function getAdminSupportRequests(): Promise<SupportRequest[]> {
  return api('/api/admin/support-requests')
}

export async function deleteAdminSupportRequest(requestId: number): Promise<{ ok: boolean }> {
  return api(`/api/admin/support-requests/${requestId}`, { method: 'DELETE' })
}
