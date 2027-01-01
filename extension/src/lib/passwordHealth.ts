import type { VaultEntry } from './types'

export type HealthIssueType = 'duplicate' | 'weak' | 'old'

export type HealthIssue = {
  type: HealthIssueType
  entryIds: string[]
}

export type HealthReport = {
  totalEntries: number
  duplicateGroups: string[][]      // grupos de IDs que comparten contraseña
  weakEntryIds: string[]
  oldEntryIds: string[]
  healthyCount: number
  score: number                    // 0-100
}

const OLD_PASSWORD_DAYS = 180

export function evaluateVaultHealth(
  entries: VaultEntry[],
  scorePassword: (pw: string) => number,
): HealthReport {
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

  const weakEntryIds = loginEntries
    .filter((e) => e.password && e.password.trim() && scorePassword(e.password) < 3)
    .map((e) => e.id)

  const now = Date.now()
  const oldEntryIds = loginEntries
    .filter((e) => {
      if (!e.password || !e.password.trim()) return false
      const ref = e.passwordUpdatedAt ?? e.createdAt
      if (!ref) return false
      const ts = new Date(ref).getTime()
      if (!Number.isFinite(ts) || ts <= 0) return false
      const days = (now - ts) / 86_400_000
      return days > OLD_PASSWORD_DAYS
    })
    .map((e) => e.id)

  const problemIds = new Set([...duplicateIds, ...weakEntryIds, ...oldEntryIds])
  const healthyCount = loginEntries.length - problemIds.size
  const score = loginEntries.length === 0 ? 100 : Math.round((healthyCount / loginEntries.length) * 100)

  return {
    totalEntries: loginEntries.length,
    duplicateGroups,
    weakEntryIds,
    oldEntryIds,
    healthyCount,
    score,
  }
}
