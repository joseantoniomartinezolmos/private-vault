import { StoredAccount } from './types'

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

async function handleResponseError(res: Response) {
  const text = await res.text()
  let detail = text
  try {
    const body = JSON.parse(text)
    if (typeof body.detail === 'string') detail = body.detail
    else if (typeof body.detail?.error === 'string') detail = body.detail.error
  } catch {
    /* keep text */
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
  if (res.status === 404 && detail === 'User not found') {
    throw new Error('Usuario no encontrado.')
  }
  if (res.status === 429) {
    throw new Error('Demasiados intentos. Espera un minuto.')
  }
  throw new Error(detail || `${res.status} ${res.statusText}`)
}

function sessionHeaders(account: StoredAccount, contentType = false): Record<string, string> {
  const headers: Record<string, string> = {
    'X-PV-Session': account.sessionId,
    Authorization: `Bearer ${account.sessionId}`,
  }
  if (contentType) headers['content-type'] = 'application/json'
  return headers
}

export async function getAuthParams(backendUrl: string, username: string) {
  const res = await fetch(`${backendUrl}/api/auth/params/${encodeURIComponent(username)}`)
  if (!res.ok) await handleResponseError(res)
  return res.json()
}

export async function login(backendUrl: string, username: string, authVerifierB64: string) {
  const res = await fetch(`${backendUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, auth_verifier_b64: authVerifierB64 }),
  })
  if (!res.ok) await handleResponseError(res)
  return res.json()
}

export async function loginTotp(backendUrl: string, preAuthToken: string, totpCode: string) {
  const res = await fetch(`${backendUrl}/api/auth/login/totp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ session_token: preAuthToken, totp_code: totpCode }),
  })
  if (!res.ok) await handleResponseError(res)
  return res.json()
}

export async function logout(account: StoredAccount) {
  const res = await fetch(`${account.backendUrl}/api/auth/logout`, {
    method: 'POST',
    headers: sessionHeaders(account, true),
    body: JSON.stringify({}),
  })
  if (!res.ok) await handleResponseError(res)
  return res.json()
}

export async function v2GetVaultKey(account: StoredAccount): Promise<{
  wrapped_vault_key_b64: string
  wrapped_vault_key_nonce_b64: string
  vault_revision: number
  kdf_params: { algorithm: 'argon2id'; opslimit: number; memlimit_kib: number; output_len: number }
}> {
  const res = await fetch(`${account.backendUrl}/api/v2/vault-key`, {
    headers: sessionHeaders(account),
  })
  if (!res.ok) await handleResponseError(res)
  return res.json()
}

export async function v2Sync(account: StoredAccount, cursor?: string): Promise<SyncResponse> {
  const qs = cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''
  const res = await fetch(`${account.backendUrl}/api/v2/sync${qs}`, {
    headers: sessionHeaders(account),
  })
  if (!res.ok) await handleResponseError(res)
  return res.json()
}

export async function v2PutRecord(
  account: StoredAccount,
  recordId: string,
  payload: {
    ciphertext_b64: string
    nonce_b64: string
    enc_v: number
    base_version: number
  },
): Promise<{ ok: boolean; id: string; version: number; revision: number; updated_at: string }> {
  const res = await fetch(`${account.backendUrl}/api/v2/records/${encodeURIComponent(recordId)}`, {
    method: 'PUT',
    headers: sessionHeaders(account, true),
    body: JSON.stringify(payload),
  })
  if (!res.ok) await handleResponseError(res)
  return res.json()
}

export async function getSecurityStatus(account: StoredAccount) {
  const res = await fetch(`${account.backendUrl}/api/security/status`, {
    headers: sessionHeaders(account),
  })
  if (!res.ok) await handleResponseError(res)
  return res.json() as Promise<{
    username: string
    session_active: boolean
    active_sessions: number
    vault_version: number
    vault_updated_at: string | null
  }>
}

export async function checkSession(account: StoredAccount): Promise<boolean> {
  try {
    await getSecurityStatus(account)
    return true
  } catch {
    return false
  }
}
