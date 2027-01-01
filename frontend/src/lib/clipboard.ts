/**
 * clipboard.ts — Copia texto al portapapeles y lo limpia automáticamente a los 30 segundos.
 * Si el documento perdió foco cuando vence el temporizador, vuelve a limpiar al recuperar visibilidad/foco.
 */

const CLIPBOARD_CLEAR_DELAY_MS = 30_000
let clearTimer: ReturnType<typeof setTimeout> | null = null
let lastCopiedSecret: string | null = null
let clearDeadline = 0
let pendingFocusClear = false
let focusHookInstalled = false

export interface CopyResult {
  ok: boolean
  clearsInMs: number
}

function installFocusClearHook(): void {
  if (focusHookInstalled || typeof window === 'undefined') return
  focusHookInstalled = true
  const onResume = () => {
    if (pendingFocusClear && Date.now() >= clearDeadline) {
      void clearClipboardIfOwned()
    }
  }
  window.addEventListener('focus', onResume)
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') onResume()
    })
  }
}

export async function clearClipboardIfOwned(): Promise<void> {
  if (clearTimer) {
    clearTimeout(clearTimer)
    clearTimer = null
  }
  const secretToMatch = lastCopiedSecret
  if (!secretToMatch) {
    pendingFocusClear = false
    return
  }

  try {
    const current = await navigator.clipboard.readText().catch(() => null)
    if (current === null || current === secretToMatch) {
      await navigator.clipboard.writeText('')
    }
    lastCopiedSecret = null
    pendingFocusClear = false
  } catch {
    // El documento no tenía foco (p.ej. usuario pegando en otra app): reintentar al volver
    pendingFocusClear = true
    installFocusClearHook()
  }
}

export async function copySecret(text: string): Promise<CopyResult> {
  if (clearTimer) {
    clearTimeout(clearTimer)
    clearTimer = null
  }

  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.focus()
    ta.select()
    document.execCommand('copy')
    document.body.removeChild(ta)
  }

  lastCopiedSecret = text
  clearDeadline = Date.now() + CLIPBOARD_CLEAR_DELAY_MS
  pendingFocusClear = false
  installFocusClearHook()

  clearTimer = setTimeout(() => {
    void clearClipboardIfOwned()
  }, CLIPBOARD_CLEAR_DELAY_MS)

  return { ok: true, clearsInMs: CLIPBOARD_CLEAR_DELAY_MS }
}
