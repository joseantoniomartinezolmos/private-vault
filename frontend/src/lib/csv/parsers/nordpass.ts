import { parseCsvRows, normalizeHeader, type ParseResult, type ImportWarning } from '../core'
import type { VaultEntry, CustomField } from '../../types'

export function parseNordPass(rawText: string): ParseResult {
  const rows = parseCsvRows(rawText)
  if (rows.length < 2) {
    throw new Error('El archivo CSV de NordPass está vacío o no contiene datos válidos.')
  }

  const rawHeaders = rows[0]
  const headers = rawHeaders.map(normalizeHeader)

  // Header index lookup
  const colIndex = (name: string): number => headers.indexOf(name)

  const idxName = colIndex('name')
  const idxUrl = colIndex('url')
  const idxAddUrls = colIndex('additionalurls')
  const idxUser = colIndex('username')
  const idxPass = colIndex('password')
  const idxNote = colIndex('note')
  const idxHolder = colIndex('cardholdername')
  const idxNum = colIndex('cardnumber')
  const idxCvc = colIndex('cvc')
  const idxPin = colIndex('pin')
  const idxExpiry = colIndex('expirydate')
  const idxZip = colIndex('zipcode')
  const idxFolder = colIndex('folder')
  const idxSharedFolder = colIndex('sharedfolder')
  const idxFullName = colIndex('fullname')
  const idxPhone = colIndex('phonenumber')
  const idxEmail = colIndex('email')
  const idxAddr1 = colIndex('address1')
  const idxAddr2 = colIndex('address2')
  const idxCity = colIndex('city')
  const idxCountry = colIndex('country')
  const idxState = colIndex('state')
  const idxType = colIndex('type')
  const idxCustom = colIndex('customfields')

  const foldersSet = new Set<string>()
  const entries: Partial<VaultEntry>[] = []
  const skippedRows: ImportWarning[] = []
  const byType: Record<string, number> = {}

  let unmappedCellsCount = 0

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]
    if (row.length === 0 || row.every((c) => !c.trim())) {
      continue
    }

    const get = (idx: number): string => (idx >= 0 && idx < row.length ? row[idx].trim() : '')

    const typeRaw = get(idxType).toLowerCase()
    const name = get(idxName)
    const folderVal = get(idxFolder)
    const sharedFolderVal = get(idxSharedFolder)

    // Collect folders from entry's folder and shared_folder columns
    const effectiveFolder = folderVal || sharedFolderVal
    if (folderVal) foldersSet.add(folderVal)
    if (sharedFolderVal) foldersSet.add(sharedFolderVal)

    // 1. If row represents a folder definition
    if (typeRaw === 'folder') {
      if (name) {
        foldersSet.add(name)
        skippedRows.push({ row: r + 1, reason: `Definición de carpeta detectada ("${name}"): carpeta registrada y fila omitida como entrada` })
      } else {
        skippedRows.push({ row: r + 1, reason: 'Fila de carpeta sin nombre: omitida' })
      }
      continue
    }

    // 2. Build entry with strict type separation (NEVER mix notes, cards, contacts, and passwords)
    const primaryUrl = get(idxUrl)
    const password = get(idxPass)
    const noteText = get(idxNote)
    const cardNumVal = get(idxNum)
    const fullNameVal = get(idxFullName)
    const phoneVal = get(idxPhone)
    const addr1Val = get(idxAddr1)
    const username = get(idxUser)
    const email = get(idxEmail)

    let entryType: VaultEntry['entryType']
    if (typeRaw === 'note' || typeRaw === 'secure_note' || typeRaw === 'secure note' || typeRaw === 'bank_account') {
      entryType = 'note'
    } else if (typeRaw === 'credit_card' || typeRaw === 'card') {
      entryType = 'card'
    } else if (typeRaw === 'identity') {
      entryType = 'identity'
    } else if (typeRaw === 'personal_info' || typeRaw === 'contact') {
      entryType = 'contact'
    } else if (typeRaw === 'wifi') {
      entryType = 'wifi'
    } else if (typeRaw === 'password' || typeRaw === 'login') {
      entryType = 'login'
    } else {
      // Older NordPass exports without a type column: infer strictly from populated columns
      if (cardNumVal) {
        entryType = 'card'
      } else if ((fullNameVal || addr1Val || phoneVal) && !password && !primaryUrl) {
        entryType = 'contact'
      } else if (noteText && !password && !primaryUrl && !username && !email) {
        entryType = 'note'
      } else {
        entryType = 'login'
      }
    }

    const title = name || (primaryUrl ? primaryUrl.replace(/^https?:\/\//, '') : 'Sin título')

    let finalUser = username
    const customFields: CustomField[] = []

    if (!finalUser && email) {
      finalUser = email
    } else if (email && email !== username) {
      customFields.push({ name: 'Email', value: email, hidden: false })
    }

    // Parse custom_fields JSON
    const customRaw = get(idxCustom)
    if (customRaw) {
      try {
        const parsed = JSON.parse(customRaw)
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && item.label && item.value !== undefined && !item.isDisabled) {
              customFields.push({
                name: String(item.label),
                value: String(item.value),
                hidden: item.type === 'secret' || item.type === 'password' || item.type === 'hidden',
              })
            }
          }
        }
      } catch {
        customFields.push({ name: 'Campos personalizados', value: customRaw, hidden: false })
      }
    }

    // Process URLs (supports newline-separated or comma-separated additional_urls without breaking commas inside URLs)
    const additionalUrlsRaw = get(idxAddUrls)
    const urls: string[] = []
    if (primaryUrl) urls.push(primaryUrl)
    if (additionalUrlsRaw) {
      const splitUrls = additionalUrlsRaw
        .split(/\r?\n|,\s*(?=(?:https?:\/\/|www\.|[a-z0-9-]+\.[a-z]{2,}))/i)
        .map((u) => u.trim())
        .filter(Boolean)
      for (const u of splitUrls) {
        if (!urls.includes(u)) urls.push(u)
      }
    }

    // Expiry date (MM/YY, MM/YYYY, or YYYY-MM)
    const expiryRaw = get(idxExpiry).trim()
    let cardExpiryMonth = ''
    let cardExpiryYear = ''
    if (expiryRaw) {
      const parts = expiryRaw.split(/[\/-]/).map((p) => p.trim())
      if (parts.length === 2) {
        if (parts[0].length === 4) {
          cardExpiryYear = parts[0]
          cardExpiryMonth = parts[1].padStart(2, '0')
        } else {
          cardExpiryMonth = parts[0].padStart(2, '0')
          cardExpiryYear = parts[1].length === 2 ? `20${parts[1]}` : parts[1]
        }
      }
    }

    const effectivePrimaryUrl = primaryUrl || urls[0] || ''

    const entry: Partial<VaultEntry> = {
      title,
      entryType,
      username: entryType === 'note' ? '' : finalUser,
      password: entryType === 'note' ? '' : password,
      url: entryType === 'note' ? '' : effectivePrimaryUrl,
      urls: entryType !== 'note' && urls.length > 0 ? urls : undefined,
      notes: noteText,
      category: effectiveFolder || 'General',
      // We will map folder name to folderId later when folders are provisioned
      customFields: customFields.length > 0 ? customFields : [],
      cardholderName: get(idxHolder) || undefined,
      cardNumber: cardNumVal || undefined,
      cardCvv: get(idxCvc) || undefined,
      cardPin: get(idxPin) || undefined,
      cardExpiry: expiryRaw || undefined,
      cardExpiryMonth: cardExpiryMonth || undefined,
      cardExpiryYear: cardExpiryYear || undefined,
      cardZipCode: get(idxZip) || undefined,
      zipCode: get(idxZip) || undefined,
      fullName: fullNameVal || undefined,
      phone: phoneVal || undefined,
      address1: addr1Val || undefined,
      address2: get(idxAddr2) || undefined,
      city: get(idxCity) || undefined,
      countryRegion: get(idxCountry) || undefined,
      stateProvince: get(idxState) || undefined,
    }

    entries.push(entry)
    byType[entryType] = (byType[entryType] || 0) + 1
  }

  const manualWarnings = [
    'El archivo exportado de NordPass no incluye adjuntos, passkeys ni el código PIN de las tarjetas. Si utilizas passkeys o adjuntos en NordPass, deberás configurarlos manualmente.',
  ]

  return {
    entries,
    folders: Array.from(foldersSet),
    report: {
      format: 'NordPass CSV',
      totalRows: rows.length - 1,
      validEntries: entries.length,
      byType,
      foldersToCreate: Array.from(foldersSet),
      skippedRows,
      unmappedCellsCount,
      potentialDuplicatesCount: 0,
      manualWarnings,
    },
  }
}
