import type { VaultEntry } from '../types'

export interface ImportWarning {
  row: number
  reason: string
}

export interface ImportPreviewReport {
  format: string
  totalRows: number
  validEntries: number
  byType: Record<string, number>
  foldersToCreate: string[]
  skippedRows: ImportWarning[]
  unmappedCellsCount: number
  potentialDuplicatesCount: number
  manualWarnings: string[]
}

export interface ParseResult {
  entries: Partial<VaultEntry>[]
  folders: string[] // folder names to create
  report: ImportPreviewReport
}

/**
 * Removes UTF-8 BOM if present (\uFEFF)
 */
export function stripBom(text: string): string {
  if (text.charCodeAt(0) === 0xfeff) {
    return text.slice(1)
  }
  return text
}

/**
 * Normalizes all line endings (CRLF \r\n and classic Mac \r) to standard LF \n
 */
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
}

/**
 * Autodetects the CSV delimiter by counting occurrences on the first non-empty line
 */
export function detectDelimiter(firstLine: string): ',' | ';' | '\t' {
  let inQuotes = false
  let commas = 0
  let semicolons = 0
  let tabs = 0

  for (let i = 0; i < firstLine.length; i++) {
    const char = firstLine[i]
    if (char === '"') {
      inQuotes = !inQuotes
    } else if (!inQuotes) {
      if (char === ',') commas++
      else if (char === ';') semicolons++
      else if (char === '\t') tabs++
    }
  }

  if (tabs > commas && tabs > semicolons) return '\t'
  if (semicolons > commas) return ';'
  return ','
}

/**
 * Normalizes header string: removes accents, whitespace, quotes, symbols, lowercase
 * e.g. "Código Postal" -> "codigopostal"
 */
export function normalizeHeader(h: string): string {
  return h
    .trim()
    .replace(/^["']|["']$/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

/**
 * RFC 4180 compliant CSV parser state machine that handles:
 * - Escaped quotes ("" -> ")
 * - Commas, semicolons, or tabs inside quoted fields
 * - Multiline text inside quoted fields (e.g. notes)
 */
export function parseCsvRows(csvText: string, customDelimiter?: string): string[][] {
  const clean = stripBom(csvText)
  const normalized = normalizeLineEndings(clean).replace(/^(?:[ \t]*\n)+/, '')
  if (!normalized.trim()) return []

  const firstLine = normalized.split('\n').find((l) => l.trim().length > 0) || ''
  const delimiter = customDelimiter || detectDelimiter(firstLine)

  const rows: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false

  let i = 0
  const len = normalized.length

  while (i < len) {
    const char = normalized[i]

    if (inQuotes) {
      if (char === '"') {
        // Lookahead for double quote escape ""
        if (i + 1 < len && normalized[i + 1] === '"') {
          currentField += '"'
          i += 2
          continue
        } else {
          // Closing quote
          inQuotes = false
          i++
          continue
        }
      } else {
        currentField += char
        i++
        continue
      }
    } else {
      if (char === '"' && currentField.trim().length === 0) {
        currentField = ''
        inQuotes = true
        i++
        continue
      } else if (char === delimiter) {
        currentRow.push(currentField)
        currentField = ''
        i++
        continue
      } else if (char === '\n') {
        currentRow.push(currentField)
        // Only push row if it contains at least one non-empty field or multiple fields
        if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0].trim() !== '')) {
          rows.push(currentRow)
        }
        currentRow = []
        currentField = ''
        i++
        continue
      } else {
        currentField += char
        i++
        continue
      }
    }
  }

  // Final flush
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField)
    if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0].trim() !== '')) {
      rows.push(currentRow)
    }
  }

  return rows
}
