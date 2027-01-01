/**
 * RFC 4180 CSV serializer.
 * IMPORTANT:
 * - Does NOT apply anti-formula injection escaping (' in front of =, +, -, @)
 *   to avoid corrupting real user credentials.
 * - Encloses in quotes and escapes internal double quotes (" -> "") if the cell
 *   contains delimiter, quote, CR, or LF.
 * - Uses CRLF (\r\n) line endings as per RFC 4180.
 */
export function escapeCsvCell(cell: string | number | boolean | null | undefined): string {
  if (cell === null || cell === undefined) return ''
  const str = String(cell)
  if (str.includes('"') || str.includes(',') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function formatCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][]): string {
  const headerLine = headers.map(escapeCsvCell).join(',')
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(','))
  return [headerLine, ...dataLines].join('\r\n') + '\r\n'
}
