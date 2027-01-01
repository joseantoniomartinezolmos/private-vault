import { parseCsvRows, normalizeHeader, type ParseResult, type ImportWarning } from '../core'
import type { VaultEntry } from '../../types'

export function parseKeePass(rawText: string): ParseResult {
  const rows = parseCsvRows(rawText)
  if (rows.length < 2) {
    throw new Error('El archivo CSV de KeePass / KeePassXC está vacío o no contiene datos válidos.')
  }

  const headers = rows[0].map(normalizeHeader)
  const idxGroup = headers.indexOf('group')
  const idxTitle = headers.indexOf('title') !== -1 ? headers.indexOf('title') : headers.indexOf('account')
  const idxUser = headers.indexOf('username') !== -1 ? headers.indexOf('username') : headers.indexOf('loginname')
  const idxPass = headers.indexOf('password')
  const idxUrl = headers.indexOf('url') !== -1 ? headers.indexOf('url') : headers.indexOf('website')
  const idxNotes = headers.indexOf('notes') !== -1 ? headers.indexOf('notes') : headers.indexOf('comments')
  const idxTotp = headers.indexOf('totp')
  const idxUpdated = headers.indexOf('lastmodified')
  const idxCreated = headers.indexOf('created')

  const foldersSet = new Set<string>()
  const entries: Partial<VaultEntry>[] = []
  const skippedRows: ImportWarning[] = []
  const byType: Record<string, number> = {}

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    if (row.length === 0 || (row.length === 1 && !row[0].trim())) continue
    const get = (idx: number): string => (idx >= 0 && idx < row.length ? row[idx].trim() : '')

    let group = get(idxGroup).replace(/^Root\/?/i, '').trim()
    if (group.toLowerCase() === 'root') group = ''
    if (group) foldersSet.add(group)

    const title = get(idxTitle)
    const username = get(idxUser)
    const password = get(idxPass)
    const url = get(idxUrl)
    const notes = get(idxNotes)
    const totp = get(idxTotp)

    if (!title && !username && !password && !url && !notes) {
      skippedRows.push({ row: r + 1, reason: 'Fila completamente vacía omitida' })
      continue
    }

    const updatedRaw = get(idxUpdated)
    const createdRaw = get(idxCreated)
    const isNoteOnly = Boolean(notes && !url && !username && !password && !totp)
    const entryType: VaultEntry['entryType'] = isNoteOnly ? 'note' : 'login'

    entries.push({
      title: title || (url ? url.replace(/^https?:\/\//i, '').split('/')[0] : 'Sin título'),
      entryType,
      username: entryType === 'note' ? '' : username,
      password: entryType === 'note' ? '' : password,
      url: entryType === 'note' ? '' : url,
      urls: entryType !== 'note' && url ? [url] : undefined,
      notes,
      totpSecret: entryType === 'note' ? undefined : totp || undefined,
      category: group || 'General',
      createdAt: createdRaw && !Number.isNaN(Date.parse(createdRaw)) ? new Date(createdRaw).toISOString() : undefined,
      updatedAt: updatedRaw && !Number.isNaN(Date.parse(updatedRaw)) ? new Date(updatedRaw).toISOString() : undefined,
    })
    byType[entryType] = (byType[entryType] || 0) + 1
  }

  return {
    entries,
    folders: Array.from(foldersSet),
    report: {
      format: 'KeePassXC CSV',
      totalRows: rows.length - 1,
      validEntries: entries.length,
      byType,
      foldersToCreate: Array.from(foldersSet),
      skippedRows,
      unmappedCellsCount: 0,
      potentialDuplicatesCount: 0,
      manualWarnings: [],
    },
  }
}
