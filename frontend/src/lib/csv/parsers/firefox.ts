import { parseCsvRows, normalizeHeader, type ParseResult, type ImportWarning } from '../core'
import type { VaultEntry, CustomField } from '../../types'

function msToIso(raw: string): string | undefined {
  if (!raw) return undefined
  const num = Number(raw)
  if (Number.isFinite(num) && num > 1_000_000_000) {
    const ms = num < 10_000_000_000 ? num * 1000 : num
    const d = new Date(ms)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString()
}

export function parseFirefox(rawText: string): ParseResult {
  const rows = parseCsvRows(rawText)
  if (rows.length < 2) {
    throw new Error('El archivo CSV de Firefox está vacío o no contiene datos válidos.')
  }

  const headers = rows[0].map(normalizeHeader)
  const idxUrl = headers.indexOf('url') !== -1 ? headers.indexOf('url') : headers.indexOf('hostname')
  const idxUser = headers.indexOf('username')
  const idxPass = headers.indexOf('password')
  const idxRealm = headers.indexOf('httprealm')
  const idxAction = headers.indexOf('formactionorigin')
  const idxCreated = headers.indexOf('timecreated')
  const idxPwdChanged = headers.indexOf('timepasswordchanged')

  const entries: Partial<VaultEntry>[] = []
  const skippedRows: ImportWarning[] = []
  const byType: Record<string, number> = { login: 0 }

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    if (row.length === 0 || (row.length === 1 && !row[0].trim())) continue
    const get = (idx: number): string => (idx >= 0 && idx < row.length ? row[idx].trim() : '')

    const url = get(idxUrl)
    const username = get(idxUser)
    const password = get(idxPass)
    const realm = get(idxRealm)
    const formOrigin = get(idxAction)

    if (!url && !username && !password) {
      skippedRows.push({ row: r + 1, reason: 'Fila completamente vacía omitida' })
      continue
    }

    const title = url
      ? url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0]
      : 'Firefox Login'

    const customFields: CustomField[] = []
    if (realm) customFields.push({ name: 'HTTP Realm', value: realm, hidden: false })
    if (formOrigin && formOrigin !== url) {
      customFields.push({ name: 'Form Action Origin', value: formOrigin, hidden: false })
    }

    entries.push({
      title: title || 'Sin título',
      entryType: 'login',
      username,
      password,
      url,
      urls: url ? [url] : undefined,
      category: 'General',
      customFields,
      createdAt: msToIso(get(idxCreated)),
      passwordUpdatedAt: msToIso(get(idxPwdChanged)),
      updatedAt: msToIso(get(idxPwdChanged)) || msToIso(get(idxCreated)),
    })
    byType.login = (byType.login || 0) + 1
  }

  return {
    entries,
    folders: [],
    report: {
      format: 'Firefox CSV',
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
