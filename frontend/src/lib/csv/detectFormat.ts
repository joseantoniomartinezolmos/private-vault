import { stripBom, parseCsvRows, normalizeHeader } from './core'

export type DetectedImportFormat =
  | 'nordpass'
  | 'bitwarden-json'
  | 'bitwarden-csv'
  | 'apple'
  | 'google'
  | 'firefox'
  | 'lastpass'
  | 'onepassword'
  | 'keepass'
  | 'protonpass'
  | 'dashlane'
  | 'bitwarden-encrypted'
  | 'private-vault-backup'
  | 'unknown'

export function detectFormat(rawText: string): DetectedImportFormat {
  const text = stripBom(rawText).trim()
  if (!text) return 'unknown'

  // 1. JSON check: Encrypted Bitwarden, Private Vault encrypted backup, or Bitwarden unencrypted JSON
  if (text.startsWith('{')) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>
      if (obj.encrypted === true) {
        return 'bitwarden-encrypted'
      }
      if (
        obj.vault_ciphertext_b64 ||
        obj.schema_version ||
        obj.vault_ciphertext ||
        obj.is_admin_backup ||
        obj.format === 'private-vault-backup-v2' ||
        obj.format === 'private-vault-backup-v1' ||
        (Array.isArray(obj.records) && obj.records.length > 0 && obj.records[0]?.ciphertext_b64)
      ) {
        return 'private-vault-backup'
      }
      if (obj.items && Array.isArray(obj.items)) {
        return 'bitwarden-json'
      }
    } catch {
      // Not valid JSON, continue with CSV checks
    }
  }

  // 2. CSV checks
  const rows = parseCsvRows(text)
  if (rows.length === 0) return 'unknown'

  const headers = rows[0].map(normalizeHeader)
  const headerSet = new Set(headers)

  // Bitwarden CSV
  if (
    headerSet.has('loginusername') ||
    headerSet.has('loginpassword') ||
    headerSet.has('loginuri') ||
    (headerSet.has('folder') && headerSet.has('type') && headerSet.has('favorite') && headerSet.has('loginpassword'))
  ) {
    return 'bitwarden-csv'
  }

  // Proton Pass CSV (check before compact NordPass because both use name/type/note)
  if (
    headerSet.has('vault') &&
    headerSet.has('name') &&
    (headerSet.has('totp') || headerSet.has('createtime') || headerSet.has('modifytime'))
  ) {
    return 'protonpass'
  }

  // NordPass CSV (full 24-col export or compact name/url/username/password/note/folder/type)
  if (
    headerSet.has('customfields') ||
    headerSet.has('cardholdername') ||
    headerSet.has('additionalurls') ||
    headerSet.has('sharedfolder') ||
    (headerSet.has('folder') && headerSet.has('type') && headerSet.has('cardnumber')) ||
    (headerSet.has('name') && headerSet.has('type') && (headerSet.has('note') || headerSet.has('folder')) && !headerSet.has('loginusername') && !headerSet.has('vault'))
  ) {
    return 'nordpass'
  }

  // Dashlane CSV (credentials.csv or securenotes.csv)
  if (
    headerSet.has('username2') ||
    headerSet.has('username3') ||
    headerSet.has('otpsecret') ||
    (headerSet.has('category') && headerSet.has('title') && headerSet.has('url') && headerSet.has('password') && headerSet.has('note')) ||
    (headers.length === 2 && headerSet.has('title') && headerSet.has('note'))
  ) {
    return 'dashlane'
  }

  // 1Password CSV (classic & 1Password 8: Title,Url/Website,Username,Password,OTPAuth,Favorite,Archived,Type,Tags/Vault,Notes)
  if (
    (headerSet.has('title') && headerSet.has('type') && (headerSet.has('favorite') || headerSet.has('tags') || headerSet.has('vault'))) ||
    (headerSet.has('title') && headerSet.has('password') && (headerSet.has('archived') || headerSet.has('favorite') || headerSet.has('tags'))) ||
    (headerSet.has('title') && headerSet.has('website') && headerSet.has('username') && headerSet.has('password'))
  ) {
    return 'onepassword'
  }

  // KeePassXC / KeePass 2 CSV
  if (
    (headerSet.has('group') && headerSet.has('title') && headerSet.has('username') && headerSet.has('password')) ||
    (headerSet.has('account') && headerSet.has('loginname') && headerSet.has('website'))
  ) {
    return 'keepass'
  }

  // Firefox CSV
  if (
    headerSet.has('httprealm') ||
    headerSet.has('formactionorigin') ||
    headerSet.has('timepasswordchanged')
  ) {
    return 'firefox'
  }

  // LastPass CSV
  if (headerSet.has('grouping') || (headerSet.has('extra') && headerSet.has('fav'))) {
    return 'lastpass'
  }

  // Apple Passwords CSV (EN & ES headers)
  if (
    headerSet.has('otpauth') ||
    headerSet.has('codigodeverificacion') ||
    (headerSet.has('titulo') && headerSet.has('url') && (headerSet.has('nombredeusuario') || headerSet.has('usuario'))) ||
    (headerSet.has('title') && headerSet.has('url') && headerSet.has('username') && headerSet.has('password') && headerSet.has('notes'))
  ) {
    return 'apple'
  }

  // Google / Chrome / Android / Edge CSV
  if (
    (headerSet.has('name') || headerSet.has('nombre')) &&
    headerSet.has('url') &&
    (headerSet.has('username') || headerSet.has('usuario')) &&
    (headerSet.has('password') || headerSet.has('contrasena'))
  ) {
    return 'google'
  }

  return 'unknown'
}
