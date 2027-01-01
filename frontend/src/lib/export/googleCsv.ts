import type { VaultEntry } from '../types'
import type { ExportReport, ExportOptions, ExportOmission, ExportOutputFile } from './types'
import { formatCsv } from './rfc4180'

export const GOOGLE_HEADERS = ['name', 'url', 'username', 'password', 'note']
export const GOOGLE_MAX_PER_FILE = 3000

export function exportGoogleCsv(options: ExportOptions): ExportReport {
  const { entries, username = 'user' } = options
  const activeEntries = entries.filter((e) => !e.deletedAt)

  const rows: (string | null | undefined)[][] = []
  const omissions: ExportOmission[] = []

  for (const entry of activeEntries) {
    const type = entry.entryType || 'login'

    // Google Passwords CSV only supports web logins
    if (type !== 'login') {
      omissions.push({
        id: entry.id,
        title: entry.title || 'Sin título',
        entryType: type,
        reason: `Google Chrome Passwords CSV solo admite cuentas web y contraseñas. El elemento tipo "${type}" no puede representarse.`,
      })
      continue
    }

    let noteText = entry.notes || ''
    if (entry.customFields && entry.customFields.length > 0) {
      const cfLines = entry.customFields.map((cf) => `${cf.name}: ${cf.value}`).join('\n')
      noteText = noteText ? `${noteText}\n\n[Campos Adicionales]\n${cfLines}` : `[Campos Adicionales]\n${cfLines}`
    }

    const row = [
      entry.title || '',
      entry.url || '',
      entry.username || '',
      entry.password || '',
      noteText,
    ]

    rows.push(row)
  }

  // Split into files if exceeding GOOGLE_MAX_PER_FILE (3,000 items)
  const files: ExportOutputFile[] = []
  const dateStr = new Date().toISOString().slice(0, 10)

  if (rows.length <= GOOGLE_MAX_PER_FILE) {
    files.push({
      filename: `google-chrome-passwords-${username}-${dateStr}.csv`,
      mimeType: 'text/csv;charset=utf-8',
      content: formatCsv(GOOGLE_HEADERS, rows),
    })
  } else {
    const totalParts = Math.ceil(rows.length / GOOGLE_MAX_PER_FILE)
    for (let part = 0; part < totalParts; part++) {
      const chunk = rows.slice(part * GOOGLE_MAX_PER_FILE, (part + 1) * GOOGLE_MAX_PER_FILE)
      files.push({
        filename: `google-chrome-passwords-${username}-${dateStr}-parte${part + 1}-de-${totalParts}.csv`,
        mimeType: 'text/csv;charset=utf-8',
        content: formatCsv(GOOGLE_HEADERS, chunk),
      })
    }
  }

  const warnings = [
    'Google Passwords limita la importación a 3.000 elementos por archivo.',
    files.length > 1
      ? `Tus ${rows.length} elementos se han dividido automáticamente en ${files.length} archivos para cumplir con el límite de Google.`
      : 'Archivo generado dentro de los límites de Google.',
    omissions.length > 0
      ? `Se han omitido ${omissions.length} elementos (tarjetas, notas, identidades) porque Google no los admite en este archivo.`
      : 'Todos los elementos son compatibles.',
    'El archivo está en texto plano sin cifrar. No lo abras con Excel y bórralo tras importarlo en Chrome.',
  ]

  return {
    formatId: 'google-csv',
    formatName: 'Google Chrome CSV',
    totalEntries: activeEntries.length,
    exportedCount: rows.length,
    omittedCount: omissions.length,
    omissions,
    warnings,
    files,
  }
}
