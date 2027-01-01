import { parseCsvRows, normalizeHeader, type ParseResult, type ImportWarning } from '../core'
import type { VaultEntry, CustomField } from '../../types'

function tsToIso(raw: string): string | undefined {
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

export function parseProtonPass(rawText: string): ParseResult {
  const rows = parseCsvRows(rawText)
  if (rows.length < 2) {
    throw new Error('El archivo CSV de Proton Pass está vacío o no contiene datos válidos.')
  }

  const headers = rows[0].map(normalizeHeader)
  const idxType = headers.indexOf('type')
  const idxName = headers.indexOf('name')
  const idxUrl = headers.indexOf('url')
  const idxEmail = headers.indexOf('email')
  const idxUser = headers.indexOf('username')
  const idxPass = headers.indexOf('password')
  const idxNote = headers.indexOf('note') !== -1 ? headers.indexOf('note') : headers.indexOf('notes')
  const idxTotp = headers.indexOf('totp')
  const idxCreate = headers.indexOf('createtime')
  const idxModify = headers.indexOf('modifytime')
  const idxVault = headers.indexOf('vault')

  const foldersSet = new Set<string>()
  const entries: Partial<VaultEntry>[] = []
  const skippedRows: ImportWarning[] = []
  const byType: Record<string, number> = {}

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    if (row.length === 0 || (row.length === 1 && !row[0].trim())) continue
    const get = (idx: number): string => (idx >= 0 && idx < row.length ? row[idx].trim() : '')

    const typeRaw = get(idxType).toLowerCase()
    const name = get(idxName)
    const url = get(idxUrl)
    const email = get(idxEmail)
    const userRaw = get(idxUser)
    const password = get(idxPass)
    const notes = get(idxNote)
    const totp = get(idxTotp)
    const vaultName = get(idxVault)

    if (vaultName) foldersSet.add(vaultName)

    if (!name && !url && !userRaw && !email && !password && !notes) {
      skippedRows.push({ row: r + 1, reason: 'Fila completamente vacía omitida' })
      continue
    }

    const customFields: CustomField[] = []
    let username = userRaw
    if (!username && email) username = email
    else if (email && email !== userRaw) {
      customFields.push({ name: 'Email', value: email, hidden: false })
    }

    const isNoteOnly = Boolean(!typeRaw && notes && !url && !userRaw && !email && !password && !totp)
    const isAlias = typeRaw === 'alias'
    const entryType: VaultEntry['entryType'] =
      typeRaw === 'note' || isAlias || isNoteOnly
        ? 'note'
        : typeRaw.includes('card')
        ? 'card'
        : typeRaw === 'identity'
        ? 'identity'
        : 'login'

    const urls = url
      ? url.split(/[\r\n,]+/).map((u) => u.trim()).filter(Boolean)
      : []

    let finalNotes = notes
    if (isAlias && (email || username)) {
      const aliasLine = `Alias de correo: ${email || username}`
      finalNotes = finalNotes ? `${aliasLine}\n${finalNotes}` : aliasLine
    }

    // Parse structured JSON payload stored by Proton Pass CSV in note column for creditCard/identity
    let cardholderName: string | undefined
    let cardNumber: string | undefined
    let cardCvv: string | undefined
    let cardPin: string | undefined
    let cardExpiryMonth: string | undefined
    let cardExpiryYear: string | undefined
    let fullName: string | undefined
    let phone: string | undefined
    let address1: string | undefined
    let city: string | undefined
    let zipCode: string | undefined
    let countryRegion: string | undefined

    if ((entryType === 'card' || entryType === 'identity') && notes.startsWith('{')) {
      try {
        const parsed = JSON.parse(notes) as Record<string, any>
        if (entryType === 'card') {
          cardholderName = parsed.cardholderName || undefined
          cardNumber = parsed.number || undefined
          cardCvv = parsed.verificationNumber || parsed.cvv || undefined
          cardPin = parsed.pin || undefined
          if (typeof parsed.expirationDate === 'string' && parsed.expirationDate.includes('-')) {
            const [y, m] = parsed.expirationDate.split('-')
            cardExpiryYear = y
            cardExpiryMonth = m?.padStart(2, '0')
          }
          finalNotes = parsed.note || ''
        } else if (entryType === 'identity') {
          fullName = parsed.fullName || [parsed.firstName, parsed.middleName, parsed.lastName].filter(Boolean).join(' ') || undefined
          phone = parsed.phoneNumber || undefined
          address1 = parsed.streetAddress || undefined
          city = parsed.city || undefined
          zipCode = parsed.zipOrPostalCode || undefined
          countryRegion = parsed.countryOrRegion || undefined
          finalNotes = parsed.note || ''
        }
      } catch {
        // Keep raw notes if not valid JSON
      }
    }

    entries.push({
      title: name || (urls[0] ? urls[0].replace(/^https?:\/\//i, '').split('/')[0] : 'Sin título'),
      entryType,
      username: entryType === 'note' ? '' : username,
      password: entryType === 'note' ? '' : password,
      url: entryType === 'note' ? '' : urls[0] || '',
      urls: entryType !== 'note' && urls.length > 0 ? urls : undefined,
      notes: finalNotes,
      totpSecret: entryType === 'note' ? undefined : totp || undefined,
      category: vaultName || 'General',
      customFields,
      cardholderName,
      cardNumber,
      cardCvv,
      cardPin,
      cardExpiryMonth,
      cardExpiryYear,
      fullName,
      phone,
      address1,
      city,
      zipCode,
      countryRegion,
      createdAt: tsToIso(get(idxCreate)),
      updatedAt: tsToIso(get(idxModify)),
    })
    byType[entryType] = (byType[entryType] || 0) + 1
  }

  return {
    entries,
    folders: Array.from(foldersSet),
    report: {
      format: 'Proton Pass CSV',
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
