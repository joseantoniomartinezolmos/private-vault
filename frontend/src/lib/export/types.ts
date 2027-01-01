import type { VaultEntry, VaultFolder } from '../types'

export type ExportFormatId =
  | 'bitwarden-json'
  | 'nordpass-csv'
  | 'apple-csv'
  | 'google-csv'
  | 'bitwarden-csv'
  | 'generic-csv'
  | 'plain-text'

export interface ExportOutputFile {
  filename: string
  mimeType: string
  content: string
}

export interface ExportOmission {
  id: string
  title: string
  entryType: string
  reason: string
}

export interface ExportReport {
  formatId: ExportFormatId
  formatName: string
  totalEntries: number
  exportedCount: number
  omittedCount: number
  omissions: ExportOmission[]
  warnings: string[]
  files: ExportOutputFile[]
}

export interface ExportOptions {
  entries: VaultEntry[]
  folders?: VaultFolder[]
  username?: string
}
