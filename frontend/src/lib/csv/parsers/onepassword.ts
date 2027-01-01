import { parseCsvRows, normalizeHeader, type ParseResult, type ImportWarning } from '../core'
import type { VaultEntry } from '../../types'

export function parseOnePassword(rawText: string): ParseResult {
  const rows = parseCsvRows(rawText)
  if (rows.length < 2) {
    throw new Error('El archivo CSV de 1Password está vacío o no contiene datos válidos.')
  }

  const headers = rows[0].map(normalizeHeader)
  const idxTitle = headers.indexOf('title') !== -1 ? headers.indexOf('title') : headers.indexOf('name')
  const idxUrl = headers.indexOf('url') !== -1 ? headers.indexOf('url') : headers.indexOf('website')
  const idxUser = headers.indexOf('username')
  const idxPass = headers.indexOf('password')
  const idxOtp = headers.indexOf('otpauth') !== -1 ? headers.indexOf('otpauth') : headers.indexOf('totp')
  const idxNotes = headers.indexOf('notes') !== -1 ? headers.indexOf('notes') : headers.indexOf('note')
  const idxType = headers.indexOf('type')
  const idxFav = headers.indexOf('favorite')
  const idxVault = headers.indexOf('vault') !== -1 ? headers.indexOf('vault') : headers.indexOf('folder')
  const idxTags = headers.indexOf('tags')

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
    const password = get(idxPass)
    const otp = get(idxOtp)
    const notes = get(idxNotes)
    const typeRaw = get(idxType).toLowerCase()
    const favRaw = get(idxFav).toLowerCase()
    const favorite = favRaw === 'true' || favRaw === '1' || favRaw === 'yes'
    const folderRaw = get(idxVault) || get(idxTags).split(/[,;]/)[0]?.trim() || ''

    if (!title && !url && !username && !password && !notes) {
      skippedRows.push({ row: r + 1, reason: 'Fila completamente vacía omitida' })
      continue
    }

    if (folderRaw) foldersSet.add(folderRaw)

    const isNoteOnly = Boolean(!typeRaw && notes && !url && !username && !password && !otp)
    const entryType: VaultEntry['entryType'] =
      typeRaw.includes('note') || typeRaw.includes('nota') || isNoteOnly
        ? 'note'
        : typeRaw.includes('card') || typeRaw.includes('tarjeta')
        ? 'card'
        : typeRaw.includes('identity') || typeRaw.includes('identidad')
        ? 'identity'
        : typeRaw.includes('contact') || typeRaw.includes('contacto') || typeRaw.includes('personal_info')
        ? 'contact'
        : typeRaw.includes('wireless') || typeRaw.includes('wifi') || typeRaw.includes('wi-fi')
        ? 'wifi'
        : 'login'

    entries.push({
      title: title || (url ? url.replace(/^https?:\/\//i, '').split('/')[0] : 'Sin título'),
      entryType,
      username: entryType === 'note' ? '' : username,
      password: entryType === 'note' ? '' : password,
      url: entryType === 'note' ? '' : url,
      urls: entryType !== 'note' && url ? [url] : undefined,
      notes,
      totpSecret: entryType === 'note' ? undefined : otp || undefined,
      favorite,
      category: folderRaw || 'General',
    })
    byType[entryType] = (byType[entryType] || 0) + 1
  }

  return {
    entries,
    folders: Array.from(foldersSet),
    report: {
      format: '1Password CSV',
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
