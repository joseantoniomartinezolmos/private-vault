import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  VaultStore,
  serializeEntryPayload,
  deserializeEntryPayload,
  serializeFolderPayload,
  deserializeFolderPayload,
} from './store'
import * as api from './api'
import {
  importAesGcmKey,
  randomBytes,
  encryptRecordPayload,
} from './crypto'
import type { VaultEntry, VaultFolder } from './types'

describe('Phase 3: VaultStore Serialization, Diff, and Yielding Performance', () => {
  it('correctly serializes and rehydrates entry payload without data loss', () => {
    const entry: VaultEntry = {
      id: 'e1',
      entryType: 'login',
      title: 'Test Entry',
      username: 'user1',
      password: 'secretPassword',
      url: 'https://example.com',
      notes: 'some notes',
      category: 'Trabajo',
      folderId: 'f1',
      customFields: [{ name: 'PIN', value: '1234', hidden: true }],
      createdAt: '2026-10-31T10:00:00.000Z',
      updatedAt: '2026-10-31T10:00:00.000Z',
    }

    const serialized = serializeEntryPayload(entry)
    expect(serialized.t).toBe('entry')
    expect(serialized.title).toBe('Test Entry')
    expect(serialized.folderId).toBe('f1')
    expect('cardholderName' in serialized).toBe(false)

    const deserialized = deserializeEntryPayload('e1', serialized, '2026-10-31T10:00:00.000Z')
    expect(deserialized.id).toBe('e1')
    expect(deserialized.title).toBe('Test Entry')
    expect(deserialized.folderId).toBe('f1')
    expect(deserialized.customFields?.length).toBe(1)
    expect(deserialized.cardholderName).toBeUndefined()
  })

  it('correctly serializes and rehydrates folder payload', () => {
    const folder: VaultFolder = {
      id: 'f1',
      name: 'Carpeta Finanzas',
      parentId: null,
      createdAt: '2026-10-31T10:00:00.000Z',
      updatedAt: '2026-10-31T10:00:00.000Z',
    }

    const serialized = serializeFolderPayload(folder)
    expect(serialized.t).toBe('folder')
    expect(serialized.name).toBe('Carpeta Finanzas')
    expect(serialized.parentId).toBeNull()

    const deserialized = deserializeFolderPayload('f1', serialized, '2026-10-31T10:00:00.000Z')
    expect(deserialized.id).toBe('f1')
    expect(deserialized.name).toBe('Carpeta Finanzas')
    expect(deserialized.parentId).toBeNull()
  })

  it('efficiently processes and decrypts 5,000 synthetic records with yielding', async () => {
    const rawKey = randomBytes(32)
    const key = await importAesGcmKey(rawKey)
    const store = new VaultStore()

    const records: { id: string; version: number; enc_v: number; ciphertext_b64: string; nonce_b64: string; updated_at: string; deleted_at: string | null }[] = []

    for (let i = 0; i < 5000; i++) {
      const id = `rec-${i}`
      const payload = {
        t: 'entry' as const,
        id,
        title: `Service ${i}`,
        username: `user_${i}@example.com`,
        password: `password-${i}`,
      }
      const enc = await encryptRecordPayload(key, id, payload)
      records.push({
        id,
        version: 1,
        enc_v: enc.enc_v,
        ciphertext_b64: enc.ciphertext_b64,
        nonce_b64: enc.nonce_b64,
        updated_at: new Date().toISOString(),
        deleted_at: null,
      })
    }

    const t0 = performance.now()
    const result = await store.rehydrateFromV2Records(records, key)
    const elapsed = performance.now() - t0

    expect(result.entries.length).toBe(5000)
    expect(result.unreadableCount).toBe(0)
    expect(elapsed).toBeLessThan(10000) // Decrypts 5,000 items in well under 10s
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('mutateVault serializes concurrent updates against live state and pulls skipped remote revisions', async () => {
    const rawKey = randomBytes(32)
    const key = await importAesGcmKey(rawKey)
    const store = new VaultStore()

    let serverRev = 0
    vi.spyOn(api, 'v2PutRecord').mockImplementation(async (id, payload) => {
      serverRev += 1
      return {
        ok: true,
        id,
        version: payload.base_version + 1,
        revision: serverRev,
        updated_at: new Date().toISOString(),
      }
    })
    const syncSpy = vi.spyOn(api, 'v2Sync').mockResolvedValue({
      records: [],
      next_cursor: null,
      has_more: false,
      current_revision: 10,
    })

    const e1: VaultEntry = {
      id: 'entry-a',
      entryType: 'login',
      title: 'A',
      username: 'u1',
      password: 'p1',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    }
    const e2: VaultEntry = {
      id: 'entry-b',
      entryType: 'login',
      title: 'B',
      username: 'u2',
      password: 'p2',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    }

    // Launch two concurrent mutations; mutateVault must compose them without clobbering e1!
    const [r1, r2] = await Promise.all([
      store.mutateVault(key, (cur) => ({ ...cur, entries: [...cur.entries, e1] })),
      store.mutateVault(key, (cur) => ({ ...cur, entries: [...cur.entries, e2] })),
    ])

    expect(r1.entries.length).toBe(1)
    expect(r2.entries.length).toBe(2)
    expect(Array.from(store.entries.keys()).sort()).toEqual(['entry-a', 'entry-b'])

    // Now simulate a remote revision jump (server jumped from 2 to 10 -> gap!)
    serverRev = 9
    await store.mutateVault(key, (cur) => ({
      ...cur,
      entries: cur.entries.map((e) => (e.id === 'entry-a' ? { ...e, title: 'A Updated' } : e)),
    }))

    expect(syncSpy).toHaveBeenCalled()
  })
})
