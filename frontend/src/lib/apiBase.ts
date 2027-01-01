export const DEFAULT_NATIVE_SERVER_URL: string =
  (typeof import.meta !== 'undefined' &&
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_DEFAULT_SERVER_URL) ||
  ''

const STORAGE_KEY = 'pv_tauri_server_url'

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false
  return (
    typeof (window as unknown as { __TAURI__?: unknown }).__TAURI__ !== 'undefined' ||
    typeof (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ !== 'undefined'
  )
}

export function isCapacitorNativeRuntime(): boolean {
  if (typeof window === 'undefined') return false
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
  return typeof cap?.isNativePlatform === 'function' && cap.isNativePlatform()
}

export function isNativeRuntime(): boolean {
  return isTauriRuntime() || isCapacitorNativeRuntime()
}

export function hasConfiguredNativeServerUrl(): boolean {
  if (!isNativeRuntime()) return true
  try {
    return Boolean(localStorage.getItem(STORAGE_KEY)?.trim() || DEFAULT_NATIVE_SERVER_URL)
  } catch {
    return Boolean(DEFAULT_NATIVE_SERVER_URL)
  }
}

export function getApiBaseUrl(): string {
  if (!isNativeRuntime()) return ''
  try {
    const saved = localStorage.getItem(STORAGE_KEY)?.trim()
    return saved || DEFAULT_NATIVE_SERVER_URL
  } catch {
    return DEFAULT_NATIVE_SERVER_URL
  }
}

export function setCustomApiBaseUrl(url: string | null): string {
  if (!url || !url.trim()) {
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      /* ignore */
    }
    return isNativeRuntime() ? DEFAULT_NATIVE_SERVER_URL : ''
  }

  const trimmed = url.trim().replace(/\/+$/, '')
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error('URL de servidor no válida (debe empezar por https://)')
  }

  const isLocalHttp =
    parsed.protocol === 'http:' &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')

  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new Error('Solo se permiten servidores HTTPS (o localhost HTTP en desarrollo)')
  }

  const cleanOrigin = `${parsed.protocol}//${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}`
  try {
    localStorage.setItem(STORAGE_KEY, cleanOrigin)
  } catch {
    /* ignore */
  }
  return cleanOrigin
}
