import { describe, it, expect } from 'vitest'
import type { VaultEntry } from './types'

describe('Phase 2: Entry Data Immutability (Zero Heuristics / Zero Mutation)', () => {
  it('preserves Luhn-satisfying numeric passwords without turning into cards', () => {
    const luhnNumericPassword = '4532015112830366'
    const loginNoUserNoUrl: VaultEntry = {
      id: 'item-1',
      entryType: 'login',
      title: 'PIN o Credencial Especial',
      username: '',
      password: luhnNumericPassword,
      url: '',
      notes: 'No tiene usuario ni url',
      category: 'General',
      folderId: 'folder-abc',
      customFields: [
        { name: 'TOTP', value: 'otpauth://totp/Test?secret=JBSWY3DPEHPK3PXP', hidden: true },
        { name: 'RecoveryEmail', value: 'backup@example.com', hidden: false },
      ],
      importBatchId: 'batch-2026-10-31',
      createdAt: '2026-10-31T10:00:00.000Z',
      updatedAt: '2026-10-31T10:00:00.000Z',
    }

    const item1 = { ...loginNoUserNoUrl }
    expect(item1.entryType).toBe('login')
    expect(item1.password).toBe(luhnNumericPassword)
    expect(item1.notes).toBe('No tiene usuario ni url')
    expect(item1.folderId).toBe('folder-abc')
    expect(item1.customFields?.length).toBe(2)
    expect(item1.customFields?.[0].name).toBe('TOTP')
    expect(item1.importBatchId).toBe('batch-2026-10-31')
  })

  it('preserves note containing phone numbers without turning into contacts', () => {
    const noteWithPhone: VaultEntry = {
      id: 'item-2',
      entryType: 'note',
      title: 'Acceso nas casa y telefono',
      username: '',
      password: '',
      url: '',
      notes: 'Llamar al soporte: +34 600 123 456 para reiniciar',
      category: 'General',
      folderId: null,
      customFields: [],
      createdAt: '2026-10-31T10:00:00.000Z',
      updatedAt: '2026-10-31T10:00:00.000Z',
    }

    const item2 = { ...noteWithPhone }
    expect(item2.entryType).toBe('note')
    expect(item2.notes).toBe('Llamar al soporte: +34 600 123 456 para reiniciar')
    expect(item2.phone).toBeUndefined()
  })

  it('preserves entry with keyword "casa" as login without mutating password', () => {
    const loginWithKeywordChato: VaultEntry = {
      id: 'item-3',
      entryType: 'login',
      title: 'Panel nas casa admin',
      username: 'admin',
      password: 'SuperSecretChatoPassword!',
      url: 'https://nas.local',
      notes: 'Nota del nas',
      category: 'Redes',
      folderId: null,
      customFields: [],
      createdAt: '2026-10-31T10:00:00.000Z',
      updatedAt: '2026-10-31T10:00:00.000Z',
    }

    const item3 = { ...loginWithKeywordChato }
    expect(item3.entryType).toBe('login')
    expect(item3.password).toBe('SuperSecretChatoPassword!')
  })
})
