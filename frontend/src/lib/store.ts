import {
  v2Sync,
  v2PutRecord,
  v2Batch,
  v2DeleteRecord,
  v2RestoreRecord,
  v2GetRecordVersions,
  VersionConflictError,
  type SyncRecord,
  type BatchOperation,
  type RecordVersionOut,
} from './api'
import {
  encryptRecordPayload,
  decryptRecordPayload,
} from './crypto'
import type { EntryType, VaultEntry, VaultFolder } from './types'

export type UnreadableRecord = {
  id: string
  version: number
  revision: number
  enc_v: number
  ciphertext_b64: string
  nonce_b64: string
  updated_at: string
  errorMessage: string
  sizeBytes: number
}

export type RecordMeta = {
  version: number
  revision: number
  hash: string
}

export type VaultDiagnostics = {
  totalRecords: number
  validEntries: number
  validFolders: number
  unreadableCount: number
  lastVerificationTime: string | null
  unreadableDetails: {
    record_id: string
    version: number
    enc_v: number
    sizeBytes: number
    updated_at: string
    errorMessage: string
  }[]
}

function stableStringify(obj: unknown): string {
  if (obj === null || typeof obj !== 'object') {
    return JSON.stringify(obj)
  }
  if (Array.isArray(obj)) {
    return '[' + obj.map(stableStringify).join(',') + ']'
  }
  const keys = Object.keys(obj as Record<string, unknown>).sort()
  const entries = keys.map((k) => `${JSON.stringify(k)}:${stableStringify((obj as Record<string, unknown>)[k])}`)
  return '{' + entries.join(',') + '}'
}

/**
 * Hash determinista de 64 bits (doble FNV-1a de 32 bits en hex de 16 chars)
 * para evitar retener copias JSON completas en RAM por cada registro de recordMeta.
 */
function fastHash64(str: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x050c5d1f
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i)
    h1 ^= ch
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= ch ^ ((i * 0x9e37) & 0xff)
    h2 = Math.imul(h2, 0x85ebca6b)
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0')
}

export function serializeEntryPayload(entry: VaultEntry): Record<string, unknown> {
  const p: Record<string, unknown> = {
    t: 'entry',
    id: entry.id,
    entryType: entry.entryType || 'login',
    title: entry.title,
  }
  if (entry.username) p.username = entry.username
  if (entry.password) p.password = entry.password
  if (entry.url) p.url = entry.url
  if (entry.urls && entry.urls.length > 0) p.urls = entry.urls
  if (entry.notes) p.notes = entry.notes
  if (entry.category && entry.category !== 'General') p.category = entry.category
  if (entry.folderId) p.folderId = entry.folderId
  if (entry.customFields && entry.customFields.length > 0) p.customFields = entry.customFields
  if (entry.importBatchId) p.importBatchId = entry.importBatchId
  if (entry.createdAt) p.createdAt = entry.createdAt
  if (entry.updatedAt) p.updatedAt = entry.updatedAt
  if (entry.passwordUpdatedAt) p.passwordUpdatedAt = entry.passwordUpdatedAt
  if (entry.attachmentIds && entry.attachmentIds.length > 0) p.attachmentIds = entry.attachmentIds
  if (entry.deletedAt) p.deletedAt = entry.deletedAt
  if (entry.passwordHistory && entry.passwordHistory.length > 0) p.passwordHistory = entry.passwordHistory
  if (entry.favorite) p.favorite = true
  if (entry.totpSecret) p.totpSecret = entry.totpSecret
  if (entry.cardholderName) p.cardholderName = entry.cardholderName
  if (entry.cardNumber) p.cardNumber = entry.cardNumber
  if (entry.cardExpiry) p.cardExpiry = entry.cardExpiry
  if (entry.cardExpiryMonth) p.cardExpiryMonth = entry.cardExpiryMonth
  if (entry.cardExpiryYear) p.cardExpiryYear = entry.cardExpiryYear
  if (entry.cardCvv) p.cardCvv = entry.cardCvv
  if (entry.cardBrand) p.cardBrand = entry.cardBrand
  if (entry.cardPin) p.cardPin = entry.cardPin
  if (entry.cardZipCode) p.cardZipCode = entry.cardZipCode
  if (entry.fullName) p.fullName = entry.fullName
  if (entry.idDocumentNumber) p.idDocumentNumber = entry.idDocumentNumber
  if (entry.idDocumentType) p.idDocumentType = entry.idDocumentType
  if (entry.dateOfBirth) p.dateOfBirth = entry.dateOfBirth
  if (entry.nationality) p.nationality = entry.nationality
  if (entry.address) p.address = entry.address
  if (entry.phone) p.phone = entry.phone
  if (entry.address1) p.address1 = entry.address1
  if (entry.address2) p.address2 = entry.address2
  if (entry.city) p.city = entry.city
  if (entry.stateProvince) p.stateProvince = entry.stateProvince
  if (entry.zipCode) p.zipCode = entry.zipCode
  if (entry.countryRegion) p.countryRegion = entry.countryRegion
  return p
}

export function serializeFolderPayload(folder: VaultFolder): Record<string, unknown> {
  return {
    t: 'folder',
    id: folder.id,
    name: folder.name,
    parentId: null,
    createdAt: folder.createdAt,
    updatedAt: folder.updatedAt,
  }
}

export function deserializeEntryPayload(id: string, payload: Record<string, unknown>, updatedAt: string): VaultEntry {
  return {
    id,
    entryType: (payload.entryType as EntryType) || 'login',
    title: String(payload.title || ''),
    username: String(payload.username || ''),
    password: String(payload.password || ''),
    url: String(payload.url || ''),
    urls: Array.isArray(payload.urls) ? (payload.urls as string[]) : (payload.url ? [String(payload.url)] : []),
    notes: String(payload.notes || ''),
    category: String(payload.category || 'General'),
    folderId: payload.folderId ? String(payload.folderId) : null,
    customFields: Array.isArray(payload.customFields) ? (payload.customFields as any[]) : [],
    importBatchId: payload.importBatchId ? String(payload.importBatchId) : undefined,
    createdAt: String(payload.createdAt || updatedAt),
    updatedAt: String(payload.updatedAt || updatedAt),
    passwordUpdatedAt: payload.passwordUpdatedAt ? String(payload.passwordUpdatedAt) : undefined,
    attachmentIds: Array.isArray(payload.attachmentIds) ? (payload.attachmentIds as string[]) : [],
    deletedAt: payload.deletedAt ? String(payload.deletedAt) : undefined,
    passwordHistory: Array.isArray(payload.passwordHistory) ? (payload.passwordHistory as any[]) : [],
    favorite: payload.favorite ? true : undefined,
    totpSecret: payload.totpSecret ? String(payload.totpSecret) : undefined,
    cardholderName: payload.cardholderName ? String(payload.cardholderName) : undefined,
    cardNumber: payload.cardNumber ? String(payload.cardNumber) : undefined,
    cardExpiry: payload.cardExpiry ? String(payload.cardExpiry) : undefined,
    cardExpiryMonth: payload.cardExpiryMonth ? String(payload.cardExpiryMonth) : undefined,
    cardExpiryYear: payload.cardExpiryYear ? String(payload.cardExpiryYear) : undefined,
    cardCvv: payload.cardCvv ? String(payload.cardCvv) : undefined,
    cardBrand: payload.cardBrand ? String(payload.cardBrand) : undefined,
    cardPin: payload.cardPin ? String(payload.cardPin) : undefined,
    cardZipCode: payload.cardZipCode ? String(payload.cardZipCode) : undefined,
    fullName: payload.fullName ? String(payload.fullName) : undefined,
    idDocumentNumber: payload.idDocumentNumber ? String(payload.idDocumentNumber) : undefined,
    idDocumentType: payload.idDocumentType ? String(payload.idDocumentType) : undefined,
    dateOfBirth: payload.dateOfBirth ? String(payload.dateOfBirth) : undefined,
    nationality: payload.nationality ? String(payload.nationality) : undefined,
    address: payload.address ? String(payload.address) : undefined,
    phone: payload.phone ? String(payload.phone) : undefined,
    address1: payload.address1 ? String(payload.address1) : undefined,
    address2: payload.address2 ? String(payload.address2) : undefined,
    city: payload.city ? String(payload.city) : undefined,
    stateProvince: payload.stateProvince ? String(payload.stateProvince) : undefined,
    zipCode: payload.zipCode ? String(payload.zipCode) : undefined,
    countryRegion: payload.countryRegion ? String(payload.countryRegion) : undefined,
  }
}

export function deserializeFolderPayload(id: string, payload: Record<string, unknown>, updatedAt: string): VaultFolder {
  return {
    id,
    name: String(payload.name || ''),
    parentId: null,
    createdAt: String(payload.createdAt || updatedAt),
    updatedAt: String(payload.updatedAt || updatedAt),
  }
}

export class VaultStore {
  entries: Map<string, VaultEntry> = new Map()
  folders: Map<string, VaultFolder> = new Map()
  unreadableRecords: Map<string, UnreadableRecord> = new Map()
  recordMeta: Map<string, RecordMeta> = new Map()
  currentRevision: number = 0
  lastVerificationTime: string | null = null
  private opQueue: Promise<unknown> = Promise.resolve()

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.opQueue.then(fn, fn)
    this.opQueue = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }

  clear(): void {
    this.entries.clear()
    this.folders.clear()
    this.unreadableRecords.clear()
    this.recordMeta.clear()
    this.currentRevision = 0
    this.lastVerificationTime = null
  }

  loadAll(
    cryptoKey: CryptoKey,
    onProgress?: (loaded: number, total?: number) => void,
  ): Promise<{
    entries: VaultEntry[]
    folders: VaultFolder[]
    unreadableCount: number
    revision: number
  }> {
    return this.enqueue(() => this._loadAll(cryptoKey, onProgress))
  }

  private async _loadAll(
    cryptoKey: CryptoKey,
    onProgress?: (loaded: number, total?: number) => void,
  ): Promise<{
    entries: VaultEntry[]
    folders: VaultFolder[]
    unreadableCount: number
    revision: number
  }> {
    this.clear()

    const allRecords: SyncRecord[] = []
    let cursor: string | undefined = undefined
    let hasMore = true
    let maxRevision = 0

    while (hasMore) {
      const resp = await v2Sync(0, cursor)
      allRecords.push(...resp.records)
      maxRevision = Math.max(maxRevision, resp.current_revision)
      hasMore = resp.has_more
      cursor = resp.next_cursor || undefined
    }

    this.currentRevision = maxRevision

    const res = await this.rehydrateFromV2Records(allRecords, cryptoKey, onProgress)
    return {
      ...res,
      revision: this.currentRevision,
    }
  }

  async rehydrateFromV2Records(
    records: (SyncRecord | { id: string; version: number; enc_v: number; ciphertext_b64: string; nonce_b64: string; updated_at: string; deleted?: boolean; deleted_at?: string | null; revision?: number })[],
    cryptoKey: CryptoKey,
    onProgress?: (loaded: number, total?: number) => void
  ): Promise<{ entries: VaultEntry[]; folders: VaultFolder[]; unreadableCount: number }> {
    const activeRecords = records.filter((r) => !r.deleted && !('deleted_at' in r && r.deleted_at))
    const BATCH = 25
    let processed = 0

    for (let i = 0; i < activeRecords.length; i += BATCH) {
      if (i > 0 && i % 50 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0))
        if (onProgress) onProgress(processed, activeRecords.length)
      }

      const slice = activeRecords.slice(i, i + BATCH)
      const results = await Promise.all(
        slice.map(async (rec) => {
          try {
            const payload = await decryptRecordPayload<Record<string, unknown>>(
              cryptoKey,
              rec.id,
              rec.ciphertext_b64,
              rec.nonce_b64,
              rec.enc_v,
            )
            return { ok: true as const, rec, payload }
          } catch (err) {
            return { ok: false as const, rec, err }
          }
        }),
      )

      for (const item of results) {
        const rec = item.rec
        if (item.ok) {
          const payload = item.payload
          const type = payload.t || (payload.name && !payload.title ? 'folder' : 'entry')
          if (type === 'folder') {
            const folder = deserializeFolderPayload(rec.id, payload, rec.updated_at)
            this.folders.set(rec.id, folder)
            this.recordMeta.set(rec.id, {
              version: rec.version,
              revision: rec.revision || 1,
              hash: fastHash64(stableStringify(serializeFolderPayload(folder))),
            })
          } else {
            const entry = deserializeEntryPayload(rec.id, payload, rec.updated_at)
            this.entries.set(rec.id, entry)
            this.recordMeta.set(rec.id, {
              version: rec.version,
              revision: rec.revision || 1,
              hash: fastHash64(stableStringify(serializeEntryPayload(entry))),
            })
          }
        } else {
          const err = item.err
          const approxBytes = Math.round((rec.ciphertext_b64.length * 3) / 4)
          this.unreadableRecords.set(rec.id, {
            id: rec.id,
            version: rec.version,
            revision: rec.revision || 1,
            enc_v: rec.enc_v,
            ciphertext_b64: rec.ciphertext_b64,
            nonce_b64: rec.nonce_b64,
            updated_at: rec.updated_at,
            errorMessage: err instanceof Error ? err.message : String(err),
            sizeBytes: approxBytes,
          })
          this.recordMeta.set(rec.id, {
            version: rec.version,
            revision: rec.revision || 1,
            hash: 'UNREADABLE',
          })
        }
        processed++
      }
    }

    this.lastVerificationTime = new Date().toISOString()
    if (onProgress) onProgress(processed, activeRecords.length)

    return {
      entries: Array.from(this.entries.values()),
      folders: Array.from(this.folders.values()),
      unreadableCount: this.unreadableRecords.size,
    }
  }

  applyRemote(
    cryptoKey: CryptoKey,
    sinceRevision?: number,
  ): Promise<{
    changed: boolean
    entries: VaultEntry[]
    folders: VaultFolder[]
    unreadableCount: number
    revision: number
  }> {
    return this.enqueue(() => this._applyRemote(cryptoKey, sinceRevision))
  }

  private async _applyRemote(
    cryptoKey: CryptoKey,
    sinceRevision?: number,
  ): Promise<{
    changed: boolean
    entries: VaultEntry[]
    folders: VaultFolder[]
    unreadableCount: number
    revision: number
  }> {
    const since = sinceRevision !== undefined ? sinceRevision : this.currentRevision
    const remoteRecords: SyncRecord[] = []
    let cursor: string | undefined = undefined
    let hasMore = true
    let maxRevision = since

    while (hasMore) {
      const resp = await v2Sync(since, cursor)
      remoteRecords.push(...resp.records)
      maxRevision = Math.max(maxRevision, resp.current_revision)
      hasMore = resp.has_more
      cursor = resp.next_cursor || undefined
    }

    this.currentRevision = maxRevision
    if (remoteRecords.length === 0) {
      return {
        changed: false,
        entries: Array.from(this.entries.values()),
        folders: Array.from(this.folders.values()),
        unreadableCount: this.unreadableRecords.size,
        revision: this.currentRevision,
      }
    }

    for (let i = 0; i < remoteRecords.length; i++) {
      const rec = remoteRecords[i]
      if (i > 0 && i % 50 === 0) {
        await new Promise((resolve) => setTimeout(resolve, 0))
      }

      if (rec.deleted) {
        this.entries.delete(rec.id)
        this.folders.delete(rec.id)
        this.unreadableRecords.delete(rec.id)
        this.recordMeta.set(rec.id, {
          version: rec.version,
          revision: rec.revision,
          hash: 'DELETED',
        })
        continue
      }

      try {
        const payload = await decryptRecordPayload<Record<string, unknown>>(
          cryptoKey,
          rec.id,
          rec.ciphertext_b64,
          rec.nonce_b64,
          rec.enc_v,
        )

        const type = payload.t || (payload.name && !payload.title ? 'folder' : 'entry')
        if (type === 'folder') {
          const folder = deserializeFolderPayload(rec.id, payload, rec.updated_at)
          this.folders.set(rec.id, folder)
          this.recordMeta.set(rec.id, {
            version: rec.version,
            revision: rec.revision,
            hash: fastHash64(stableStringify(serializeFolderPayload(folder))),
          })
        } else {
          const entry = deserializeEntryPayload(rec.id, payload, rec.updated_at)
          this.entries.set(rec.id, entry)
          this.recordMeta.set(rec.id, {
            version: rec.version,
            revision: rec.revision,
            hash: fastHash64(stableStringify(serializeEntryPayload(entry))),
          })
        }
        this.unreadableRecords.delete(rec.id)
      } catch (err) {
        const approxBytes = Math.round((rec.ciphertext_b64.length * 3) / 4)
        this.unreadableRecords.set(rec.id, {
          id: rec.id,
          version: rec.version,
          revision: rec.revision,
          enc_v: rec.enc_v,
          ciphertext_b64: rec.ciphertext_b64,
          nonce_b64: rec.nonce_b64,
          updated_at: rec.updated_at,
          errorMessage: err instanceof Error ? err.message : String(err),
          sizeBytes: approxBytes,
        })
        this.recordMeta.set(rec.id, {
          version: rec.version,
          revision: rec.revision,
          hash: 'UNREADABLE',
        })
      }
    }

    return {
      changed: true,
      entries: Array.from(this.entries.values()),
      folders: Array.from(this.folders.values()),
      unreadableCount: this.unreadableRecords.size,
      revision: this.currentRevision,
    }
  }

  private async advanceRevisionOrPull(cryptoKey: CryptoKey, serverRevision: number): Promise<void> {
    if (serverRevision <= this.currentRevision) return
    if (serverRevision === this.currentRevision + 1) {
      this.currentRevision = serverRevision
      return
    }
    // Gap detected: another device wrote revisions between this.currentRevision and serverRevision.
    // Keep pre-gap revision and pull remote changes so no remote records are ever skipped.
    await this._applyRemote(cryptoKey)
  }

  getSnapshot(): { entries: VaultEntry[]; folders: VaultFolder[]; revision: number } {
    return {
      entries: Array.from(this.entries.values()),
      folders: Array.from(this.folders.values()),
      revision: this.currentRevision,
    }
  }

  /**
   * Executes a vault mutation against LIVE store state inside the serialized queue,
   * eliminating stale React closure deletions when background sync or rapid actions race.
   */
  mutateVault(
    cryptoKey: CryptoKey,
    updater: (current: { entries: VaultEntry[]; folders: VaultFolder[] }) => {
      entries: VaultEntry[]
      folders?: VaultFolder[]
    },
  ): Promise<{
    entries: VaultEntry[]
    folders: VaultFolder[]
    revision: number
  }> {
    return this.enqueue(async () => {
      const current = {
        entries: Array.from(this.entries.values()),
        folders: Array.from(this.folders.values()),
      }
      const next = updater(current)
      return this._syncVaultAdapter(cryptoKey, next)
    })
  }

  syncVaultAdapter(
    cryptoKey: CryptoKey,
    next: { entries: VaultEntry[]; folders?: VaultFolder[] },
  ): Promise<{
    entries: VaultEntry[]
    folders: VaultFolder[]
    revision: number
  }> {
    return this.enqueue(() => this._syncVaultAdapter(cryptoKey, next))
  }

  private async _syncVaultAdapter(
    cryptoKey: CryptoKey,
    next: { entries: VaultEntry[]; folders?: VaultFolder[] },
  ): Promise<{
    entries: VaultEntry[]
    folders: VaultFolder[]
    revision: number
  }> {
    const nextEntriesMap = new Map<string, VaultEntry>()
    for (const e of next.entries) {
      nextEntriesMap.set(e.id, e)
    }

    const nextFoldersMap = new Map<string, VaultFolder>()
    if (next.folders) {
      for (const f of next.folders) {
        nextFoldersMap.set(f.id, f)
      }
    } else {
      // Retain current folders if not specified
      for (const [id, f] of this.folders.entries()) {
        nextFoldersMap.set(id, f)
      }
    }

    type PlannedOp = {
      op: 'put' | 'delete'
      id: string
      baseVersion: number
      payload?: Record<string, unknown>
      targetObj?: VaultEntry | VaultFolder
      hash?: string
    }

    const plannedOps: PlannedOp[] = []

    // 1. Detect folder changes & additions FIRST so entries never reference uncreated folders on partial batch failures
    for (const [id, folder] of nextFoldersMap.entries()) {
      const payload = serializeFolderPayload(folder)
      const hash = fastHash64(stableStringify(payload))
      const meta = this.recordMeta.get(id)

      if (!meta || meta.hash === 'DELETED') {
        plannedOps.push({ op: 'put', id, baseVersion: 0, payload, targetObj: folder, hash })
      } else if (meta.hash !== hash && meta.hash !== 'UNREADABLE') {
        plannedOps.push({ op: 'put', id, baseVersion: meta.version, payload, targetObj: folder, hash })
      }
    }

    // 2. Detect entry changes & additions
    for (const [id, entry] of nextEntriesMap.entries()) {
      const payload = serializeEntryPayload(entry)
      const hash = fastHash64(stableStringify(payload))
      const meta = this.recordMeta.get(id)

      if (!meta || meta.hash === 'DELETED') {
        // New entry or re-inserting a previously tombstoned ID (e.g. backup restore)
        plannedOps.push({ op: 'put', id, baseVersion: 0, payload, targetObj: entry, hash })
      } else if (meta.hash !== hash && meta.hash !== 'UNREADABLE') {
        // Updated entry
        plannedOps.push({ op: 'put', id, baseVersion: meta.version, payload, targetObj: entry, hash })
      }
    }

    // 3. Detect deletions (records in recordMeta that are neither in nextEntries nor in nextFolders)
    for (const [id, meta] of this.recordMeta.entries()) {
      if (meta.hash === 'DELETED') continue
      if (!nextEntriesMap.has(id) && !nextFoldersMap.has(id) && !this.unreadableRecords.has(id)) {
        plannedOps.push({ op: 'delete', id, baseVersion: meta.version })
      }
    }

    if (plannedOps.length === 0) {
      return {
        entries: Array.from(this.entries.values()),
        folders: Array.from(this.folders.values()),
        revision: this.currentRevision,
      }
    }

    // Single operation optimization: PUT or DELETE directly
    if (plannedOps.length === 1) {
      const single = plannedOps[0]
      if (single.op === 'put') {
        const enc = await encryptRecordPayload(cryptoKey, single.id, single.payload!)
        try {
          const res = await v2PutRecord(single.id, {
            ciphertext_b64: enc.ciphertext_b64,
            nonce_b64: enc.nonce_b64,
            enc_v: enc.enc_v,
            base_version: single.baseVersion,
          })

          this.recordMeta.set(single.id, {
            version: res.version,
            revision: res.revision,
            hash: single.hash!,
          })
          if (single.payload!.t === 'folder') {
            this.folders.set(single.id, single.targetObj as VaultFolder)
          } else {
            this.entries.set(single.id, single.targetObj as VaultEntry)
          }
          await this.advanceRevisionOrPull(cryptoKey, res.revision)
        } catch (err) {
          if (err instanceof VersionConflictError) {
            if (err.currentRecord) {
              const resolved = await this.tryResolveConflict(cryptoKey, single, err.currentRecord)
              if (resolved) {
                return {
                  entries: Array.from(this.entries.values()),
                  folders: Array.from(this.folders.values()),
                  revision: this.currentRevision,
                }
              }
            }
            await this._applyRemote(cryptoKey).catch(() => {})
          }
          throw err
        }
      } else {
        try {
          const res = await v2DeleteRecord(single.id, single.baseVersion)
          this.entries.delete(single.id)
          this.folders.delete(single.id)
          this.recordMeta.set(single.id, {
            version: res.version,
            revision: res.revision,
            hash: 'DELETED',
          })
          await this.advanceRevisionOrPull(cryptoKey, res.revision)
        } catch (err) {
          await this._applyRemote(cryptoKey).catch(() => {})
          throw err
        }
      }

      return {
        entries: Array.from(this.entries.values()),
        folders: Array.from(this.folders.values()),
        revision: this.currentRevision,
      }
    }

    // Batch operations: chunk by BOTH op count (<= 500) AND payload size (<= 6 MiB, under 8 MiB backend cap)
    const BATCH_LIMIT = 500
    const MAX_BATCH_BYTES = 6 * 1024 * 1024

    let cursor = 0
    while (cursor < plannedOps.length) {
      const slice: PlannedOp[] = []
      const batchOperations: BatchOperation[] = []
      let approxBytes = 64

      while (cursor < plannedOps.length && slice.length < BATCH_LIMIT) {
        const op = plannedOps[cursor]
        let wireOp: BatchOperation
        if (op.op === 'put') {
          const enc = await encryptRecordPayload(cryptoKey, op.id, op.payload!)
          wireOp = {
            op: 'upsert',
            id: op.id,
            base_version: op.baseVersion,
            ciphertext_b64: enc.ciphertext_b64,
            nonce_b64: enc.nonce_b64,
            enc_v: enc.enc_v,
          }
        } else {
          wireOp = {
            op: 'delete',
            id: op.id,
            base_version: op.baseVersion,
          }
        }
        const opSize = (wireOp.ciphertext_b64?.length ?? 0) + 180
        if (slice.length > 0 && approxBytes + opSize > MAX_BATCH_BYTES) {
          break
        }
        slice.push(op)
        batchOperations.push(wireOp)
        approxBytes += opSize
        cursor++
      }

      try {
        const res = await v2Batch({ operations: batchOperations })

        // Apply changes to in-memory state using exact server versions when returned
        for (const op of slice) {
          const newVer = res.versions?.[op.id] ?? op.baseVersion + 1
          if (op.op === 'put') {
            this.recordMeta.set(op.id, {
              version: newVer,
              revision: res.current_revision,
              hash: op.hash!,
            })
            if (op.payload!.t === 'folder') {
              this.folders.set(op.id, op.targetObj as VaultFolder)
            } else {
              this.entries.set(op.id, op.targetObj as VaultEntry)
            }
          } else {
            this.entries.delete(op.id)
            this.folders.delete(op.id)
            this.recordMeta.set(op.id, {
              version: newVer,
              revision: res.current_revision,
              hash: 'DELETED',
            })
          }
        }
        await this.advanceRevisionOrPull(cryptoKey, res.current_revision)
      } catch (err) {
        await this._applyRemote(cryptoKey).catch(() => {})
        throw err
      }
    }

    return {
      entries: Array.from(this.entries.values()),
      folders: Array.from(this.folders.values()),
      revision: this.currentRevision,
    }
  }

  private async tryResolveConflict(
    cryptoKey: CryptoKey,
    planned: { id: string; baseVersion: number; payload?: Record<string, unknown>; targetObj?: VaultEntry | VaultFolder },
    currentRemote: SyncRecord,
  ): Promise<boolean> {
    if (!planned.payload || planned.payload.t !== 'entry') return false

    try {
      const remotePayload = await decryptRecordPayload<Record<string, unknown>>(
        cryptoKey,
        currentRemote.id,
        currentRemote.ciphertext_b64,
        currentRemote.nonce_b64,
        currentRemote.enc_v,
      )

      const baseObj = this.entries.get(planned.id)
      const basePayload = baseObj ? serializeEntryPayload(baseObj) : {}
      const local = planned.payload
      const remote = remotePayload
      const merged: Record<string, unknown> = { ...remote }

      const allKeys = new Set([...Object.keys(basePayload), ...Object.keys(local), ...Object.keys(remote)])
      const skipKeys = new Set(['t', 'id', 'updatedAt', 'createdAt'])

      let hasOverlap = false
      for (const f of allKeys) {
        if (skipKeys.has(f)) continue
        const baseStr = stableStringify(basePayload[f] ?? null)
        const localStr = stableStringify(local[f] ?? null)
        const remoteStr = stableStringify(remote[f] ?? null)

        const localChanged = localStr !== baseStr
        const remoteChanged = remoteStr !== baseStr

        if (localChanged && remoteChanged && localStr !== remoteStr) {
          hasOverlap = true
          break
        }
        if (localChanged) {
          if (local[f] === undefined) {
            delete merged[f]
          } else {
            merged[f] = local[f]
          }
        }
      }

      if (hasOverlap) {
        return false
      }
      merged.updatedAt = new Date().toISOString()

      // Re-apply merged with updated base_version
      const enc = await encryptRecordPayload(cryptoKey, planned.id, merged)
      const res = await v2PutRecord(planned.id, {
        ciphertext_b64: enc.ciphertext_b64,
        nonce_b64: enc.nonce_b64,
        enc_v: enc.enc_v,
        base_version: currentRemote.version,
      })

      const rehydrated = deserializeEntryPayload(planned.id, merged, res.updated_at)
      this.entries.set(planned.id, rehydrated)
      this.recordMeta.set(planned.id, {
        version: res.version,
        revision: res.revision,
        hash: fastHash64(stableStringify(serializeEntryPayload(rehydrated))),
      })
      await this.advanceRevisionOrPull(cryptoKey, res.revision)
      return true
    } catch {
      return false
    }
  }

  restoreRecordVersion(
    cryptoKey: CryptoKey,
    recordId: string,
    version: number,
  ): Promise<VaultEntry | VaultFolder> {
    return this.enqueue(async () => {
      const versions = await v2GetRecordVersions(recordId)
      const targetVer = versions.find((v) => v.version === version)
      if (!targetVer) {
        throw new Error('No se encontró la versión solicitada')
      }

      const payload = await decryptRecordPayload<Record<string, unknown>>(
        cryptoKey,
        recordId,
        targetVer.ciphertext_b64,
        targetVer.nonce_b64,
        targetVer.enc_v,
      )

      const res = await v2RestoreRecord(recordId, version)

      if (payload.t === 'folder') {
        const folder = deserializeFolderPayload(recordId, payload, res.updated_at || targetVer.created_at)
        this.folders.set(recordId, folder)
        this.recordMeta.set(recordId, {
          version: res.version,
          revision: res.revision,
          hash: fastHash64(stableStringify(serializeFolderPayload(folder))),
        })
        await this.advanceRevisionOrPull(cryptoKey, res.revision)
        return folder
      } else {
        const entry = deserializeEntryPayload(recordId, payload, res.updated_at || targetVer.created_at)
        this.entries.set(recordId, entry)
        this.recordMeta.set(recordId, {
          version: res.version,
          revision: res.revision,
          hash: fastHash64(stableStringify(serializeEntryPayload(entry))),
        })
        await this.advanceRevisionOrPull(cryptoKey, res.revision)
        return entry
      }
    })
  }

  async getRecordVersions(
    cryptoKey: CryptoKey,
    recordId: string,
  ): Promise<{ version: number; created_at: string; payload: Record<string, unknown> | null; error?: string }[]> {
    const rawVersions = await v2GetRecordVersions(recordId)
    const result: { version: number; created_at: string; payload: Record<string, unknown> | null; error?: string }[] = []

    for (const v of rawVersions) {
      try {
        const payload = await decryptRecordPayload<Record<string, unknown>>(
          cryptoKey,
          recordId,
          v.ciphertext_b64,
          v.nonce_b64,
          v.enc_v,
        )
        result.push({
          version: v.version,
          created_at: v.created_at,
          payload,
        })
      } catch (err) {
        result.push({
          version: v.version,
          created_at: v.created_at,
          payload: null,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }
    return result
  }

  getDiagnostics(): VaultDiagnostics {
    return {
      totalRecords: this.entries.size + this.folders.size + this.unreadableRecords.size,
      validEntries: this.entries.size,
      validFolders: this.folders.size,
      unreadableCount: this.unreadableRecords.size,
      lastVerificationTime: this.lastVerificationTime,
      unreadableDetails: Array.from(this.unreadableRecords.values()).map((r) => ({
        record_id: r.id,
        version: r.version,
        enc_v: r.enc_v,
        sizeBytes: r.sizeBytes,
        updated_at: r.updated_at,
        errorMessage: r.errorMessage,
      })),
    }
  }

  exportUnreadableRecordsJson(): string {
    const exportData = {
      exported_at: new Date().toISOString(),
      unreadable_count: this.unreadableRecords.size,
      records: Array.from(this.unreadableRecords.values()),
    }
    return JSON.stringify(exportData, null, 2)
  }
}

export const vaultStore = new VaultStore()
