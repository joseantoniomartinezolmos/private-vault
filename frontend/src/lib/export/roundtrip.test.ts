import { describe, it } from 'vitest'
import assert from 'node:assert'
import type { VaultEntry, VaultFolder } from '../types'
import { exportBitwardenJson } from './bitwardenJson'
import { exportNordPassCsv } from './nordpassCsv'
import { exportAppleCsv } from './appleCsv'
import { exportGoogleCsv, GOOGLE_MAX_PER_FILE } from './googleCsv'
import { exportGenericCsv } from './genericCsv'
import { parseBitwarden } from '../csv/parsers/bitwarden'
import { parseNordPass } from '../csv/parsers/nordpass'
import { parseApple } from '../csv/parsers/apple'
import { parseUniversal } from '../csv/index'
import { parseFreeTextEntries } from '../textImportParser'

describe('Phase 7: Lossless Export & Roundtrip Verification', () => {
  const folders: VaultFolder[] = [
    { id: 'f-1', name: 'Finanzas', parentId: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    { id: 'f-2', name: 'Trabajo', parentId: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
  ]

  const entries: VaultEntry[] = [
    {
      id: 'e-1',
      title: 'Banco Santander',
      entryType: 'login',
      username: 'usuario_banco',
      password: '=Pass+Word-123@!',
      url: 'https://santander.es',
      urls: ['https://santander.es', 'https://banco.santander.es'],
      notes: 'Nota importante\ncon salto de línea\ny comillas "dobles"',
      folderId: 'f-1',
      category: 'Finanzas',
      totpSecret: 'JBSWY3DPEHPK3PXP',
      favorite: true,
      customFields: [
        { name: 'PIN de firma', value: '9876', hidden: true },
        { name: 'IBAN', value: 'ES123456789', hidden: false },
      ],
      createdAt: '2026-01-01',
      updatedAt: '2026-01-02',
    },
    {
      id: 'e-2',
      title: 'Nota de Servidor',
      entryType: 'note',
      username: '',
      password: '',
      notes: 'Claves SSH y configuración interna',
      folderId: 'f-2',
      category: 'Trabajo',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    {
      id: 'e-3',
      title: 'Tarjeta Platinum',
      entryType: 'card',
      username: '',
      password: '',
      cardholderName: 'Ana Vault',
      cardNumber: '4111111111111111',
      cardCvv: '789',
      cardPin: '1234',
      cardExpiryMonth: '12',
      cardExpiryYear: '2028',
      cardZipCode: '28001',
      folderId: 'f-1',
      category: 'Finanzas',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
    {
      id: 'e-4',
      title: 'DNI Español',
      entryType: 'identity',
      username: '',
      password: '',
      fullName: 'Ana Martínez',
      phone: '+34600000000',
      address1: 'Gran Vía 123',
      city: 'Madrid',
      countryRegion: 'España',
      idDocumentNumber: '12345678Z',
      category: 'General',
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    },
  ]

  it('RULE: Does NOT apply formula escaping to passwords (=, +, -, @ preserved)', () => {
    const report = exportNordPassCsv({ entries, folders })
    const csv = report.files[0].content
    // Check that password =Pass+Word-123@! does NOT have a leading apostrophe '=Pass...
    assert.ok(csv.includes('=Pass+Word-123@!'))
    assert.ok(!csv.includes(`"'=Pass`))
    assert.ok(!csv.includes(`'=Pass`))
  })

  it('Roundtrip: Bitwarden JSON export -> import preserves all entries and fields', () => {
    const report = exportBitwardenJson({ entries, folders })
    assert.strictEqual(report.exportedCount, 4)
    assert.strictEqual(report.omittedCount, 0)

    const imported = parseBitwarden(report.files[0].content)
    assert.strictEqual(imported.entries.length, 4)

    // Check Login
    const login = imported.entries.find((e) => e.title === 'Banco Santander')
    assert.ok(login)
    assert.strictEqual(login.entryType, 'login')
    assert.strictEqual(login.username, 'usuario_banco')
    assert.strictEqual(login.password, '=Pass+Word-123@!')
    assert.strictEqual(login.url, 'https://santander.es')
    assert.strictEqual(login.category, 'Finanzas')
    assert.strictEqual(login.totpSecret, 'JBSWY3DPEHPK3PXP')
    assert.strictEqual(login.favorite, true)
    assert.ok(login.customFields?.some((cf) => cf.name === 'PIN de firma' && cf.value === '9876'))
    assert.ok(login.customFields?.some((cf) => cf.name === 'IBAN' && cf.value === 'ES123456789'))

    // Check Note
    const note = imported.entries.find((e) => e.title === 'Nota de Servidor')
    assert.ok(note)
    assert.strictEqual(note.entryType, 'note')
    assert.strictEqual(note.notes, 'Claves SSH y configuración interna')
    assert.strictEqual(note.category, 'Trabajo')

    // Check Card
    const card = imported.entries.find((e) => e.title === 'Tarjeta Platinum')
    assert.ok(card)
    assert.strictEqual(card.entryType, 'card')
    assert.strictEqual(card.cardNumber, '4111111111111111')
    assert.strictEqual(card.cardholderName, 'Ana Vault')
    assert.strictEqual(card.cardCvv, '789')
    assert.strictEqual(card.category, 'Finanzas')

    // Check Identity
    const ident = imported.entries.find((e) => e.title === 'DNI Español')
    assert.ok(ident)
    assert.strictEqual(ident.entryType, 'identity')
    assert.strictEqual(ident.fullName, 'Ana Martínez')
    assert.strictEqual(ident.address1, 'Gran Vía 123')
  })

  it('Roundtrip: NordPass CSV export -> import preserves 24 columns, folders, and items', () => {
    const report = exportNordPassCsv({ entries, folders })
    assert.strictEqual(report.exportedCount, 4)

    const imported = parseNordPass(report.files[0].content)
    assert.strictEqual(imported.entries.length, 4)
    assert.ok(imported.folders.includes('Finanzas'))
    assert.ok(imported.folders.includes('Trabajo'))

    // Check Login
    const login = imported.entries.find((e) => e.title === 'Banco Santander')
    assert.ok(login)
    assert.strictEqual(login.username, 'usuario_banco')
    assert.strictEqual(login.password, '=Pass+Word-123@!')
    assert.strictEqual(login.category, 'Finanzas')
    assert.ok(login.customFields?.some((cf) => cf.name === 'PIN de firma' && cf.value === '9876'))

    // Check Card
    const card = imported.entries.find((e) => e.title === 'Tarjeta Platinum')
    assert.ok(card)
    assert.strictEqual(card.entryType, 'card')
    assert.strictEqual(card.cardNumber, '4111111111111111')
    assert.strictEqual(card.cardPin, '1234')
    assert.strictEqual(card.cardZipCode, '28001')
    assert.strictEqual(card.category, 'Finanzas')
  })

  it('Apple Passwords CSV exports logins and reports omissions transparently', () => {
    const report = exportAppleCsv({ entries, folders })
    assert.strictEqual(report.exportedCount, 1) // Only Banco Santander
    assert.strictEqual(report.omittedCount, 3) // Note, Card, Identity omitted
    assert.ok(report.omissions.some((o) => o.title === 'Nota de Servidor'))
    assert.ok(report.omissions.some((o) => o.title === 'Tarjeta Platinum'))
    assert.ok(report.omissions.some((o) => o.title === 'DNI Español'))

    const imported = parseApple(report.files[0].content)
    assert.strictEqual(imported.entries.length, 1)
    assert.strictEqual(imported.entries[0].title, 'Banco Santander')
    assert.strictEqual(imported.entries[0].password, '=Pass+Word-123@!')
  })

  it('Google Chrome CSV splits files when exceeding 3,000 entries', () => {
    const syntheticEntries: VaultEntry[] = []
    for (let i = 0; i < 3050; i++) {
      syntheticEntries.push({
        id: `synth-${i}`,
        title: `Site ${i}`,
        entryType: 'login',
        username: `user_${i}`,
        password: `pwd_${i}`,
        url: `https://site${i}.com`,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      })
    }

    const report = exportGoogleCsv({ entries: syntheticEntries })
    assert.strictEqual(report.exportedCount, 3050)
    assert.strictEqual(report.files.length, 2)
    assert.ok(report.files[0].filename.includes('parte1-de-2'))
    assert.ok(report.files[1].filename.includes('parte2-de-2'))

    // First file has header + 3000 rows
    const lines1 = report.files[0].content.trim().split('\r\n')
    assert.strictEqual(lines1.length, GOOGLE_MAX_PER_FILE + 1)

    // Second file has header + 50 rows
    const lines2 = report.files[1].content.trim().split('\r\n')
    assert.strictEqual(lines2.length, 50 + 1)
  })

  it('Universal Generic CSV, NordPass personal_info/warnings, Bitwarden Spanish identity/contact, and Text Import separation', () => {
    const richEntries: VaultEntry[] = [
      ...entries,
      {
        id: 'e-5',
        title: 'Contacto Casa',
        entryType: 'contact',
        username: '',
        password: '',
        fullName: 'Ana López',
        phone: '+34611222333',
        city: 'Valencia',
        countryRegion: 'España',
        createdAt: '2026-01-01T10:00:00Z',
        updatedAt: '2026-02-01T10:00:00Z',
      },
      {
        id: 'e-6',
        title: 'WiFi Salón',
        entryType: 'wifi',
        username: '',
        password: 'WifiSecretPassword99',
        createdAt: '2026-01-01T10:00:00Z',
        updatedAt: '2026-01-01T10:00:00Z',
      },
    ]

    // Generic CSV roundtrip keeps notes, cards, identities, contacts, wifi separated
    const gen = exportGenericCsv({ entries: richEntries, folders })
    assert.strictEqual(gen.exportedCount, 6)
    const genBack = parseUniversal(gen.files[0].content)
    assert.strictEqual(genBack.entries.length, 6)
    assert.strictEqual(genBack.entries.find((e) => e.title === 'Nota de Servidor')?.entryType, 'note')
    assert.strictEqual(genBack.entries.find((e) => e.title === 'Nota de Servidor')?.password, '')
    assert.strictEqual(genBack.entries.find((e) => e.title === 'Contacto Casa')?.entryType, 'contact')
    assert.strictEqual(genBack.entries.find((e) => e.title === 'WiFi Salón')?.entryType, 'wifi')

    // NordPass maps contact -> personal_info and warns about TOTP not supported by NordPass CSV
    const np = exportNordPassCsv({ entries: richEntries, folders })
    assert.ok(np.warnings.some((w) => w.toLowerCase().includes('totp')))
    const npBack = parseNordPass(np.files[0].content)
    assert.strictEqual(npBack.entries.find((e) => e.title === 'Contacto Casa')?.entryType, 'contact')
    assert.deepStrictEqual(
      npBack.entries.find((e) => e.title === 'Banco Santander')?.urls,
      ['https://santander.es', 'https://banco.santander.es'],
    )

    // Bitwarden JSON preserves contact entryType and timestamps
    const bw = exportBitwardenJson({ entries: richEntries, folders })
    const bwBack = parseBitwarden(bw.files[0].content)
    assert.strictEqual(bwBack.entries.find((e) => e.title === 'Contacto Casa')?.entryType, 'contact')
    assert.strictEqual(bwBack.entries.find((e) => e.title === 'Contacto Casa')?.createdAt, '2026-01-01T10:00:00Z')

    // Apple & Google exclude wifi entries
    const apple = exportAppleCsv({ entries: richEntries, folders })
    assert.strictEqual(apple.exportedCount, 1)
    assert.ok(apple.omissions.some((o) => o.title === 'WiFi Salón'))

    // Text import parser classifies notes, cards, identities, contacts separately from logins
    const parsedText = parseFreeTextEntries(
      'Nota del router: clave en la pegatina trasera\nGitHub | dev@test.com | SuperPass123! | https://github.com\nDNI: 12345678Z\n4111 1111 1111 1111',
    )
    const textNote = parsedText.find((p) => p.title.includes('Nota del router') || p.notes.includes('pegatina'))
    assert.strictEqual(textNote?.entryType, 'note')
    assert.strictEqual(textNote?.password, '')
    const textLogin = parsedText.find((p) => p.username === 'dev@test.com')
    assert.strictEqual(textLogin?.entryType, 'login')
    assert.strictEqual(textLogin?.password, 'SuperPass123!')
    assert.ok(parsedText.some((p) => p.entryType === 'identity' && p.idDocumentNumber === '12345678Z'))
    assert.ok(parsedText.some((p) => p.entryType === 'card' && p.cardNumber?.startsWith('4111')))
  })
})
