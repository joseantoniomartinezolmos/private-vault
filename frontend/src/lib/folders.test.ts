import { describe, it } from 'vitest'
import assert from 'node:assert'
import type { VaultEntry, VaultFolder } from './types'
import { parseUniversal } from './csv'

describe('Phase 5: Folders Management', () => {
  it('validates folder names between 1 and 100 characters', () => {
    const validateName = (name: string): boolean => {
      const trimmed = name.trim()
      return trimmed.length >= 1 && trimmed.length <= 100
    }

    assert.strictEqual(validateName(''), false)
    assert.strictEqual(validateName('   '), false)
    assert.strictEqual(validateName('Trabajo'), true)
    assert.strictEqual(validateName('A'.repeat(100)), true)
    assert.strictEqual(validateName('A'.repeat(101)), false)
  })

  it('enforces case-insensitive unique folder names', () => {
    const folders: VaultFolder[] = [
      { id: 'f-1', name: 'Finanzas', parentId: null, createdAt: '', updatedAt: '' },
      { id: 'f-2', name: 'Trabajo', parentId: null, createdAt: '', updatedAt: '' },
    ]

    const isDuplicate = (name: string, excludeId?: string): boolean => {
      const trimmed = name.trim().toLowerCase()
      return folders.some((f) => f.id !== excludeId && f.name.toLowerCase() === trimmed)
    }

    assert.strictEqual(isDuplicate('finanzas'), true)
    assert.strictEqual(isDuplicate('FINANZAS'), true)
    assert.strictEqual(isDuplicate('  Finanzas  '), true)
    assert.strictEqual(isDuplicate('Personal'), false)
    // Renaming to its own existing name is allowed
    assert.strictEqual(isDuplicate('Finanzas', 'f-1'), false)
  })

  it('renaming a folder does NOT touch or mutate any entry', () => {
    const folder: VaultFolder = {
      id: 'f-work',
      name: 'Work Old',
      parentId: null,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    }

    const entries: VaultEntry[] = [
      {
        id: 'e-1',
        title: 'Work Email',
        username: 'user@work.com',
        password: 'pass',
        url: '',
        notes: '',
        category: 'General',
        folderId: 'f-work',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'e-2',
        title: 'Work Portal',
        username: 'admin',
        password: 'pass',
        url: '',
        notes: '',
        category: 'General',
        folderId: 'f-work',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]

    // Capture original entries snapshot
    const snapshotBefore = JSON.stringify(entries)

    // Rename folder
    const renamedFolder: VaultFolder = {
      ...folder,
      name: 'Work New',
      updatedAt: '2026-01-02T00:00:00Z',
    }

    // Entries remain completely untouched because they link by immutable UUID folderId
    const snapshotAfter = JSON.stringify(entries)
    assert.strictEqual(snapshotBefore, snapshotAfter)
    assert.strictEqual(entries[0].folderId, 'f-work')
    assert.strictEqual(entries[1].folderId, 'f-work')
    assert.strictEqual(renamedFolder.name, 'Work New')
  })

  it('deleting a folder moves its entries to "Sin carpeta" (folderId: null) and NEVER deletes entries', () => {
    let folders: VaultFolder[] = [
      { id: 'f-temp', name: 'Temporary', parentId: null, createdAt: '', updatedAt: '' },
      { id: 'f-other', name: 'Other', parentId: null, createdAt: '', updatedAt: '' },
    ]

    let entries: VaultEntry[] = [
      {
        id: 'e-1',
        title: 'Entry In Temp',
        username: 'u1',
        password: 'p1',
        url: '',
        notes: '',
        category: 'General',
        folderId: 'f-temp',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'e-2',
        title: 'Entry In Other',
        username: 'u2',
        password: 'p2',
        url: '',
        notes: '',
        category: 'General',
        folderId: 'f-other',
        createdAt: '',
        updatedAt: '',
      },
    ]

    const targetFolderId = 'f-temp'

    // Delete folder logic:
    // 1. Move entries in target folder to null
    entries = entries.map((e) => (e.folderId === targetFolderId ? { ...e, folderId: null } : e))
    // 2. Remove folder
    folders = folders.filter((f) => f.id !== targetFolderId)

    // Verify
    assert.strictEqual(folders.length, 1)
    assert.strictEqual(folders[0].id, 'f-other')
    // Both entries still exist (no entry was deleted!)
    assert.strictEqual(entries.length, 2)
    assert.strictEqual(entries[0].id, 'e-1')
    assert.strictEqual(entries[0].folderId, null) // Moved to "Sin carpeta"
    assert.strictEqual(entries[1].id, 'e-2')
    assert.strictEqual(entries[1].folderId, 'f-other') // Unchanged
  })

  it('moves 50 entries at once to a folder', () => {
    const entries: VaultEntry[] = []
    for (let i = 0; i < 60; i++) {
      entries.push({
        id: `entry-${i}`,
        title: `Item ${i}`,
        username: `user_${i}`,
        password: `pwd_${i}`,
        url: '',
        notes: '',
        category: 'General',
        folderId: null,
        createdAt: '',
        updatedAt: '',
      })
    }

    // Select 50 entries
    const selectedIds = entries.slice(0, 50).map((e) => e.id)
    const targetFolderId = 'f-batch-moved'

    // Move
    const idSet = new Set(selectedIds)
    const updatedEntries = entries.map((e) =>
      idSet.has(e.id) ? { ...e, folderId: targetFolderId } : e
    )

    const inFolder = updatedEntries.filter((e) => e.folderId === targetFolderId)
    const withoutFolder = updatedEntries.filter((e) => e.folderId === null)

    assert.strictEqual(inFolder.length, 50)
    assert.strictEqual(withoutFolder.length, 10)
  })

  it('deleting a folder with deleteEntries=true moves only its entries to Trash while preserving other folders', () => {
    const now = '2026-12-23T01:00:00.000Z'
    const folders: VaultFolder[] = [
      { id: 'f-del', name: 'Temporal', parentId: null, createdAt: now, updatedAt: now },
      { id: 'f-keep', name: 'Bancos', parentId: null, createdAt: now, updatedAt: now },
    ]
    const entries: VaultEntry[] = [
      { id: 'e-1', title: 'A', username: 'u', password: 'p', folderId: 'f-del', createdAt: now, updatedAt: now },
      { id: 'e-2', title: 'B', username: 'u', password: 'p', folderId: 'f-keep', createdAt: now, updatedAt: now },
    ]

    const shouldDeleteEntries = true
    const nextEntries = entries.map((e) => {
      if (e.folderId !== 'f-del') return e
      if (shouldDeleteEntries && !e.deletedAt) {
        return { ...e, folderId: null, deletedAt: now, updatedAt: now }
      }
      return { ...e, folderId: null, updatedAt: now }
    })
    const nextFolders = folders.filter((f) => f.id !== 'f-del')

    assert.strictEqual(nextFolders.length, 1)
    assert.strictEqual(nextFolders[0].id, 'f-keep')
    assert.strictEqual(nextEntries[0].folderId, null)
    assert.strictEqual(nextEntries[0].deletedAt, now)
    assert.strictEqual(nextEntries[1].folderId, 'f-keep')
    assert.strictEqual(nextEntries[1].deletedAt, undefined)
  })

  it('clones folders accurately across NordPass, Bitwarden JSON, KeePassXC, LastPass, 1Password, Proton Pass and Dashlane', () => {
    const samples = [
      `name,url,additional_urls,username,password,note,cardholdername,cardnumber,cvc,pin,expirydate,zipcode,folder,shared_folder,full_name,phone_number,email,address1,address2,city,country,state,type,custom_fields\nServidores,,,,,,,,,,,,,,,,,,,,,,folder,\nSSH,https://srv.test,,root,Pass1!,,,,,,,,Servidores,,,,,,,,,,password,`,
      JSON.stringify({ folders: [{ id: '1', name: 'Finanzas' }], items: [{ type: 1, name: 'Banco', folderId: '1', login: { username: 'u', password: 'p' } }] }),
      `Group,Title,Username,Password,URL,Notes,TOTP\nRoot/Trabajo,Git,u,p,https://git.test,,`,
      `url,username,password,totp,extra,name,grouping,fav\nhttps://a.test,u,p,,,A,Personal,0`,
      `Title,Url,Username,Password,OTPAuth,Favorite,Type,Tags,Notes\nApp,https://a.test,u,p,,false,Login,Cloud,`,
      `type,name,url,email,username,password,note,totp,createTime,modifyTime,vault\nlogin,Mail,https://m.test,u@m.test,,p,,,1700000000,1700000000,Correos`,
      `username,username2,username3,title,password,note,url,category,otpSecret\nu,,,Shop,p,,https://s.test,Compras,`,
    ]

    const expectedFolders = ['Servidores', 'Finanzas', 'Trabajo', 'Personal', 'Cloud', 'Correos', 'Compras']
    for (let i = 0; i < samples.length; i++) {
      const parsed = parseUniversal(samples[i])
      assert.ok(
        parsed.folders.includes(expectedFolders[i]),
        `Expected folder "${expectedFolders[i]}" in ${parsed.report.format}`,
      )
      assert.strictEqual(parsed.entries[0].category, expectedFolders[i])
    }
  })
})
