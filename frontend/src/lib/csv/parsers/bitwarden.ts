import { parseCsvRows, normalizeHeader, stripBom, type ParseResult, type ImportWarning } from '../core'
import type { VaultEntry, CustomField, PasswordHistoryEntry } from '../../types'

export function parseBitwarden(rawText: string): ParseResult {
  const text = stripBom(rawText).trim()
  if (text.startsWith('{')) {
    return parseBitwardenJson(text)
  }
  return parseBitwardenCsv(text)
}

function parseBitwardenJson(jsonText: string): ParseResult {
  let data: any
  try {
    data = JSON.parse(jsonText)
  } catch (e) {
    throw new Error('El archivo no es un JSON válido de Bitwarden')
  }

  if (data.encrypted === true) {
    throw new Error(
      'Este archivo JSON de Bitwarden está cifrado. Exporta tus datos desde Bitwarden en formato JSON sin cifrar.',
    )
  }

  const items = Array.isArray(data.items) ? data.items : []
  const rawFolders = Array.isArray(data.folders) ? data.folders : []

  // Map folder id -> folder name
  const folderMap = new Map<string, string>()
  const foldersToCreate: string[] = []
  for (const f of rawFolders) {
    if (f && f.name) {
      folderMap.set(f.id, f.name)
      foldersToCreate.push(f.name)
    }
  }

  const entries: Partial<VaultEntry>[] = []
  const skippedRows: ImportWarning[] = []
  const byType: Record<string, number> = {}

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (!item) continue

    const bwType = item.type // 1: login, 2: secure note, 3: card, 4: identity
    const name = item.name || 'Sin título'
    const notes = item.notes || ''
    const favorite = !!item.favorite
    const createdAt = typeof item.creationDate === 'string' ? item.creationDate : undefined
    const updatedAt = typeof item.revisionDate === 'string' ? item.revisionDate : undefined
    const folderName = (item.folderId ? folderMap.get(item.folderId) : undefined) || ''

    const rawFields: CustomField[] = []
    if (Array.isArray(item.fields)) {
      for (const field of item.fields) {
        if (field && field.name) {
          rawFields.push({
            name: field.name,
            value: field.value !== undefined && field.value !== null ? String(field.value) : '',
            hidden: field.type === 1,
          })
        }
      }
    }

    const extractMetaField = (fieldName: string): string | undefined => {
      const idx = rawFields.findIndex((f) => f.name.toLowerCase() === fieldName.toLowerCase())
      if (idx === -1) return undefined
      const val = rawFields[idx].value
      rawFields.splice(idx, 1)
      return val || undefined
    }

    const customFields: CustomField[] = rawFields

    const rawHistory = Array.isArray(item.passwordHistory)
      ? item.passwordHistory
      : Array.isArray(item.login?.passwordHistory)
      ? item.login.passwordHistory
      : []
    const history: PasswordHistoryEntry[] = []
    for (const h of rawHistory) {
      if (h && h.password) {
        history.push({
          password: h.password,
          updatedAt: h.lastUsedDate || updatedAt || new Date().toISOString(),
        })
      }
    }

    if (bwType === 1) {
      // Login or Wi-Fi
      const login = item.login || {}
      const urls: string[] = []
      if (Array.isArray(login.uris)) {
        for (const u of login.uris) {
          if (u && u.uri && !urls.includes(u.uri)) {
            urls.push(u.uri)
          }
        }
      }
      const pvTypeHint = extractMetaField('Tipo')
      const resolvedType: VaultEntry['entryType'] =
        pvTypeHint?.toLowerCase() === 'red wi-fi' ? 'wifi' : 'login'
      if (pvTypeHint && resolvedType !== 'wifi') {
        customFields.push({ name: 'Tipo', value: pvTypeHint, hidden: false })
      }
      const pwUpdatedAt =
        typeof login.passwordRevisionDate === 'string' ? login.passwordRevisionDate : updatedAt

      entries.push({
        title: name,
        entryType: resolvedType,
        username: login.username || '',
        password: login.password || '',
        url: urls[0] || '',
        urls: urls.length > 0 ? urls : undefined,
        notes,
        totpSecret: login.totp || undefined,
        favorite,
        createdAt,
        updatedAt,
        passwordUpdatedAt: pwUpdatedAt,
        category: folderName || 'General',
        customFields,
        passwordHistory: history.length > 0 ? history : undefined,
      })
      byType[resolvedType] = (byType[resolvedType] || 0) + 1
    } else if (bwType === 2) {
      // Secure Note
      entries.push({
        title: name,
        entryType: 'note',
        username: '',
        password: '',
        url: '',
        notes,
        favorite,
        createdAt,
        updatedAt,
        category: folderName || 'General',
        customFields,
      })
      byType.note = (byType.note || 0) + 1
    } else if (bwType === 3) {
      // Card
      const card = item.card || {}
      const cardPin = extractMetaField('PIN')
      const cardZipCode = extractMetaField('Código Postal')
      entries.push({
        title: name,
        entryType: 'card',
        cardholderName: card.cardholderName || undefined,
        cardBrand: card.brand || undefined,
        cardNumber: card.number || undefined,
        cardExpiryMonth: card.expMonth ? String(card.expMonth).padStart(2, '0') : undefined,
        cardExpiryYear: card.expYear ? String(card.expYear) : undefined,
        cardCvv: card.code || undefined,
        cardPin,
        cardZipCode,
        notes,
        favorite,
        createdAt,
        updatedAt,
        category: folderName || 'General',
        customFields,
      })
      byType.card = (byType.card || 0) + 1
    } else if (bwType === 4) {
      // Identity or Contact
      const iden = item.identity || {}
      const fullName = [iden.firstName, iden.middleName, iden.lastName].filter(Boolean).join(' ')
      const pvTypeHint = extractMetaField('Tipo')
      const resolvedType: VaultEntry['entryType'] =
        pvTypeHint?.toLowerCase() === 'contacto' ? 'contact' : 'identity'
      if (pvTypeHint && resolvedType !== 'contact') {
        customFields.push({ name: 'Tipo', value: pvTypeHint, hidden: false })
      }
      const dateOfBirth = extractMetaField('Fecha de Nacimiento')
      const nationality = extractMetaField('Nacionalidad')
      const explicitDocType = extractMetaField('Tipo Documento')

      const docNumber = iden.passportNumber || iden.licenseNumber || iden.ssn || ''
      const docType =
        explicitDocType ||
        (iden.passportNumber
          ? 'Pasaporte'
          : iden.licenseNumber
          ? 'Licencia'
          : iden.ssn
          ? 'DNI'
          : '')

      // Preserve extra Bitwarden identity fields without loss
      if (iden.passportNumber && iden.ssn && iden.ssn !== iden.passportNumber) {
        customFields.push({ name: 'DNI / SSN', value: iden.ssn, hidden: true })
      }
      if (iden.licenseNumber && iden.passportNumber && iden.licenseNumber !== iden.passportNumber) {
        customFields.push({ name: 'Licencia', value: iden.licenseNumber, hidden: true })
      }
      if (iden.company) {
        customFields.push({ name: 'Empresa', value: iden.company, hidden: false })
      }
      if (iden.address3) {
        customFields.push({ name: 'Dirección 3', value: iden.address3, hidden: false })
      }
      if (iden.email && iden.username && iden.email !== iden.username) {
        customFields.push({ name: 'Email', value: iden.email, hidden: false })
      }

      entries.push({
        title: name,
        entryType: resolvedType,
        fullName: fullName || undefined,
        username: iden.username || iden.email || undefined,
        idDocumentType: docType || undefined,
        idDocumentNumber: docNumber || undefined,
        dateOfBirth,
        nationality,
        address1: iden.address1 || undefined,
        address2: iden.address2 || undefined,
        city: iden.city || undefined,
        stateProvince: iden.state || undefined,
        zipCode: iden.postalCode || undefined,
        countryRegion: iden.country || undefined,
        phone: iden.phone || undefined,
        notes,
        favorite,
        createdAt,
        updatedAt,
        category: folderName || 'General',
        customFields,
      })
      byType[resolvedType] = (byType[resolvedType] || 0) + 1
    } else {
      skippedRows.push({ row: i + 1, reason: `Tipo de elemento desconocido (${bwType}): omitido` })
    }
  }

  return {
    entries,
    folders: foldersToCreate,
    report: {
      format: 'Bitwarden JSON',
      totalRows: items.length,
      validEntries: entries.length,
      byType,
      foldersToCreate,
      skippedRows,
      unmappedCellsCount: 0,
      potentialDuplicatesCount: 0,
      manualWarnings: [],
    },
  }
}

function parseBitwardenCsv(csvText: string): ParseResult {
  const rows = parseCsvRows(csvText)
  if (rows.length < 2) {
    throw new Error('El archivo CSV de Bitwarden está vacío o no contiene datos válidos.')
  }

  const rawHeaders = rows[0]
  const headers = rawHeaders.map(normalizeHeader)

  const idxFolder = headers.indexOf('folder')
  const idxFavorite = headers.indexOf('favorite')
  const idxType = headers.indexOf('type')
  const idxName = headers.indexOf('name')
  const idxNotes = headers.indexOf('notes')
  const idxFields = headers.indexOf('fields')
  const idxUri = headers.indexOf('loginuri')
  const idxUser = headers.indexOf('loginusername')
  const idxPass = headers.indexOf('loginpassword')
  const idxTotp = headers.indexOf('logintotp')

  const foldersSet = new Set<string>()
  const entries: Partial<VaultEntry>[] = []
  const skippedRows: ImportWarning[] = []
  const byType: Record<string, number> = {}

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    if (row.length === 0 || (row.length === 1 && !row[0].trim())) continue

    const get = (idx: number): string => (idx >= 0 && idx < row.length ? row[idx].trim() : '')

    const folder = get(idxFolder)
    if (folder) foldersSet.add(folder)

    const favorite = get(idxFavorite) === '1' || get(idxFavorite).toLowerCase() === 'true'
    const typeStr = get(idxType).toLowerCase()
    const name = get(idxName) || 'Sin título'
    const notes = get(idxNotes)
    const uriRaw = get(idxUri)
    const uris = uriRaw ? uriRaw.split(/[\r\n,]+/).map((u) => u.trim()).filter(Boolean) : []
    const username = get(idxUser)
    const password = get(idxPass)
    const totp = get(idxTotp)
    const fieldsRaw = get(idxFields)

    const customFields: CustomField[] = []
    if (fieldsRaw) {
      // Bitwarden CSV fields format: name: value \n or similar
      const lines = fieldsRaw.split('\n')
      for (const line of lines) {
        const colonIdx = line.indexOf(':')
        if (colonIdx !== -1) {
          customFields.push({
            name: line.slice(0, colonIdx).trim(),
            value: line.slice(colonIdx + 1).trim(),
            hidden: false,
          })
        }
      }
    }

    const entryType: VaultEntry['entryType'] =
      typeStr === 'note' || typeStr === 'secure note' || typeStr === 'securenote'
        ? 'note'
        : typeStr === 'card'
        ? 'card'
        : typeStr === 'identity'
        ? 'identity'
        : !typeStr && notes && uris.length === 0 && !username && !password && !totp
        ? 'note'
        : 'login'

    const entry: Partial<VaultEntry> = {
      title: name,
      entryType,
      username: entryType === 'note' ? '' : username,
      password: entryType === 'note' ? '' : password,
      url: entryType === 'note' ? '' : uris[0] || '',
      urls: entryType !== 'note' && uris.length > 0 ? uris : undefined,
      notes,
      totpSecret: entryType === 'note' ? undefined : totp || undefined,
      favorite,
      category: folder || 'General',
      customFields,
    }

    entries.push(entry)
    byType[entryType] = (byType[entryType] || 0) + 1
  }

  return {
    entries,
    folders: Array.from(foldersSet),
    report: {
      format: 'Bitwarden CSV',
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
