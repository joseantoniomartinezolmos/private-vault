import { parseCsvRows, normalizeHeader, type ParseResult, type ImportWarning } from '../core'
import type { VaultEntry } from '../../types'

export function parseGoogle(rawText: string): ParseResult {
  const rows = parseCsvRows(rawText)
  if (rows.length < 2) {
    throw new Error('El archivo CSV de Google Chrome está vacío o no contiene datos válidos.')
  }

  const rawHeaders = rows[0]
  const headers = rawHeaders.map(normalizeHeader)

  const findCol = (...names: string[]): number => {
    for (const name of names) {
      const idx = headers.indexOf(name)
      if (idx !== -1) return idx
    }
    return -1
  }

  const idxName = findCol('name', 'nombre')
  const idxUrl = findCol('url', 'urldelservicio')
  const idxUser = findCol('username', 'usuario', 'usuariocorreo')
  const idxPass = findCol('password', 'contrasena', 'clave')
  const idxNote = findCol('note', 'notes', 'nota', 'notas')

  const entries: Partial<VaultEntry>[] = []
  const skippedRows: ImportWarning[] = []
  const byType: Record<string, number> = {}

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    if (row.length === 0 || (row.length === 1 && !row[0].trim())) continue

    const get = (idx: number): string => (idx >= 0 && idx < row.length ? row[idx].trim() : '')

    let name = get(idxName)
    const url = get(idxUrl)
    const username = get(idxUser)
    const password = get(idxPass)
    const notes = get(idxNote)

    if (!name && !url && !username && !password && !notes) {
      skippedRows.push({ row: r + 1, reason: 'Fila completamente vacía omitida' })
      continue
    }

    if (!name && url) {
      name = url.replace(/^https?:\/\//, '').split('/')[0]
    }

    const isNoteOnly = Boolean(notes && !url && !username && !password)
    const entryType: VaultEntry['entryType'] = isNoteOnly ? 'note' : 'login'

    const entry: Partial<VaultEntry> = {
      title: name || 'Sin título',
      entryType,
      username: entryType === 'note' ? '' : username,
      password: entryType === 'note' ? '' : password,
      url: entryType === 'note' ? '' : url,
      urls: entryType !== 'note' && url ? [url] : undefined,
      notes,
      category: 'General',
    }

    entries.push(entry)
    byType[entryType] = (byType[entryType] || 0) + 1
  }

  return {
    entries,
    folders: [],
    report: {
      format: 'Google Chrome CSV',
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
