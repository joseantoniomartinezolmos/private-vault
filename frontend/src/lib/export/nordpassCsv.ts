import type { VaultEntry, VaultFolder } from '../types'
import type { ExportReport, ExportOptions } from './types'
import { formatCsv } from './rfc4180'

export const NORDPASS_HEADERS = [
  'name',
  'url',
  'additional_urls',
  'username',
  'password',
  'note',
  'cardholdername',
  'cardnumber',
  'cvc',
  'pin',
  'expirydate',
  'zipcode',
  'folder',
  'shared_folder',
  'full_name',
  'phone_number',
  'email',
  'address1',
  'address2',
  'city',
  'country',
  'state',
  'type',
  'custom_fields',
]

export function exportNordPassCsv(options: ExportOptions): ExportReport {
  const { entries, folders = [], username = 'user' } = options
  const activeEntries = entries.filter((e) => !e.deletedAt)

  // Map folder names
  const folderNames = new Set<string>()
  const folderIdToName = new Map<string, string>()

  for (const f of folders) {
    if (!f.deletedAt && f.name) {
      folderNames.add(f.name)
      folderIdToName.set(f.id, f.name)
    }
  }

  for (const e of activeEntries) {
    if (e.folderId && folderIdToName.has(e.folderId)) {
      folderNames.add(folderIdToName.get(e.folderId)!)
    } else if (e.category && e.category !== 'General') {
      folderNames.add(e.category)
    }
  }

  const rows: (string | null | undefined)[][] = []

  // 1. Emit folder rows first (NordPass standard)
  for (const folderName of folderNames) {
    const folderRow = new Array(24).fill('')
    folderRow[0] = folderName // name
    folderRow[22] = 'folder' // type
    rows.push(folderRow)
  }

  // 2. Emit entries
  for (const entry of activeEntries) {
    let effectiveFolder = ''
    if (entry.folderId && folderIdToName.has(entry.folderId)) {
      effectiveFolder = folderIdToName.get(entry.folderId)!
    } else if (entry.category && entry.category !== 'General') {
      effectiveFolder = entry.category
    }

    const type = entry.entryType || 'login'
    let nordpassType = 'password'
    if (type === 'note') nordpassType = 'note'
    else if (type === 'card') nordpassType = 'credit_card'
    else if (type === 'contact') nordpassType = 'personal_info'
    else if (type === 'identity') nordpassType = 'identity'
    else if (type === 'wifi') nordpassType = 'password'

    const additionalUrls = (entry.urls || [])
      .filter((u) => u !== entry.url)
      .join('\n')

    const expiry =
      entry.cardExpiry ||
      (entry.cardExpiryMonth && entry.cardExpiryYear
        ? `${entry.cardExpiryMonth}/${entry.cardExpiryYear}`
        : '')

    // Custom fields JSON
    let customFieldsJson = ''
    if (entry.customFields && entry.customFields.length > 0) {
      const mapped = entry.customFields.map((cf) => ({
        isDisabled: false,
        label: cf.name,
        type: cf.hidden ? 'secret' : 'text',
        value: cf.value,
      }))
      customFieldsJson = JSON.stringify(mapped)
    }

    const email = entry.username && entry.username.includes('@') ? entry.username : ''

    const row = [
      entry.title || '', // 0: name
      entry.url || '', // 1: url
      additionalUrls, // 2: additional_urls
      entry.username || '', // 3: username
      entry.password || '', // 4: password
      entry.notes || '', // 5: note
      entry.cardholderName || '', // 6: cardholdername
      entry.cardNumber || '', // 7: cardnumber
      entry.cardCvv || '', // 8: cvc
      entry.cardPin || '', // 9: pin
      expiry, // 10: expirydate
      entry.cardZipCode || entry.zipCode || '', // 11: zipcode
      effectiveFolder, // 12: folder
      '', // 13: shared_folder
      entry.fullName || '', // 14: full_name
      entry.phone || '', // 15: phone_number
      email, // 16: email
      entry.address1 || entry.address || '', // 17: address1
      entry.address2 || '', // 18: address2
      entry.city || '', // 19: city
      entry.countryRegion || entry.nationality || '', // 20: country
      entry.stateProvince || '', // 21: state
      nordpassType, // 22: type
      customFieldsJson, // 23: custom_fields
    ]

    rows.push(row)
  }

  const content = formatCsv(NORDPASS_HEADERS, rows)
  const dateStr = new Date().toISOString().slice(0, 10)
  const filename = `nordpass-export-${username}-${dateStr}.csv`

  const warnings = [
    'Este archivo contiene todas tus credenciales en texto plano sin cifrar.',
    'No abras este archivo con Microsoft Excel para evitar que modifique números largos o símbolos.',
    'Elimínalo permanentemente de tu dispositivo tras completar la migración.',
  ]
  const unsupportedParts: string[] = []
  if (activeEntries.some((e) => Boolean(e.totpSecret))) unsupportedParts.push('claves 2FA/TOTP')
  if (activeEntries.some((e) => Boolean(e.favorite))) unsupportedParts.push('favoritos')
  if (activeEntries.some((e) => Boolean(e.passwordHistory?.length))) unsupportedParts.push('historial de contraseñas')
  if (activeEntries.some((e) => Boolean(e.idDocumentNumber || e.dateOfBirth))) unsupportedParts.push('documentos de identidad / fecha nacimiento')
  if (activeEntries.some((e) => Boolean(e.attachmentIds?.length))) unsupportedParts.push('adjuntos binarios')
  if (unsupportedParts.length > 0) {
    warnings.push(
      `El formato CSV nativo de NordPass no soporta: ${unsupportedParts.join(', ')}. Usa Bitwarden JSON o Copia Cifrada de Private Vault si necesitas conservar esos campos.`
    )
  }

  return {
    formatId: 'nordpass-csv',
    formatName: 'NordPass CSV (24 columnas)',
    totalEntries: activeEntries.length,
    exportedCount: activeEntries.length,
    omittedCount: 0,
    omissions: [],
    warnings,
    files: [
      {
        filename,
        mimeType: 'text/csv;charset=utf-8',
        content,
      },
    ],
  }
}
