import type { VaultEntry } from './types'

export type HealthIssueType = 'duplicate' | 'weak' | 'old' | 'empty' | 'breached'

export type HealthIssue = {
  type: HealthIssueType
  entryIds: string[]
}

export type HealthReport = {
  totalEntries: number
  duplicateGroups: string[][]      // grupos de IDs que comparten contraseña
  weakEntryIds: string[]
  emptyPasswordIds: string[]
  oldEntryIds: string[]
  noTotpEntryIds: string[]         // informativo (no penaliza score)
  healthyCount: number
  score: number                    // 0-100
}

const OLD_PASSWORD_DAYS = 180

export function getEntryAgeDays(entry: Pick<VaultEntry, 'passwordUpdatedAt' | 'createdAt'>): number | null {
  const candidates = [entry.passwordUpdatedAt, entry.createdAt]
  for (const ref of candidates) {
    if (!ref) continue
    const ts = new Date(ref).getTime()
    if (Number.isFinite(ts) && ts > 0) {
      const days = Math.floor((Date.now() - ts) / 86_400_000)
      return Math.max(0, days)
    }
  }
  return null
}

export function evaluateVaultHealth(
  entries: VaultEntry[],
  scorePassword: (pw: string) => number, // 0-4, viene de zxcvbn
  breachedEntryIds?: Set<string>,
): HealthReport {
  // Analizar exclusivamente credenciales de inicio de sesión activas (nunca notas, tarjetas, identidades, contactos ni papelera)
  const loginEntries = entries.filter(
    (e) => !e.deletedAt && (e.entryType === 'login' || !e.entryType),
  )

  const byPassword = new Map<string, string[]>()
  for (const e of loginEntries) {
    if (!e.password) continue
    const list = byPassword.get(e.password) ?? []
    list.push(e.id)
    byPassword.set(e.password, list)
  }
  const duplicateGroups = [...byPassword.values()].filter((ids) => ids.length > 1)
  const duplicateIds = new Set(duplicateGroups.flat())

  const emptyPasswordIds = loginEntries
    .filter((e) => !e.password || !e.password.trim())
    .map((e) => e.id)

  const weakEntryIds = loginEntries
    .filter((e) => e.password && e.password.trim() && scorePassword(e.password) < 3)
    .map((e) => e.id)

  const oldEntryIds = loginEntries
    .filter((e) => {
      if (!e.password || !e.password.trim()) return false
      const days = getEntryAgeDays(e)
      return days !== null && days > OLD_PASSWORD_DAYS
    })
    .map((e) => e.id)

  const noTotpEntryIds = loginEntries
    .filter((e) => !e.totpSecret || !e.totpSecret.trim())
    .map((e) => e.id)

  const breachedIds = breachedEntryIds
    ? loginEntries.filter((e) => breachedEntryIds.has(e.id)).map((e) => e.id)
    : []

  const problemIds = new Set([
    ...duplicateIds,
    ...weakEntryIds,
    ...emptyPasswordIds,
    ...oldEntryIds,
    ...breachedIds,
  ])
  const healthyCount = Math.max(0, loginEntries.length - problemIds.size)
  const score = loginEntries.length === 0 ? 100 : Math.round((healthyCount / loginEntries.length) * 100)

  return {
    totalEntries: loginEntries.length,
    duplicateGroups,
    weakEntryIds,
    emptyPasswordIds,
    oldEntryIds,
    noTotpEntryIds,
    healthyCount,
    score,
  }
}
