import { parseCsvRows, normalizeHeader, type ParseResult, type ImportWarning } from '../core'
import type { VaultEntry, CustomField } from '../../types'

export function parseApple(rawText: string): ParseResult {
  const rows = parseCsvRows(rawText)
  if (rows.length < 2) {
    throw new Error('El archivo CSV de Apple Passwords está vacío o no contiene datos válidos.')
  }

  const rawHeaders = rows[0]
  const headers = rawHeaders.map(normalizeHeader)

  const findHeader = (...names: string[]) => {
    for (const n of names) {
      const i = headers.indexOf(n)
      if (i !== -1) return i
    }
    return -1
  }

  const idxTitle = findHeader('title', 'titulo')
  const idxUrl = findHeader('url', 'sitioweb')
  const idxUser = findHeader('username', 'nombredeusuario', 'usuario')
  const idxPass = findHeader('password', 'contrasena')
  const idxNotes = findHeader('notes', 'notas')
  const idxOtp = findHeader('otpauth', 'codigodeverificacion')

  const entries: Partial<VaultEntry>[] = []
  const skippedRows: ImportWarning[] = []
  const byType: Record<string, number> = {}

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    if (row.length === 0 || (row.length === 1 && !row[0].trim())) continue

    const get = (idx: number): string => (idx >= 0 && idx < row.length ? row[idx].trim() : '')

    let title = get(idxTitle)
    let url = get(idxUrl)
    const username = get(idxUser)
    const password = get(idxPass)
    const notes = get(idxNotes)
    const otpauth = get(idxOtp)

    if (!title && !url && !username && !password && !notes) {
      skippedRows.push({ row: r + 1, reason: 'Fila completamente vacía omitida' })
      continue
    }

    // Rule: If Title looks like a real domain/URL and URL is empty, use as URL too
    if (!url && /^(https?:\/\/|[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/|$))/i.test(title)) {
      url = title
    }
    if (!title && url) {
      title = url.replace(/^https?:\/\//, '').split('/')[0]
    }

    const isNoteOnly = Boolean(notes && !url && !username && !password && !otpauth)
    const entryType: VaultEntry['entryType'] = isNoteOnly ? 'note' : 'login'
    const customFields: CustomField[] = []

    const entry: Partial<VaultEntry> = {
      title: title || 'Sin título',
      entryType,
      username: entryType === 'note' ? '' : username,
      password: entryType === 'note' ? '' : password,
      url: entryType === 'note' ? '' : url,
      urls: entryType !== 'note' && url ? [url] : undefined,
      notes,
      totpSecret: entryType === 'note' ? undefined : otpauth || undefined,
      category: 'General',
      customFields,
    }

    entries.push(entry)
    byType[entryType] = (byType[entryType] || 0) + 1
  }

  return {
    entries,
    folders: [],
    report: {
      format: 'Apple Passwords CSV',
      totalRows: rows.length - 1,
      validEntries: entries.length,
      byType,
      foldersToCreate: [],
      skippedRows,
      unmappedCellsCount: 0,
      potentialDuplicatesCount: 0,
      manualWarnings: [],
    },
  }
}
