import { detectFormat, type DetectedImportFormat } from './detectFormat'
import { parseNordPass } from './parsers/nordpass'
import { parseApple } from './parsers/apple'
import { parseGoogle } from './parsers/google'
import { parseBitwarden } from './parsers/bitwarden'
import { parseFirefox } from './parsers/firefox'
import { parseLastPass } from './parsers/lastpass'
import { parseOnePassword } from './parsers/onepassword'
import { parseKeePass } from './parsers/keepass'
import { parseProtonPass } from './parsers/protonpass'
import { parseDashlane } from './parsers/dashlane'
import type { ParseResult } from './core'

export * from './core'
export * from './detectFormat'
export { parseNordPass } from './parsers/nordpass'
export { parseApple } from './parsers/apple'
export { parseGoogle } from './parsers/google'
export { parseBitwarden } from './parsers/bitwarden'
export { parseFirefox } from './parsers/firefox'
export { parseLastPass } from './parsers/lastpass'
export { parseOnePassword } from './parsers/onepassword'
export { parseKeePass } from './parsers/keepass'
export { parseProtonPass } from './parsers/protonpass'
export { parseDashlane } from './parsers/dashlane'

export function parseUniversal(rawText: string, forcedFormat?: DetectedImportFormat): ParseResult {
  const format = forcedFormat && forcedFormat !== 'unknown' ? forcedFormat : detectFormat(rawText)

  switch (format) {
    case 'bitwarden-encrypted':
      throw new Error(
        'Este archivo JSON de Bitwarden está cifrado. Exporta tus datos desde Bitwarden en formato JSON sin cifrar para poder importarlos.',
      )
    case 'private-vault-backup':
      throw new Error(
        'Este archivo es una copia de seguridad cifrada de Private Vault. Restáurala desde Ajustes → Copias → Restaurar Backup Cifrado.',
      )
    case 'nordpass':
      return parseNordPass(rawText)
    case 'bitwarden-json':
    case 'bitwarden-csv':
      return parseBitwarden(rawText)
    case 'apple':
      return parseApple(rawText)
    case 'google':
      return parseGoogle(rawText)
    case 'firefox':
      return parseFirefox(rawText)
    case 'lastpass':
      return parseLastPass(rawText)
    case 'onepassword':
      return parseOnePassword(rawText)
    case 'keepass':
      return parseKeePass(rawText)
    case 'protonpass':
      return parseProtonPass(rawText)
    case 'dashlane':
      return parseDashlane(rawText)
    default:
      throw new Error(
        'No se pudo identificar el formato del archivo. Formatos admitidos: NordPass, Bitwarden (CSV/JSON), Apple Passwords, Google Chrome/Edge, Firefox, LastPass, 1Password, KeePassXC, Proton Pass y Dashlane.',
      )
  }
}
