import type { EntryType, PasswordHistoryEntry, VaultEntry, CustomField } from './types'

/**
 * Normaliza un dominio web para comparaciones (ignora http, https, www, rutas, puertos).
 * Ejemplo: "https://www.netflix.com/es/login" -> "netflix.com"
 */
export function normalizeDomain(url: string): string {
  if (!url) return ''
  try {
    let clean = url.trim().toLowerCase()
    if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
      clean = 'https://' + clean
    }
    const parsed = new URL(clean)
    return parsed.hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return url
      .trim()
      .toLowerCase()
      .replace(/^(https?:\/\/)?(www\.)?/, '')
      .split('/')[0]
      .split(':')[0]
  }
}

/**
 * Normaliza texto eliminando acentos, espacios extras y signos de puntuación comunes.
 */
export function normalizeText(str: string): string {
  if (!str) return ''
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[._\-/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
}

/**
 * Normaliza números de tarjeta o teléfono extrayendo únicamente los dígitos.
 */
export function extractDigits(str: string): string {
  return (str || '').replace(/\D/g, '')
}

/**
 * Obtiene el timestamp más reciente de una entrada en milisegundos.
 */
export function getEntryTimestamp(entry: Partial<VaultEntry>): number {
  const dates = [entry.updatedAt, entry.passwordUpdatedAt, entry.createdAt]
  let maxTime = 0
  for (const d of dates) {
    if (d) {
      const t = new Date(d).getTime()
      if (!isNaN(t) && t > maxTime) {
        maxTime = t
      }
    }
  }
  return maxTime
}

/**
 * Evalúa si dos entradas son duplicadas según las reglas estrictas de la Fase 6.6:
 * 1. NUNCA es duplicado por "mismo usuario + misma contraseña" con dominios distintos.
 * 2. Exacto = mismo tipo + mismo dominio normalizado + mismo usuario + misma contraseña.
 *    Posible = mismo dominio y usuario, contraseña distinta.
 * 3. Notas: NUNCA se consideran duplicadas automáticamente.
 * 4. Wifi: solo si coinciden SSID y contraseña.
 */
export function isDuplicateEntry(a: Partial<VaultEntry>, b: Partial<VaultEntry>): boolean {
  if (!a || !b) return false

  const typeA: EntryType = a.entryType || 'login'
  const typeB: EntryType = b.entryType || 'login'

  // Si los tipos son distintos, NUNCA son duplicados
  if (typeA !== typeB) return false

  // Notas: NUNCA se consideran duplicadas automáticamente
  if (typeA === 'note') return false

  if (typeA === 'login') {
    const domainA = normalizeDomain(a.url || '')
    const domainB = normalizeDomain(b.url || '')
    const userA = normalizeText(a.username || '')
    const userB = normalizeText(b.username || '')

    // Do not treat two empty-user, empty-password entries on the same domain as duplicates
    if (!userA && !userB && !(a.password || '') && !(b.password || '')) {
      return false
    }

    // Si ambos tienen dominio, DEBEN coincidir
    if (domainA && domainB) {
      return domainA === domainB && userA === userB
    }

    // Si ninguno tiene dominio, comparar título normalizado y usuario
    if (!domainA && !domainB) {
      const titleA = normalizeText(a.title || '')
      const titleB = normalizeText(b.title || '')
      return titleA.length > 0 && titleA === titleB && userA === userB
    }

    // Un dominio vs no dominio: no son duplicados
    return false
  }

  if (typeA === 'card') {
    const numA = extractDigits(a.cardNumber || '')
    const numB = extractDigits(b.cardNumber || '')
    return Boolean(numA && numB && numA === numB)
  }

  if (typeA === 'wifi') {
    const ssidA = normalizeText(a.title || '')
    const ssidB = normalizeText(b.title || '')
    return ssidA.length > 0 && ssidA === ssidB && (a.password || '') === (b.password || '')
  }

  if (typeA === 'identity') {
    const docA = normalizeText(a.idDocumentNumber || '')
    const docB = normalizeText(b.idDocumentNumber || '')
    return Boolean(docA && docB && docA === docB)
  }

  if (typeA === 'contact') {
    const phoneA = extractDigits(a.phone || '')
    const phoneB = extractDigits(b.phone || '')
    const nameA = normalizeText(a.fullName || a.title || '')
    const nameB = normalizeText(b.fullName || b.title || '')
    if (phoneA && phoneB && phoneA.length >= 6 && phoneA === phoneB) {
      return !nameA || !nameB || nameA === nameB
    }
    const emailA = normalizeText(a.username || '')
    const emailB = normalizeText(b.username || '')
    if (emailA.includes('@') && emailB.includes('@')) return emailA === emailB
  }

  return false
}

/**
 * Obtiene la clave de agrupación O(n) por tipo|dominio|usuario.
 */
function getDeduplicationKey(entry: Partial<VaultEntry>): string | null {
  const type: EntryType = entry.entryType || 'login'

  // Notas nunca se agrupan
  if (type === 'note') return null

  if (type === 'login') {
    const domain = normalizeDomain(entry.url || '')
    const user = normalizeText(entry.username || '')
    if (!user && !(entry.password || '')) return null
    if (domain) {
      return `login:${domain}:${user}`
    }
    const title = normalizeText(entry.title || '')
    if (title) {
      return `login:title:${title}:${user}`
    }
    return null
  }

  if (type === 'card') {
    const num = extractDigits(entry.cardNumber || '')
    if (num) return `card:${num}`
    return null
  }

  if (type === 'wifi') {
    const ssid = normalizeText(entry.title || '')
    if (ssid) return `wifi:${ssid}:${entry.password || ''}`
    return null
  }

  if (type === 'identity') {
    const docNum = normalizeText(entry.idDocumentNumber || '')
    if (docNum) return `identity:doc:${docNum}`
    return null
  }

  if (type === 'contact') {
    const phone = extractDigits(entry.phone || '')
    const name = normalizeText(entry.fullName || entry.title || '')
    if (phone && phone.length >= 6 && name) return `contact:phone:${phone}:${name}`
    const email = normalizeText(entry.username || '')
    if (email.includes('@')) return `contact:email:${email}`
    return null
  }

  return null
}

export function countPotentialDuplicates(
  existing: VaultEntry[],
  incoming: Partial<VaultEntry>[],
): number {
  const activeExistingKeys = new Set<string>()
  for (const e of existing) {
    if (e.deletedAt) continue
    const key = getDeduplicationKey(e)
    if (key) activeExistingKeys.add(key)
  }
  let count = 0
  for (const imp of incoming) {
    const key = getDeduplicationKey(imp)
    if (key && activeExistingKeys.has(key)) count++
  }
  return count
}

export interface DuplicatePair {
  primary: VaultEntry
  secondary: VaultEntry
  isExact: boolean
  reason: string
}

/**
 * Busca pares duplicados para la herramienta visual de resolución de duplicados.
 */
export function findDuplicatePairs(entries: VaultEntry[]): DuplicatePair[] {
  const active = entries.filter((e) => !e.deletedAt)
  const map = new Map<string, VaultEntry[]>()

  for (const entry of active) {
    const key = getDeduplicationKey(entry)
    if (!key) continue
    const group = map.get(key)
    if (group) group.push(entry)
    else map.set(key, [entry])
  }

  const pairs: DuplicatePair[] = []

  for (const group of map.values()) {
    if (group.length < 2) continue

    for (let i = 0; i < group.length - 1; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]
        const b = group[j]

        const samePassword = (a.password || '') === (b.password || '')
        const isExact = samePassword

        pairs.push({
          primary: getEntryTimestamp(a) >= getEntryTimestamp(b) ? a : b,
          secondary: getEntryTimestamp(a) >= getEntryTimestamp(b) ? b : a,
          isExact,
          reason: isExact
            ? 'Mismo tipo, dominio/servicio, usuario y contraseña idéntica'
            : 'Mismo tipo, dominio/servicio y usuario, pero contraseñas distintas',
        })
      }
    }
  }

  return pairs
}

export interface MergeResult {
  merged: VaultEntry
}

/**
 * Fusiona dos entradas duplicadas preservando todos los campos e historial.
 */
export function mergeDuplicateEntries(a: VaultEntry, b: VaultEntry): MergeResult {
  const timeA = getEntryTimestamp(a)
  const timeB = getEntryTimestamp(b)

  const newer = timeA >= timeB ? a : b
  const older = timeA >= timeB ? b : a

  const history: PasswordHistoryEntry[] = [
    ...(newer.passwordHistory || []),
    ...(older.passwordHistory || []),
  ]

  if (older.password && older.password !== newer.password) {
    if (!history.some((h) => h.password === older.password)) {
      history.push({
        password: older.password,
        updatedAt: older.passwordUpdatedAt || older.updatedAt || older.createdAt || new Date().toISOString(),
      })
    }
  }

  const uniqueHistory: PasswordHistoryEntry[] = []
  const seenPasswords = new Set<string>()
  if (newer.password) seenPasswords.add(newer.password)

  for (const item of history) {
    if (!seenPasswords.has(item.password)) {
      seenPasswords.add(item.password)
      uniqueHistory.push(item)
    }
  }

  const urls: string[] = []
  const addUrl = (u?: string) => {
    if (u && !urls.includes(u)) urls.push(u)
  }
  addUrl(newer.url)
  addUrl(older.url)
  for (const u of newer.urls || []) addUrl(u)
  for (const u of older.urls || []) addUrl(u)

  const customFields: CustomField[] = [...(newer.customFields || [])]
  for (const f of older.customFields || []) {
    const sameNameAndVal = customFields.some(
      (cf) => cf.name.toLowerCase() === f.name.toLowerCase() && cf.value === f.value,
    )
    if (!sameNameAndVal) {
      const sameNameDiffVal = customFields.some((cf) => cf.name.toLowerCase() === f.name.toLowerCase())
      customFields.push(
        sameNameDiffVal ? { ...f, name: `${f.name} (anterior)` } : f,
      )
    }
  }

  // Preserve distinct older totpSecret without silent loss
  if (newer.totpSecret && older.totpSecret && newer.totpSecret !== older.totpSecret) {
    if (!customFields.some((cf) => cf.value === older.totpSecret)) {
      customFields.push({ name: 'TOTP alternativo', value: older.totpSecret, hidden: true })
    }
  }

  // Preserve existing notes without losing either
  let finalNotes = newer.notes || ''
  if (older.notes && older.notes !== newer.notes) {
    finalNotes = finalNotes ? `${finalNotes}\n\n[Nota combinada]: ${older.notes}` : older.notes
  }

  const attachmentIds = Array.from(
    new Set([...(newer.attachmentIds || []), ...(older.attachmentIds || [])]),
  )

  const merged: VaultEntry = {
    ...older,
    ...newer,
    id: older.id, // preserve existing id
    title: newer.title || older.title || 'Sin título',
    username: newer.username || older.username || '',
    password: newer.password || older.password || '',
    urls: urls.length > 0 ? urls : undefined,
    url: urls[0] || newer.url || older.url || '',
    passwordHistory: uniqueHistory.length > 0 ? uniqueHistory : undefined,
    customFields: customFields.length > 0 ? customFields : [],
    attachmentIds: attachmentIds.length > 0 ? attachmentIds : undefined,
    totpSecret: newer.totpSecret || older.totpSecret,
    favorite: Boolean(newer.favorite || older.favorite),
    notes: finalNotes,
    folderId: newer.folderId || older.folderId || null,
    cardholderName: newer.cardholderName || older.cardholderName,
    cardBrand: newer.cardBrand || older.cardBrand,
    cardNumber: newer.cardNumber || older.cardNumber,
    cardCvv: newer.cardCvv || older.cardCvv,
    cardPin: newer.cardPin || older.cardPin,
    cardExpiry: newer.cardExpiry || older.cardExpiry,
    cardExpiryMonth: newer.cardExpiryMonth || older.cardExpiryMonth,
    cardExpiryYear: newer.cardExpiryYear || older.cardExpiryYear,
    cardZipCode: newer.cardZipCode || older.cardZipCode,
    fullName: newer.fullName || older.fullName,
    idDocumentType: newer.idDocumentType || older.idDocumentType,
    idDocumentNumber: newer.idDocumentNumber || older.idDocumentNumber,
    dateOfBirth: newer.dateOfBirth || older.dateOfBirth,
    nationality: newer.nationality || older.nationality,
    address: newer.address || older.address,
    phone: newer.phone || older.phone,
    address1: newer.address1 || older.address1,
    address2: newer.address2 || older.address2,
    city: newer.city || older.city,
    stateProvince: newer.stateProvince || older.stateProvince,
    zipCode: newer.zipCode || older.zipCode,
    countryRegion: newer.countryRegion || older.countryRegion,
    updatedAt: new Date().toISOString(),
  }

  return { merged }
}

/**
 * Deduplica un vault completo. Solo fusiona duplicados EXACTOS (misma contraseña en mismo servicio).
 * Excluye la papelera (nunca resucita entradas borradas).
 */
export function deduplicateVault(entries: VaultEntry[]): {
  deduplicated: VaultEntry[]
  mergedCount: number
  duplicatesFound: number
} {
  const active: VaultEntry[] = []
  const trash: VaultEntry[] = []

  for (const e of entries) {
    if (e.deletedAt) trash.push(e)
    else active.push(e)
  }

  const map = new Map<string, VaultEntry[]>()
  const unkeyed: VaultEntry[] = []

  for (const entry of active) {
    const key = getDeduplicationKey(entry)
    if (!key) {
      unkeyed.push(entry)
      continue
    }
    const group = map.get(key)
    if (group) group.push(entry)
    else map.set(key, [entry])
  }

  const deduplicated: VaultEntry[] = [...unkeyed]
  let mergedCount = 0
  let duplicatesFound = 0

  for (const group of map.values()) {
    if (group.length === 1) {
      deduplicated.push(group[0])
      continue
    }

    // Agrupar por contraseña exacta
    const byPwd = new Map<string, VaultEntry[]>()
    for (const item of group) {
      const pwd = item.password || ''
      const sub = byPwd.get(pwd)
      if (sub) sub.push(item)
      else byPwd.set(pwd, [item])
    }

    for (const subGroup of byPwd.values()) {
      if (subGroup.length === 1) {
        deduplicated.push(subGroup[0])
      } else {
        duplicatesFound += subGroup.length - 1
        mergedCount += subGroup.length - 1

        let current = subGroup[0]
        for (let i = 1; i < subGroup.length; i++) {
          current = mergeDuplicateEntries(current, subGroup[i]).merged
        }
        deduplicated.push(current)
      }
    }
  }

  deduplicated.push(...trash)

  return {
    deduplicated,
    mergedCount,
    duplicatesFound,
  }
}

/**
 * Fusión de importación aditiva.
 * Regla 6.5.2: La importación es aditiva: no fusiona nada por defecto.
 */
export function smartMergeVaultEntries(
  existingEntries: VaultEntry[],
  importedEntries: Partial<VaultEntry>[]
): {
  nextEntries: VaultEntry[]
  addedCount: number
  updatedCount: number
  duplicateCount: number
} {
  const nextEntries = [...existingEntries]
  let addedCount = 0

  for (const imp of importedEntries) {
    const fullEntry: VaultEntry = {
      id: imp.id || crypto.randomUUID(),
      title: imp.title || 'Sin título',
      username: imp.username || '',
      password: imp.password || '',
      url: imp.url || '',
      urls: imp.urls,
      notes: imp.notes || '',
      category: imp.category || 'General',
      folderId: imp.folderId ?? null,
      customFields: imp.customFields ?? [],
      entryType: imp.entryType || 'login',
      createdAt: imp.createdAt || new Date().toISOString(),
      updatedAt: imp.updatedAt || new Date().toISOString(),
      ...imp,
    }

    nextEntries.push(fullEntry)
    addedCount++
  }

  return {
    nextEntries,
    addedCount,
    updatedCount: 0,
    duplicateCount: 0,
  }
}
