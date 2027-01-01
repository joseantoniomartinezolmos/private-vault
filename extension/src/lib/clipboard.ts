let clearTimer: ReturnType<typeof setTimeout> | null = null
let lastCopiedSecret: string | null = null

export const CLIPBOARD_CLEAR_MS = 30_000

export async function copySecretWithClear(secret: string): Promise<boolean> {
  if (!secret) return false
  try {
    await navigator.clipboard.writeText(secret)
    lastCopiedSecret = secret
    if (clearTimer) clearTimeout(clearTimer)
    clearTimer = setTimeout(() => {
      void clearClipboardIfOwned()
    }, CLIPBOARD_CLEAR_MS)
    return true
  } catch {
    return false
  }
}

export async function clearClipboardIfOwned(): Promise<void> {
  if (!lastCopiedSecret) return
  try {
    const current = await navigator.clipboard.readText().catch(() => null)
    if (current === null || current === lastCopiedSecret) {
      await navigator.clipboard.writeText('')
    }
  } catch {
    /* best effort */
  } finally {
    lastCopiedSecret = null
    if (clearTimer) {
      clearTimeout(clearTimer)
      clearTimer = null
    }
  }
}
