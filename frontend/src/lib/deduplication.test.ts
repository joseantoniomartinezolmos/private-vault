import { describe, it } from 'vitest'
import assert from 'node:assert'
import {
  isDuplicateEntry,
  mergeDuplicateEntries,
  deduplicateVault,
  findDuplicatePairs,
  countPotentialDuplicates,
  normalizeDomain,
} from './deduplication'
import type { VaultEntry } from './types'

describe('Phase 6.6: Deduplication Engine', () => {
  it('normalizes domains accurately', () => {
    assert.strictEqual(normalizeDomain('https://www.netflix.com/es/login'), 'netflix.com')
    assert.strictEqual(normalizeDomain('http://login.google.com:8080/auth'), 'login.google.com')
    assert.strictEqual(normalizeDomain('amazon.es'), 'amazon.es')
    assert.strictEqual(normalizeDomain(''), '')
  })

  it('RULE 1: NEVER considers duplicate by same user + same password with different domains', () => {
    const entryA: VaultEntry = {
      id: '1',
      title: 'Netflix',
      username: 'usuario@ejemplo.com',
      password: 'UniversalPassword123!',
      url: 'https://netflix.com',
      notes: '',
      category: 'General',
      createdAt: '',
      updatedAt: '',
    }

    const entryB: VaultEntry = {
      id: '2',
      title: 'Spotify',
      username: 'usuario@ejemplo.com',
      password: 'UniversalPassword123!',
      url: 'https://spotify.com',
      notes: '',
      category: 'General',
      createdAt: '',
      updatedAt: '',
    }

    const entryC: VaultEntry = {
      id: '3',
      title: 'Amazon',
      username: 'usuario@ejemplo.com',
      password: 'UniversalPassword123!',
      url: 'https://amazon.es',
      notes: '',
      category: 'General',
      createdAt: '',
      updatedAt: '',
    }

    assert.strictEqual(isDuplicateEntry(entryA, entryB), false)
    assert.strictEqual(isDuplicateEntry(entryA, entryC), false)
    assert.strictEqual(isDuplicateEntry(entryB, entryC), false)

    // Deduplicate vault should keep all 3 separate entries!
    const res = deduplicateVault([entryA, entryB, entryC])
    assert.strictEqual(res.deduplicated.length, 3)
    assert.strictEqual(res.mergedCount, 0)
  })

  it('RULE 2: Exact duplicate = same type + same normalized domain + same user + same password', () => {
    const entryA: VaultEntry = {
      id: '1',
      title: 'Netflix ES',
      username: 'usuario@ejemplo.com',
      password: 'MyPassword!',
      url: 'https://netflix.com/login',
      notes: 'Nota 1',
      category: 'General',
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
    }

    const entryB: VaultEntry = {
      id: '2',
      title: 'Netflix España',
      username: 'usuario@ejemplo.com',
      password: 'MyPassword!',
      url: 'https://www.netflix.com/browse',
      notes: 'Nota 2',
      category: 'General',
      createdAt: '2025-06-01T00:00:00Z',
      updatedAt: '2025-06-01T00:00:00Z',
    }

    assert.strictEqual(isDuplicateEntry(entryA, entryB), true)

    const res = deduplicateVault([entryA, entryB])
    assert.strictEqual(res.deduplicated.length, 1)
    assert.strictEqual(res.mergedCount, 1)
    assert.strictEqual(res.duplicatesFound, 1)
  })

  it('RULE 3: Notes are NEVER auto-merged, even with identical titles', () => {
    const noteA: VaultEntry = {
      id: 'n1',
      entryType: 'note',
      title: 'Claves del Router',
      username: '',
      password: '',
      url: '',
      notes: 'Clave router vieja: 1234',
      category: 'General',
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
    }

    const noteB: VaultEntry = {
      id: 'n2',
      entryType: 'note',
      title: 'Claves del Router',
      username: '',
      password: '',
      url: '',
      notes: 'Clave router nueva: 5678',
      category: 'General',
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
    }

    assert.strictEqual(isDuplicateEntry(noteA, noteB), false)

    const res = deduplicateVault([noteA, noteB])
    assert.strictEqual(res.deduplicated.length, 2)
    assert.strictEqual(res.mergedCount, 0)
  })

  it('RULE 4: Wifi is only duplicate if SSID AND password match', () => {
    const wifiA: VaultEntry = {
      id: 'w1',
      entryType: 'wifi',
      title: 'MiFibra-Casa',
      username: '',
      password: 'SecretWifiPassword!',
      url: '',
      notes: '',
      category: 'General',
      createdAt: '',
      updatedAt: '',
    }

    const wifiB: VaultEntry = {
      id: 'w2',
      entryType: 'wifi',
      title: 'MiFibra-Casa',
      username: '',
      password: 'DifferentPassword',
      url: '',
      notes: '',
      category: 'General',
      createdAt: '',
      updatedAt: '',
    }

    const wifiC: VaultEntry = {
      id: 'w3',
      entryType: 'wifi',
      title: 'MiFibra-Casa',
      username: '',
      password: 'SecretWifiPassword!',
      url: '',
      notes: '',
      category: 'General',
      createdAt: '',
      updatedAt: '',
    }

    // Different password -> NOT duplicate
    assert.strictEqual(isDuplicateEntry(wifiA, wifiB), false)
    // Same SSID and password -> Duplicate
    assert.strictEqual(isDuplicateEntry(wifiA, wifiC), true)
  })

  it('RULE 5: Trash is excluded and NEVER resurrected', () => {
    const active: VaultEntry = {
      id: 'active-1',
      title: 'GitHub',
      username: 'admin',
      password: 'pwd',
      url: 'https://github.com',
      notes: '',
      category: 'General',
      createdAt: '',
      updatedAt: '',
    }

    const deleted: VaultEntry = {
      id: 'del-1',
      title: 'GitHub',
      username: 'admin',
      password: 'pwd',
      url: 'https://github.com',
      notes: '',
      category: 'General',
      deletedAt: '2026-01-01T00:00:00Z',
      createdAt: '',
      updatedAt: '',
    }

    const res = deduplicateVault([active, deleted])
    assert.strictEqual(res.deduplicated.length, 2)
    assert.strictEqual(res.mergedCount, 0)
    // Deleted item remains deleted (deletedAt preserved)
    const delRes = res.deduplicated.find((e) => e.id === 'del-1')
    assert.ok(delRes?.deletedAt)
  })

  it('RULE 6: Merging preserves discarded passwords into passwordHistory', () => {
    const entryOlder: VaultEntry = {
      id: 'old-1',
      title: 'Banco',
      username: 'admin',
      password: 'OldPassword2024',
      url: 'https://mibank.es',
      notes: 'Nota vieja',
      category: 'General',
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
    }

    const entryNewer: VaultEntry = {
      id: 'new-1',
      title: 'Banco Santander',
      username: 'admin',
      password: 'NewPassword2026',
      url: 'https://mibank.es/login',
      notes: 'Nota nueva',
      category: 'General',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    }

    const { merged } = mergeDuplicateEntries(entryOlder, entryNewer)
    assert.strictEqual(merged.password, 'NewPassword2026')
    assert.strictEqual(merged.passwordHistory?.length, 1)
    assert.strictEqual(merged.passwordHistory?.[0].password, 'OldPassword2024')
    assert.ok(merged.notes?.includes('Nota nueva'))
    assert.ok(merged.notes?.includes('Nota vieja'))
  })

  it('findDuplicatePairs categorizes exact vs potential duplicates for UI tool', () => {
    const exact1: VaultEntry = {
      id: 'e1',
      title: 'Steam',
      username: 'gamer',
      password: 'pwd',
      url: 'https://store.steampowered.com',
      notes: '',
      category: 'General',
      createdAt: '',
      updatedAt: '',
    }

    const exact2: VaultEntry = {
      id: 'e2',
      title: 'Steam Web',
      username: 'gamer',
      password: 'pwd',
      url: 'https://store.steampowered.com/login',
      notes: '',
      category: 'General',
      createdAt: '',
      updatedAt: '',
    }

    const potential: VaultEntry = {
      id: 'e3',
      title: 'Steam App',
      username: 'gamer',
      password: 'DifferentPassword123',
      url: 'https://store.steampowered.com/app',
      notes: '',
      category: 'General',
      createdAt: '',
      updatedAt: '',
    }

    const pairs = findDuplicatePairs([exact1, exact2, potential])
    assert.ok(pairs.some((p) => p.isExact))
    assert.ok(pairs.some((p) => !p.isExact))
  })

  it('merges attachmentIds, totpSecret, favorite and does not collapse distinct cards sharing last 4 digits', () => {
    const older: VaultEntry = {
      id: 'c1',
      title: 'GitHub',
      username: 'dev',
      password: 'same',
      url: 'https://github.com',
      attachmentIds: ['att-1'],
      totpSecret: 'JBSWY3DPEHPK3PXP',
      favorite: true,
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
    }
    const newer: VaultEntry = {
      id: 'c2',
      title: 'GitHub',
      username: 'dev',
      password: 'same',
      url: 'https://github.com',
      attachmentIds: ['att-1', 'att-2'],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    }

    const { merged } = mergeDuplicateEntries(older, newer)
    assert.deepStrictEqual(merged.attachmentIds, ['att-1', 'att-2'])
    assert.strictEqual(merged.totpSecret, 'JBSWY3DPEHPK3PXP')
    assert.strictEqual(merged.favorite, true)

    const cardA: VaultEntry = {
      id: 'card-a',
      entryType: 'card',
      title: 'Visa 1',
      username: '',
      password: '',
      cardholderName: 'Admin',
      cardNumber: '4111111111119999',
      createdAt: '',
      updatedAt: '',
    }
    const cardB: VaultEntry = {
      id: 'card-b',
      entryType: 'card',
      title: 'Visa 2',
      username: '',
      password: '',
      cardholderName: 'Admin',
      cardNumber: '4222222222229999',
      createdAt: '',
      updatedAt: '',
    }
    const cardDedup = deduplicateVault([cardA, cardB])
    assert.strictEqual(cardDedup.deduplicated.length, 2)
  })

  it('preserves older non-empty fields & distinct TOTP on merge and avoids false-positive auto-merges on empty contacts/identities', () => {
    const older: VaultEntry = {
      id: 'm1',
      entryType: 'login',
      title: 'Cloudflare',
      username: 'admin@example.com',
      password: 'SamePassword123!',
      url: 'https://dash.cloudflare.com',
      totpSecret: 'OLDER_TOTP_SECRET',
      customFields: [{ name: 'Recovery', value: 'AAA-111', hidden: true }],
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
    }
    const newer: VaultEntry = {
      id: 'm2',
      entryType: 'login',
      title: 'Cloudflare',
      username: 'admin@example.com',
      password: 'SamePassword123!',
      url: 'https://dash.cloudflare.com',
      totpSecret: 'NEWER_TOTP_SECRET',
      customFields: [{ name: 'Recovery', value: 'BBB-222', hidden: true }],
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    }
    const { merged } = mergeDuplicateEntries(older, newer)
    assert.strictEqual(merged.totpSecret, 'NEWER_TOTP_SECRET')
    assert.ok(merged.customFields?.some((cf) => cf.value === 'OLDER_TOTP_SECRET' && cf.hidden === true))
    assert.strictEqual(merged.customFields?.length, 3)

    const contact1: VaultEntry = { id: 'ct1', entryType: 'contact', title: 'Juan', username: '', password: '', createdAt: '', updatedAt: '' }
    const contact2: VaultEntry = { id: 'ct2', entryType: 'contact', title: 'Juan', username: '', password: '', createdAt: '', updatedAt: '' }
    assert.strictEqual(isDuplicateEntry(contact1, contact2), false)

    const id1: VaultEntry = { id: 'id1', entryType: 'identity', title: 'Pasaporte', username: '', password: '', createdAt: '', updatedAt: '' }
    const id2: VaultEntry = { id: 'id2', entryType: 'identity', title: 'Pasaporte', username: '', password: '', createdAt: '', updatedAt: '' }
    assert.strictEqual(isDuplicateEntry(id1, id2), false)

    assert.strictEqual(countPotentialDuplicates([older], [newer]), 1)
  })
})
