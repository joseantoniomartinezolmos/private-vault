export type EntryType = 'login' | 'note' | 'card' | 'identity' | 'contact' | 'wifi'

export type PasswordHistoryEntry = {
  password: string
  updatedAt: string
  changedAt?: string
}

export type CustomField = {
  name: string
  value: string
  hidden: boolean
}

export type VaultFolder = {
  id: string
  name: string
  parentId: null
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

export type VaultEntry = {
  id: string
  entryType?: EntryType
  title: string
  username: string
  password: string
  url?: string
  urls?: string[]
  notes?: string
  category?: string
  folderId?: string | null
  customFields?: CustomField[]
  importBatchId?: string
  createdAt: string
  updatedAt: string
  passwordUpdatedAt?: string
  attachmentIds?: string[]
  deletedAt?: string // Recycle bin metadata
  passwordHistory?: PasswordHistoryEntry[]
  favorite?: boolean
  totpSecret?: string

  // Campos específicos de 'card'
  cardholderName?: string
  cardNumber?: string
  cardExpiryMonth?: string
  cardExpiryYear?: string
  cardCvv?: string
  cardBrand?: string
  cardPin?: string
  cardZipCode?: string
  cardExpiry?: string

  // Campos específicos de 'identity'
  fullName?: string
  idDocumentNumber?: string
  idDocumentType?: string
  dateOfBirth?: string
  nationality?: string
  address?: string

  // Campos específicos de 'contact'
  phone?: string
  address1?: string
  address2?: string
  city?: string
  stateProvince?: string
  zipCode?: string
  countryRegion?: string
}

export type VaultPlain = {
  entries: VaultEntry[]
  folders?: VaultFolder[]
}
