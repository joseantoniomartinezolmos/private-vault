import type { VaultEntry, VaultFolder } from '../types'
import type { ExportReport, ExportOptions } from './types'

export function exportBitwardenJson(options: ExportOptions): ExportReport {
  const { entries, folders = [], username = 'user' } = options
  const activeEntries = entries.filter((e) => !e.deletedAt)

  // Map folders
  const folderMap = new Map<string, { id: string; name: string }>()
  for (const f of folders) {
    if (!f.deletedAt) {
      folderMap.set(f.id, { id: f.id, name: f.name })
    }
  }

  // Also catch any categories that aren't yet in folders array
  for (const e of activeEntries) {
    if (e.category && e.category !== 'General' && !e.folderId) {
      const existing = Array.from(folderMap.values()).find(
        (f) => f.name.toLowerCase() === e.category?.toLowerCase()
      )
      if (!existing) {
        const genId = `folder_${Math.random().toString(36).substring(2, 10)}`
        folderMap.set(genId, { id: genId, name: e.category })
      }
    }
  }

  const bwFolders = Array.from(folderMap.values())

  const items: any[] = []

  for (const entry of activeEntries) {
    // Resolve folderId
    let targetFolderId: string | null = null
    if (entry.folderId && folderMap.has(entry.folderId)) {
      targetFolderId = entry.folderId
    } else if (entry.category && entry.category !== 'General') {
      const match = bwFolders.find((f) => f.name.toLowerCase() === entry.category?.toLowerCase())
      if (match) targetFolderId = match.id
    }

    const type = entry.entryType || 'login'

    // Fields
    const fields = (entry.customFields || []).map((cf) => ({
      name: cf.name,
      value: cf.value,
      type: cf.hidden ? 1 : 0, // 0: Text, 1: Hidden, 2: Boolean
    }))

    // Password History
    const passwordHistory = (entry.passwordHistory || []).map((ph) => ({
      lastUsedDate: ph.changedAt || ph.updatedAt || new Date().toISOString(),
      password: ph.password,
    }))

    // URIs
    const uris: { match: null; uri: string }[] = []
    if (entry.url) {
      uris.push({ match: null, uri: entry.url })
    }
    if (entry.urls && entry.urls.length > 0) {
      for (const u of entry.urls) {
        if (!uris.some((item) => item.uri === u)) {
          uris.push({ match: null, uri: u })
        }
      }
    }

    const baseItem: any = {
      id: entry.id,
      organizationId: null,
      folderId: targetFolderId,
      type: 1, // default login
      name: entry.title || 'Sin título',
      notes: entry.notes || null,
      favorite: !!entry.favorite,
      creationDate: entry.createdAt || null,
      revisionDate: entry.updatedAt || null,
      fields: fields.length > 0 ? fields : undefined,
      passwordHistory: passwordHistory.length > 0 ? passwordHistory : undefined,
    }

    if (type === 'login' || type === 'wifi') {
      baseItem.type = 1
      baseItem.login = {
        uris: uris.length > 0 ? uris : undefined,
        username: entry.username || null,
        password: entry.password || null,
        totp: entry.totpSecret || null,
        passwordRevisionDate: entry.updatedAt || null,
      }
      if (type === 'wifi') {
        fields.push({ name: 'Tipo', value: 'Red Wi-Fi', type: 0 })
        baseItem.fields = fields
      }
    } else if (type === 'note') {
      baseItem.type = 2
      baseItem.secureNote = {
        type: 0,
      }
    } else if (type === 'card') {
      baseItem.type = 3
      baseItem.card = {
        cardholderName: entry.cardholderName || null,
        brand: entry.cardBrand || null,
        number: entry.cardNumber || null,
        expMonth: entry.cardExpiryMonth || null,
        expYear: entry.cardExpiryYear || null,
        code: entry.cardCvv || null,
      }
      if (entry.cardPin) {
        fields.push({ name: 'PIN', value: entry.cardPin, type: 1 })
        baseItem.fields = fields
      }
      if (entry.cardZipCode) {
        fields.push({ name: 'Código Postal', value: entry.cardZipCode, type: 0 })
        baseItem.fields = fields
      }
    } else if (type === 'identity' || type === 'contact') {
      baseItem.type = 4
      const nameParts = (entry.fullName || '').trim().split(/\s+/).filter(Boolean)
      const firstName = nameParts[0] || null
      const lastName = nameParts.slice(1).join(' ') || null
      const docTypeLower = (entry.idDocumentType || '').toLowerCase()
      const isPassport = docTypeLower === 'passport' || docTypeLower === 'pasaporte'
      const isLicense = docTypeLower === 'driver_license' || docTypeLower === 'licencia'

      baseItem.identity = {
        title: null,
        firstName,
        lastName,
        address1: entry.address1 || entry.address || null,
        address2: entry.address2 || null,
        address3: null,
        city: entry.city || null,
        state: entry.stateProvince || null,
        postalCode: entry.zipCode || null,
        country: entry.countryRegion || entry.nationality || null,
        company: null,
        email: entry.username || null,
        phone: entry.phone || null,
        ssn: !isPassport && !isLicense ? entry.idDocumentNumber || null : null,
        username: null,
        passportNumber: isPassport ? entry.idDocumentNumber || null : null,
        licenseNumber: isLicense ? entry.idDocumentNumber || null : null,
      }

      if (type === 'contact') {
        fields.push({ name: 'Tipo', value: 'Contacto', type: 0 })
        baseItem.fields = fields
      }
      if (entry.idDocumentType && !isPassport && !isLicense && entry.idDocumentType !== 'DNI') {
        fields.push({ name: 'Tipo Documento', value: entry.idDocumentType, type: 0 })
        baseItem.fields = fields
      }
      if (entry.dateOfBirth) {
        fields.push({ name: 'Fecha de Nacimiento', value: entry.dateOfBirth, type: 0 })
        baseItem.fields = fields
      }
      if (entry.nationality && entry.countryRegion && entry.nationality !== entry.countryRegion) {
        fields.push({ name: 'Nacionalidad', value: entry.nationality, type: 0 })
        baseItem.fields = fields
      }
    }

    items.push(baseItem)
  }

  const exportObj = {
    encrypted: false,
    folders: bwFolders,
    items,
  }

  const content = JSON.stringify(exportObj, null, 2)
  const dateStr = new Date().toISOString().slice(0, 10)
  const filename = `bitwarden-export-${username}-${dateStr}.json`

  const warnings = [
    'Este archivo contiene todas tus credenciales en texto plano sin cifrar.',
    'No lo abras con editores no seguros ni lo compartas. Elimínalo de forma permanente tras migrar tus datos.',
  ]
  if (activeEntries.some((e) => Boolean(e.attachmentIds?.length))) {
    warnings.push(
      'Nota: los archivos adjuntos binarios no forman parte del formato Bitwarden JSON. Usa la Copia Cifrada de Private Vault si deseas respaldar también adjuntos.'
    )
  }

  return {
    formatId: 'bitwarden-json',
    formatName: 'Bitwarden JSON (Sin pérdidas)',
    totalEntries: activeEntries.length,
    exportedCount: items.length,
    omittedCount: 0,
    omissions: [],
    warnings,
    files: [
      {
        filename,
        mimeType: 'application/json;charset=utf-8',
        content,
      },
    ],
  }
}
