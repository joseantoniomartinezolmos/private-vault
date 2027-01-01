import { getApiBaseUrl } from './apiBase'

const CSRF_COOKIE = 'pv_csrf'

let csrfToken: string | null = null

function apiBase(): string {
  return getApiBaseUrl()
}

export function getCsrfToken(): string | null {
  return csrfToken
}

export function setCsrfToken(token: string): void {
  csrfToken = token
}

export function clearCsrf(): void {
  csrfToken = null
}

/** Lee el token de la cookie pv_csrf (no HttpOnly; el servidor la pone en login/registro). */
export function syncCsrfFromCookie(): boolean {
  if (typeof document === 'undefined') return false
  const parts = document.cookie.split(';')
  for (const part of parts) {
    const [name, ...rest] = part.trim().split('=')
    if (name === CSRF_COOKIE) {
      const value = rest.join('=')
      if (value) {
        csrfToken = decodeURIComponent(value)
        return true
      }
    }
  }
  return false
}

export async function ensureCsrf(): Promise<string> {
  if (csrfToken) return csrfToken
  if (syncCsrfFromCookie()) return csrfToken!

  try {
    const res = await fetch(`${apiBase()}/api/auth/csrf`, { credentials: 'include' })
    if (!res.ok) {
      throw new Error(
        `No se pudo obtener token CSRF (${res.status}). Comprueba que el backend esté en marcha (puerto 8000).`,
      )
    }
    const body = (await res.json()) as { csrf_token: string }
    csrfToken = body.csrf_token
    return csrfToken
  } catch (e) {
    if (e instanceof Error && e.message.includes('CSRF')) throw e
    throw new Error(
      'No se pudo conectar con el servidor. Comprueba tu conexión o verifica que el backend esté activo.',
    )
  }
}

/** Tras login/registro: usa cookie o cuerpo de respuesta; no lanza si ya hay token. */
export function refreshCsrfAfterAuth(tokenFromResponse?: string): void {
  clearCsrf()
  if (tokenFromResponse) {
    csrfToken = tokenFromResponse
    return
  }
  syncCsrfFromCookie()
}
