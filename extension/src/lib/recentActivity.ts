import { VaultEntry } from './types'

export type ActivityItem = {
  id: string
  entryTitle: string
  type: 'created' | 'updated' | 'deleted'
  timestamp: string
}

export function getRecentActivity(entries: VaultEntry[]): ActivityItem[] {
  const now = new Date()
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  const activity: ActivityItem[] = []

  for (const entry of entries) {
    // 1. Verificar si fue eliminado en las últimas 24 horas
    if (entry.deletedAt) {
      const delDate = new Date(entry.deletedAt)
      if (delDate >= oneDayAgo) {
        activity.push({
          id: entry.id,
          entryTitle: entry.title,
          type: 'deleted',
          timestamp: entry.deletedAt
        })
        continue // Si está eliminado, no mostramos cambios previos en esta sesión
      }
    }

    // 2. Verificar si fue creado en las últimas 24 horas
    const createDate = new Date(entry.createdAt)
    if (createDate >= oneDayAgo) {
      activity.push({
        id: entry.id,
        entryTitle: entry.title,
        type: 'created',
        timestamp: entry.createdAt
      })
      continue
    }

    // 3. Verificar si fue actualizado en las últimas 24 horas
    const updateDate = new Date(entry.updatedAt)
    if (updateDate >= oneDayAgo && entry.updatedAt !== entry.createdAt) {
      activity.push({
        id: entry.id,
        entryTitle: entry.title,
        type: 'updated',
        timestamp: entry.updatedAt
      })
    }
  }

  // Ordenar de más reciente a más antiguo
  return activity.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
}
