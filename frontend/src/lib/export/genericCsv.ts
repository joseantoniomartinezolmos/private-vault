import type { VaultEntry } from '../types'
import type { ExportReport, ExportOptions } from './types'
import { formatCsv } from './rfc4180'

export const GENERIC_CSV_HEADERS = [
  'type',
  'folder',
  'title',
  'url',
  'username',
  'password',
  'totp',
  'notes',
  'favorite',
]

export function exportGenericCsv(options: ExportOptions): ExportReport {
  const { entries, folders = [], username = 'user' } = options
  const activeEntries = entries.filter((e) => !e.deletedAt)

  const folderIdToName = new Map<string, string>()
  for (const f of folders) {
    if (!f.deletedAt && f.name) {
      folderIdToName.set(f.id, f.name)
    }
  }

  const rows: (string | null | undefined)[][] = []
  let hasAttachments = false

  for (const entry of activeEntries) {
    if (entry.attachmentIds && entry.attachmentIds.length > 0) hasAttachments = true
    const type = entry.entryType || 'login'
    let folderName = ''
    if (entry.folderId && folderIdToName.has(entry.folderId)) {
      folderName = folderIdToName.get(entry.folderId)!
    } else if (entry.category && entry.category !== 'General') {
      folderName = entry.category
    }

    let notesText = entry.notes || ''
    const extraLines: string[] = []
    if (type === 'card') {
      if (entry.cardholderName) extraLines.push(`Titular: ${entry.cardholderName}`)
      if (entry.cardNumber) extraLines.push(`Tarjeta: ${entry.cardNumber}`)
      if (entry.cardExpiry || entry.cardExpiryMonth) {
        extraLines.push(`Caducidad: ${entry.cardExpiry || `${entry.cardExpiryMonth}/${entry.cardExpiryYear || ''}`}`)
      }
      if (entry.cardCvv) extraLines.push(`CVV: ${entry.cardCvv}`)
      if (entry.cardPin) extraLines.push(`PIN: ${entry.cardPin}`)
    } else if (type === 'identity' || type === 'contact') {
      if (entry.fullName) extraLines.push(`Nombre: ${entry.fullName}`)
      if (entry.idDocumentType || entry.idDocumentNumber) {
        extraLines.push(`Documento (${entry.idDocumentType || 'ID'}): ${entry.idDocumentNumber || ''}`)
      }
      if (entry.phone) extraLines.push(`Teléfono: ${entry.phone}`)
      const addr = [entry.address1 || entry.address, entry.address2, entry.city, entry.stateProvince, entry.zipCode, entry.countryRegion]
        .filter(Boolean)
        .join(', ')
      if (addr) extraLines.push(`Dirección: ${addr}`)
    }
    if (entry.customFields && entry.customFields.length > 0) {
      for (const cf of entry.customFields) {
        extraLines.push(`${cf.name}: ${cf.value}`)
      }
    }
    if (extraLines.length > 0) {
      notesText = notesText ? `${notesText}\n\n${extraLines.join('\n')}` : extraLines.join('\n')
    }

    rows.push([
      type,
      folderName,
      entry.title || '',
      type === 'note' ? '' : entry.url || '',
      type === 'note' ? '' : entry.username || '',
      type === 'note' ? '' : entry.password || '',
      type === 'note' ? '' : entry.totpSecret || '',
      notesText,
      entry.favorite ? '1' : '0',
    ])
  }

  const content = formatCsv(GENERIC_CSV_HEADERS, rows)
  const dateStr = new Date().toISOString().slice(0, 10)
  const warnings = [
    'CSV estándar compatible con KeePassXC, 1Password, Proton Pass, Dashlane, LastPass y hojas de cálculo seguras.',
    'Las notas y contraseñas se mantienen separadas mediante la columna "type".',
    'Archivo sin cifrar: no lo abras con Excel y elimínalo permanentemente tras migrar.',
  ]
  if (hasAttachments) {
    warnings.push('Los archivos adjuntos binarios no se incluyen en archivos CSV; usa la Copia Cifrada de Private Vault para respaldar adjuntos.')
  }

  return {
    formatId: 'generic-csv',
    formatName: 'CSV Universal (1Password / KeePass / Proton / LastPass)',
    totalEntries: activeEntries.length,
    exportedCount: activeEntries.length,
    omittedCount: 0,
    omissions: [],
    warnings,
    files: [
      {
        filename: `private-vault-universal-${username}-${dateStr}.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content,
      },
    ],
  }
}
