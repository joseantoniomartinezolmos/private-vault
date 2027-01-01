import type { VaultEntry } from '../types'
import type { ExportReport, ExportOptions, ExportOmission } from './types'
import { formatCsv } from './rfc4180'

export const APPLE_HEADERS = ['Title', 'URL', 'Username', 'Password', 'Notes', 'OTPAuth']

export function exportAppleCsv(options: ExportOptions): ExportReport {
  const { entries, username = 'user' } = options
  const activeEntries = entries.filter((e) => !e.deletedAt)

  const rows: (string | null | undefined)[][] = []
  const omissions: ExportOmission[] = []

  for (const entry of activeEntries) {
    const type = entry.entryType || 'login'

    // Apple Passwords only supports credentials (Title, URL, Username, Password, Notes, OTPAuth)
    if (type !== 'login') {
      omissions.push({
        id: entry.id,
        title: entry.title || 'Sin título',
        entryType: type,
        reason: `Apple Passwords CSV solo admite cuentas y contraseñas web. El elemento tipo "${type}" no puede representarse en este formato.`,
      })
      continue
    }

    // Compose notes: if there are custom fields, append them to notes so they aren't lost
    let notesText = entry.notes || ''
    if (entry.customFields && entry.customFields.length > 0) {
      const cfLines = entry.customFields.map((cf) => `${cf.name}: ${cf.value}`).join('\n')
      notesText = notesText ? `${notesText}\n\n[Campos Adicionales]\n${cfLines}` : `[Campos Adicionales]\n${cfLines}`
    }

    let otpauth = ''
    if (entry.totpSecret) {
      if (entry.totpSecret.startsWith('otpauth://')) {
        otpauth = entry.totpSecret
      } else {
        const cleanSecret = encodeURIComponent(entry.totpSecret.replace(/\s+/g, '').toUpperCase())
        const userPart = encodeURIComponent(entry.username || 'user')
        const issuerPart = encodeURIComponent(entry.title || 'PrivateVault')
        otpauth = `otpauth://totp/${issuerPart}:${userPart}?secret=${cleanSecret}&issuer=${issuerPart}`
      }
    }

    const row = [
      entry.title || '',
      entry.url || '',
      entry.username || '',
      entry.password || '',
      notesText,
      otpauth,
    ]

    rows.push(row)
  }

  const content = formatCsv(APPLE_HEADERS, rows)
  const dateStr = new Date().toISOString().slice(0, 10)
  const filename = `apple-passwords-${username}-${dateStr}.csv`

  return {
    formatId: 'apple-csv',
    formatName: 'Apple Passwords CSV',
    totalEntries: activeEntries.length,
    exportedCount: rows.length,
    omittedCount: omissions.length,
    omissions,
    warnings: [
      'Apple Passwords solo admite credenciales de inicio de sesión con contraseña.',
      omissions.length > 0
        ? `Se han omitido ${omissions.length} elementos (tarjetas, notas, identidades) porque Apple Passwords no los soporta.`
        : 'Todos los elementos son compatibles.',
      'El archivo está en texto plano sin cifrar. No lo abras con Excel y elimínalo permanentemente tras importarlo en Apple Passwords.',
    ],
    files: [
      {
        filename,
        mimeType: 'text/csv;charset=utf-8',
        content,
      },
    ],
  }
}
