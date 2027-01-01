import { parseCsvRows, normalizeHeader, type ParseResult, type ImportWarning } from '../core'
import type { VaultEntry } from '../../types'

const MONTH_NAME_TO_NUM: Record<string, string> = {
  january: '01', jan: '01', enero: '01',
  february: '02', feb: '02', febrero: '02',
  march: '03', mar: '03', marzo: '03',
  april: '04', apr: '04', abril: '04',
  may: '05', mayo: '05',
  june: '06', jun: '06', junio: '06',
  july: '07', jul: '07', julio: '07',
  august: '08', aug: '08', agosto: '08',
  september: '09', sep: '09', sept: '09', septiembre: '09',
  october: '10', oct: '10', octubre: '10',
  november: '11', nov: '11', noviembre: '11',
  december: '12', dec: '12', diciembre: '12',
}

function normalizeMonth(raw: string): string {
  const cleaned = raw.trim().toLowerCase()
  if (!cleaned) return ''
  if (MONTH_NAME_TO_NUM[cleaned]) return MONTH_NAME_TO_NUM[cleaned]
  const digits = cleaned.replace(/\D/g, '')
  return digits ? digits.padStart(2, '0') : ''
}

function parseKvBlock(extra: string): Record<string, string> {
  const out: Record<string, string> = {}
  const lines = extra.split(/\r?\n/)
  let lastKey: string | null = null
  for (const line of lines) {
    const colon = line.indexOf(':')
    const candidateKey = colon > 0 ? line.slice(0, colon).trim().toLowerCase() : ''
    if (colon > 0 && candidateKey && /^[a-z0-9 _/-]{1,36}$/.test(candidateKey) && lastKey !== 'notes') {
      const v = line.slice(colon + 1).trim()
      out[candidateKey] = v
      lastKey = candidateKey
    } else if (lastKey) {
      out[lastKey] = out[lastKey] ? `${out[lastKey]}\n${line}` : line
    }
  }
  return out
}

export function parseLastPass(rawText: string): ParseResult {
  const rows = parseCsvRows(rawText)
  if (rows.length < 2) {
    throw new Error('El archivo CSV de LastPass está vacío o no contiene datos válidos.')
  }

  const headers = rows[0].map(normalizeHeader)
  const idxUrl = headers.indexOf('url')
  const idxUser = headers.indexOf('username')
  const idxPass = headers.indexOf('password')
  const idxTotp = headers.indexOf('totp')
  const idxExtra = headers.indexOf('extra')
  const idxName = headers.indexOf('name')
  const idxGrouping = headers.indexOf('grouping')
  const idxFav = headers.indexOf('fav')

  const foldersSet = new Set<string>()
  const entries: Partial<VaultEntry>[] = []
  const skippedRows: ImportWarning[] = []
  const byType: Record<string, number> = {}

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    if (row.length === 0 || (row.length === 1 && !row[0].trim())) continue
    const get = (idx: number): string => (idx >= 0 && idx < row.length ? row[idx].trim() : '')

    const url = get(idxUrl)
    const username = get(idxUser)
    const password = get(idxPass)
    const totp = get(idxTotp)
    const extra = get(idxExtra)
    const name = get(idxName)
    const grouping = get(idxGrouping)
    const favRaw = get(idxFav).toLowerCase()
    const favorite = favRaw === '1' || favRaw === 'true'

    if (grouping) foldersSet.add(grouping)

    if (!name && !url && !username && !password && !extra) {
      skippedRows.push({ row: r + 1, reason: 'Fila completamente vacía omitida' })
      continue
    }

    const urlNorm = url.toLowerCase().replace(/\/+$/, '')
    const isSecureNote =
      urlNorm === 'http://sn' ||
      urlNorm === 'https://sn' ||
      (!url && extra.trim().startsWith('NoteType:')) ||
      (!url && !username && !password && !totp && Boolean(extra))

    if (isSecureNote) {
      const kv = parseKvBlock(extra)
      const noteType = (kv['notetype'] || '').toLowerCase()
      if (noteType.includes('credit card') || noteType.includes('payment') || (kv['number'] && kv['security code'])) {
        let expMonth = kv['expiration month'] ? normalizeMonth(kv['expiration month']) : ''
        let expYear = kv['expiration year'] ? kv['expiration year'].replace(/\D/g, '') : ''
        if ((!expMonth || !expYear) && kv['expiration date']) {
          const parts = kv['expiration date'].split(/[,/\-\s]+/).map((p) => p.trim()).filter(Boolean)
          if (parts.length >= 2) {
            if (/^\d{4}$/.test(parts[0])) {
              expYear = expYear || parts[0]
              expMonth = expMonth || normalizeMonth(parts[1])
            } else {
              expMonth = expMonth || normalizeMonth(parts[0])
              expYear = expYear || parts[1].replace(/\D/g, '')
            }
          }
        }
        entries.push({
          title: name || 'Tarjeta LastPass',
          entryType: 'card',
          cardholderName: kv['name on card'] || undefined,
          cardNumber: kv['number'] || undefined,
          cardCvv: kv['security code'] || undefined,
          cardExpiryMonth: expMonth || undefined,
          cardExpiryYear: expYear || undefined,
          notes: kv['notes'] || extra,
          category: grouping || 'General',
          favorite,
        })
        byType.card = (byType.card || 0) + 1
        continue
      }

      entries.push({
        title: name || 'Nota LastPass',
        entryType: 'note',
        username: '',
        password: '',
        url: '',
        notes: extra,
        category: grouping || 'General',
        favorite,
      })
      byType.note = (byType.note || 0) + 1
      continue
    }

    entries.push({
      title: name || (url ? url.replace(/^https?:\/\//i, '').split('/')[0] : 'Sin título'),
      entryType: 'login',
      username,
      password,
      url,
      urls: url ? [url] : undefined,
      notes: extra,
      totpSecret: totp || undefined,
      category: grouping || 'General',
      favorite,
    })
    byType.login = (byType.login || 0) + 1
  }

  return {
    entries,
    folders: Array.from(foldersSet),
    report: {
      format: 'LastPass CSV',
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
