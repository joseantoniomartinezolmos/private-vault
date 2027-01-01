export type EntryType = 'login' | 'note' | 'card' | 'identity' | 'contact' | 'wifi'

export type PasswordHistoryEntry = {
  password: string
  updatedAt: string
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
  favorite?: boolean
  totpSecret?: string
  customFields?: { name: string; value: string; hidden: boolean }[]
  createdAt: string
  updatedAt: string
  passwordUpdatedAt?: string
  attachmentIds?: string[]
  deletedAt?: string
  passwordHistory?: PasswordHistoryEntry[]

  // Card specific fields
  cardholderName?: string
  cardNumber?: string
  cardExpiryMonth?: string
  cardExpiryYear?: string
  cardCvv?: string
  cardBrand?: string
  cardPin?: string
  cardZipCode?: string
  cardExpiry?: string

  // Identity specific fields
  fullName?: string
  idDocumentNumber?: string
  idDocumentType?: string
  dateOfBirth?: string
  nationality?: string
  address?: string

  // Contact specific fields
  phone?: string
  address1?: string
  address2?: string
  city?: string
  stateProvince?: string
  zipCode?: string
  countryRegion?: string
}

export type VaultFolder = {
  id: string
  name: string
  createdAt: string
  updatedAt: string
}

export type VaultPlain = {
  entries: VaultEntry[]
  folders?: VaultFolder[]
}

export type PinVaultData = {
  saltB64: string
  ciphertextB64: string
  nonceB64: string
}

export type StoredAccount = {
  accountId: string        // `${backendUrl}::${username}`
  backendUrl: string
  username: string
  sessionId: string         // bearer token of this account
  pinData: PinVaultData | null
  avatarInitial: string
}
