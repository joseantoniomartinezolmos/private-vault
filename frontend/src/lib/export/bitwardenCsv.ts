import type { VaultEntry, VaultFolder } from '../types'
import type { ExportReport, ExportOptions, ExportOmission } from './types'
import { formatCsv } from './rfc4180'

export const BITWARDEN_CSV_HEADERS = [
  'folder',
  'favorite',
  'type',
  'name',
  'notes',
  'fields',
  'reprompt',
  'login_uri',
  'login_username',
  'login_password',
  'login_totp',
]

export function exportBitwardenCsv(options: ExportOptions): ExportReport {
  const { entries, folders = [], username = 'user' } = options
  const activeEntries = entries.filter((e) => !e.deletedAt)

  const folderIdToName = new Map<string, string>()
  for (const f of folders) {
    if (!f.deletedAt && f.name) {
      folderIdToName.set(f.id, f.name)
    }
  }

  const rows: (string | null | undefined)[][] = []
  const omissions: ExportOmission[] = []

  for (const entry of activeEntries) {
    const type = entry.entryType || 'login'

    let folderName = ''
    if (entry.folderId && folderIdToName.has(entry.folderId)) {
      folderName = folderIdToName.get(entry.folderId)!
    } else if (entry.category && entry.category !== 'General') {
      folderName = entry.category
    }

    if (type !== 'login' && type !== 'note' && type !== 'wifi') {
      omissions.push({
        id: entry.id,
        title: entry.title || 'Sin título',
        entryType: type,
        reason: `El formato CSV de Bitwarden solo soporta credenciales y notas seguras. Las tarjetas e identidades deben exportarse usando Bitwarden JSON.`,
      })
      continue
    }

    const bwType = type === 'note' ? 'note' : 'login'
    const favorite = entry.favorite ? '1' : '0'

    // Fields string (collapse newlines inside value so Bitwarden CSV stays line-aligned)
    let fieldsStr = ''
    if (entry.customFields && entry.customFields.length > 0) {
      fieldsStr = entry.customFields
        .map((cf) => `${cf.name}: ${String(cf.value ?? '').replace(/\r?\n/g, ' ')}`)
        .join('\n')
    }

    const allUrls: string[] = []
    if (entry.url) allUrls.push(entry.url)
    for (const u of entry.urls || []) {
      if (u && !allUrls.includes(u)) allUrls.push(u)
    }

    const row = [
      folderName,
      favorite,
      bwType,
      entry.title || '',
      entry.notes || '',
      fieldsStr,
      '0', // reprompt
      bwType === 'note' ? '' : allUrls.join(','),
      bwType === 'note' ? '' : entry.username || '',
      bwType === 'note' ? '' : entry.password || '',
      bwType === 'note' ? '' : entry.totpSecret || '',
    ]

    rows.push(row)
  }

  const content = formatCsv(BITWARDEN_CSV_HEADERS, rows)
  const dateStr = new Date().toISOString().slice(0, 10)
  const filename = `bitwarden-export-${username}-${dateStr}.csv`

  return {
    formatId: 'bitwarden-csv',
    formatName: 'Bitwarden CSV',
    totalEntries: activeEntries.length,
    exportedCount: rows.length,
    omittedCount: omissions.length,
    omissions,
    warnings: [
      'El CSV de Bitwarden solo soporta logins y notas seguras.',
      omissions.length > 0
        ? `Se han omitido ${omissions.length} elementos (tarjetas o identidades). Para una exportación sin pérdidas usa Bitwarden JSON.`
        : 'Todos los elementos son compatibles.',
      'El archivo está en texto plano sin cifrar. No lo abras con Excel y elimínalo tras usarlo.',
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
