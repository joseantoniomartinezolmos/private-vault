import type { ExportFormatId, ExportOptions, ExportReport, ExportOutputFile } from './types'
import { exportBitwardenJson } from './bitwardenJson'
import { exportNordPassCsv } from './nordpassCsv'
import { exportAppleCsv } from './appleCsv'
import { exportGoogleCsv } from './googleCsv'
import { exportBitwardenCsv } from './bitwardenCsv'
import { exportGenericCsv } from './genericCsv'
import { vaultEntriesToFormattedText } from './plainText'
import { saveOrDownloadFile } from '../saveFile'

export * from './types'
export * from './rfc4180'
export { exportBitwardenJson } from './bitwardenJson'
export { exportNordPassCsv } from './nordpassCsv'
export { exportAppleCsv } from './appleCsv'
export { exportGoogleCsv } from './googleCsv'
export { exportBitwardenCsv } from './bitwardenCsv'
export { exportGenericCsv } from './genericCsv'

export function exportVault(format: ExportFormatId, options: ExportOptions): ExportReport {
  switch (format) {
    case 'bitwarden-json':
      return exportBitwardenJson(options)
    case 'nordpass-csv':
      return exportNordPassCsv(options)
    case 'apple-csv':
      return exportAppleCsv(options)
    case 'google-csv':
      return exportGoogleCsv(options)
    case 'bitwarden-csv':
      return exportBitwardenCsv(options)
    case 'generic-csv':
      return exportGenericCsv(options)
    case 'plain-text': {
      const { entries, username = 'user' } = options
      const activeEntries = entries.filter((e) => !e.deletedAt)
      const text = vaultEntriesToFormattedText(activeEntries, username)
      const dateStr = new Date().toISOString().slice(0, 10)
      return {
        formatId: 'plain-text',
        formatName: 'Texto Plano Estructurado (.txt)',
        totalEntries: activeEntries.length,
        exportedCount: activeEntries.length,
        omittedCount: 0,
        omissions: [],
        warnings: [
          'Este informe incluye todas tus entradas, notas y contraseñas legibles.',
          'Es un archivo sin cifrar pensado para lectura o impresión. Mantenlo en un lugar seguro y destrúyelo tras su uso.',
        ],
        files: [
          {
            filename: `private-vault-${username}-completo-${dateStr}.txt`,
            mimeType: 'text/plain;charset=utf-8',
            content: text,
          },
        ],
      }
    }
    default:
      throw new Error(`Formato de exportación desconocido: ${format}`)
  }
}

/**
 * Triggers a browser download for a given generated file.
 */
export async function triggerFileDownload(file: ExportOutputFile): Promise<void> {
  await saveOrDownloadFile(file.filename, file.content, file.mimeType)
}
