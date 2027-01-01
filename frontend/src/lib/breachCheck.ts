async function sha1Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest('SHA-1', data)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
}

export type BreachCheckResult = {
  entryId: string
  count: number // 0 = no encontrado, N = número de veces visto en brechas
}

export type BreachScanSummary = {
  results: BreachCheckResult[]
  checkedCount: number
  failedCount: number
  errorMessage?: string
}

async function fetchPrefixRange(prefix: string): Promise<Map<string, number>> {
  const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
    headers: { 'Add-Padding': 'true' }, // mitiga ataques de tamaño de respuesta
  })
  if (!res.ok) {
    throw new Error(`Have I Been Pwned respondió con HTTP ${res.status}`)
  }
  const text = await res.text()
  const suffixMap = new Map<string, number>()
  for (const line of text.split('\n')) {
    const parts = line.trim().split(':')
    if (parts.length >= 2) {
      const count = parseInt(parts[1], 10)
      if (Number.isFinite(count) && count > 0) {
        suffixMap.set(parts[0].toUpperCase(), count)
      }
    }
  }
  return suffixMap
}

/**
 * Comprueba una lista de entradas contra HIBP usando K-Anonymity (solo prefijo SHA-1 de 5 chars),
 * deduplicando contraseñas idénticas y cacheando prefijos en memoria durante el escaneo.
 * Nunca silencia fallos de red: reporta checkedCount y failedCount con transparencia.
 */
export async function checkEntriesForBreaches(
  entries: { id: string; password: string }[],
  onProgress?: (done: number, total: number) => void,
): Promise<BreachScanSummary> {
  const entriesToCheck = entries.filter((e) => Boolean(e.password && e.password.trim()))
  if (entriesToCheck.length === 0) {
    return { results: [], checkedCount: 0, failedCount: 0 }
  }

  // Group entries by unique password to minimize SHA-1 + network calls
  const byPassword = new Map<string, string[]>()
  for (const e of entriesToCheck) {
    const list = byPassword.get(e.password) ?? []
    list.push(e.id)
    byPassword.set(e.password, list)
  }

  // Compute SHA-1 and group by 5-char prefix
  const byPrefix = new Map<string, Array<{ suffix: string; entryIds: string[] }>>()
  for (const [pw, entryIds] of byPassword.entries()) {
    const hash = await sha1Hex(pw)
    const prefix = hash.slice(0, 5)
    const suffix = hash.slice(5)
    const bucket = byPrefix.get(prefix) ?? []
    bucket.push({ suffix, entryIds })
    byPrefix.set(prefix, bucket)
  }

  const results: BreachCheckResult[] = []
  let checkedCount = 0
  let failedCount = 0
  let doneEntries = 0
  let firstError: string | undefined

  const prefixQueue = Array.from(byPrefix.entries())
  const CONCURRENCY = 4
  let cursor = 0

  async function worker() {
    while (cursor < prefixQueue.length) {
      const idx = cursor++
      const [prefix, items] = prefixQueue[idx]
      const batchEntryCount = items.reduce((acc, it) => acc + it.entryIds.length, 0)
      try {
        const suffixMap = await fetchPrefixRange(prefix)
        for (const item of items) {
          const count = suffixMap.get(item.suffix) ?? 0
          for (const entryId of item.entryIds) {
            results.push({ entryId, count })
            checkedCount++
          }
        }
      } catch (err) {
        failedCount += batchEntryCount
        if (!firstError) {
          firstError = err instanceof Error ? err.message : 'No se pudo conectar con Have I Been Pwned'
        }
      }
      doneEntries += batchEntryCount
      onProgress?.(doneEntries, entriesToCheck.length)
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, prefixQueue.length) }, worker))

  return {
    results,
    checkedCount,
    failedCount,
    errorMessage: failedCount > 0 ? firstError : undefined,
  }
}
