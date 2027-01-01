import { parseCsvRows, normalizeHeader, type ParseResult, type ImportWarning } from '../core'
import type { VaultEntry, CustomField } from '../../types'

export function parseDashlane(rawText: string): ParseResult {
  const rows = parseCsvRows(rawText)
  if (rows.length < 2) {
    throw new Error('El archivo CSV de Dashlane está vacío o no contiene datos válidos.')
  }

  const headers = rows[0].map(normalizeHeader)
  const idxTitle = headers.indexOf('title') !== -1 ? headers.indexOf('title') : headers.indexOf('name')
  const idxUrl = headers.indexOf('url')
  const idxUser = headers.indexOf('username')
  const idxUser2 = headers.indexOf('username2')
  const idxUser3 = headers.indexOf('username3')
  const idxPass = headers.indexOf('password')
  const idxNote = headers.indexOf('note') !== -1 ? headers.indexOf('note') : headers.indexOf('notes')
  const idxCat = headers.indexOf('category')
  const idxOtp = headers.indexOf('otpsecret')

  const foldersSet = new Set<string>()
  const entries: Partial<VaultEntry>[] = []
  const skippedRows: ImportWarning[] = []
  const byType: Record<string, number> = {}

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    if (row.length === 0 || (row.length === 1 && !row[0].trim())) continue
    const get = (idx: number): string => (idx >= 0 && idx < row.length ? row[idx].trim() : '')

    const title = get(idxTitle)
    const url = get(idxUrl)
    const username = get(idxUser)
    const user2 = get(idxUser2)
    const user3 = get(idxUser3)
    const password = get(idxPass)
    const notes = get(idxNote)
    const cat = get(idxCat)
    const otp = get(idxOtp)

    if (!title && !url && !username && !password && !notes) {
      skippedRows.push({ row: r + 1, reason: 'Fila completamente vacía omitida' })
      continue
    }

    if (cat && cat.toLowerCase() !== 'general' && cat.toLowerCase() !== 'no category') {
      foldersSet.add(cat)
    }

    const customFields: CustomField[] = []
    if (user2 && user2 !== username) {
      customFields.push({ name: 'Usuario secundario', value: user2, hidden: false })
    }
    if (user3 && user3 !== username && user3 !== user2) {
      customFields.push({ name: 'Usuario adicional', value: user3, hidden: false })
    }

    const isNoteOnly = Boolean(notes && !url && !username && !password && !otp)
    const entryType: VaultEntry['entryType'] = isNoteOnly ? 'note' : 'login'

    entries.push({
      title: title || (url ? url.replace(/^https?:\/\//i, '').split('/')[0] : 'Sin título'),
      entryType,
      username: entryType === 'note' ? '' : username,
      password: entryType === 'note' ? '' : password,
      url: entryType === 'note' ? '' : url,
      urls: entryType !== 'note' && url ? [url] : undefined,
      notes,
      totpSecret: entryType === 'note' ? undefined : otp || undefined,
      category: cat && cat.toLowerCase() !== 'no category' ? cat : 'General',
      customFields,
    })
    byType[entryType] = (byType[entryType] || 0) + 1
  }

  return {
    entries,
    folders: Array.from(foldersSet),
    report: {
      format: 'Dashlane CSV',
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
