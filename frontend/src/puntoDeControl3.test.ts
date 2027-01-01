import { describe, it, expect } from 'vitest'
import { parseUniversal } from './lib/csv'
import { exportBitwardenJson, exportNordPassCsv } from './lib/export'
import { parseBitwarden } from './lib/csv/parsers/bitwarden'
import { parseNordPass } from './lib/csv/parsers/nordpass'
import { findDuplicatePairs, mergeDuplicateEntries } from './lib/deduplication'
import type { VaultEntry, VaultFolder } from './lib/types'

describe('Punto de Control 3: Verificación Local con Datos Sintéticos Masivos', () => {
  it('Paso 1: Genera e importa un CSV falso con estructura NordPass (24 columnas)', () => {
    // Generar un CSV sintetico con forma real de NordPass
    const rows = [
      'name,url,additional_urls,username,password,note,cardholdername,cardnumber,cvc,pin,expirydate,zipcode,folder,shared_folder,full_name,phone_number,email,address1,address2,city,country,state,type,custom_fields',
      'Finanzas y Cripto,,,,,,,,,,,,,,,,,,,,,,folder,',
      'Desarrollo y Servidores,,,,,,,,,,,,,,,,,,,,,,folder,',
      'Netflix Familiar,https://netflix.com,,net_user,SecretNetflixPass1!,"Nota netflix con saltos\nde linea",,,,,,,Finanzas y Cripto,,,,net_user@gmail.com,,,,,,password,"[{""isDisabled"":false,""label"":""PIN Perfil"",""type"":""secret"",""value"":""9999""}]"',
      'Servidor VPS,https://vps.cloud.internal,,root,SuperRootKey2026!,Llave SSH vps,,,,,,,Desarrollo y Servidores,,,,,,,,,,,password,',
      'Nota Secreta Master,,,,,Contenido super privado de la nota,,,,,,,Desarrollo y Servidores,,,,,,,,,,note,',
      'Tarjeta Corporativa,,,,,,Ana Corp,4111222233334444,123,0000,11/29,28001,Finanzas y Cripto,,,,,,,,,,,credit_card,',
      'DNI Digital,,,,,,,,,,,,,,Ana Dev,+34611223344,admin@dev.local,Calle Mayor 1,,Madrid,Espana,MD,identity,',
    ]

    const csvText = rows.join('\r\n')
    const result = parseUniversal(csvText)

    expect(result.report.format).toBe('NordPass CSV')
    expect(result.folders).toContain('Finanzas y Cripto')
    expect(result.folders).toContain('Desarrollo y Servidores')
    expect(result.entries.length).toBe(5) // 5 entries, 2 folder definitions registered

    const netflix = result.entries.find((e) => e.title === 'Netflix Familiar')
    expect(netflix).toBeDefined()
    expect(netflix?.username).toBe('net_user')
    expect(netflix?.password).toBe('SecretNetflixPass1!')
    expect(netflix?.category).toBe('Finanzas y Cripto')
    expect(netflix?.customFields?.some((cf) => cf.name === 'PIN Perfil' && cf.value === '9999')).toBe(true)

    const card = result.entries.find((e) => e.title === 'Tarjeta Corporativa')
    expect(card).toBeDefined()
    expect(card?.cardNumber).toBe('4111222233334444')
    expect(card?.cardPin).toBe('0000')

    const identity = result.entries.find((e) => e.title === 'DNI Digital')
    expect(identity).toBeDefined()
    expect(identity?.fullName).toBe('Ana Dev')
  })

  it('Paso 2: Escala a 3.000 entradas sintéticas, carpetas y deduplicación segura', () => {
    const folders: VaultFolder[] = [
      { id: 'f-finanzas', name: 'Finanzas', parentId: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'f-trabajo', name: 'Trabajo', parentId: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
      { id: 'f-personal', name: 'Personal', parentId: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    ]

    const entries: VaultEntry[] = []

    // Generar 3.000 entradas sinteticas
    for (let i = 0; i < 3000; i++) {
      const folderId = i % 3 === 0 ? 'f-finanzas' : i % 3 === 1 ? 'f-trabajo' : 'f-personal'
      const category = i % 3 === 0 ? 'Finanzas' : i % 3 === 1 ? 'Trabajo' : 'Personal'
      entries.push({
        id: `synth-${i}`,
        title: `Servicio Web ${i}`,
        entryType: i % 10 === 0 ? 'note' : i % 25 === 0 ? 'card' : 'login',
        username: `usuario_${i % 200}@dominio.com`,
        password: `P@ssword_${i}_Secure!`,
        url: `https://sub${i % 100}.dominio${i}.com/login`,
        notes: `Notas detalladas para la cuenta ${i}\nCon datos de auditoria`,
        folderId,
        category,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
    }

    expect(entries.length).toBe(3000)

    // Regla de deduplicacion: mismo usuario y password en diferentes dominios NO se agrupan
    const duplicates = findDuplicatePairs(entries)
    // No hay dos entradas con el mismo dominio, por lo tanto 0 duplicados
    expect(duplicates.length).toBe(0)

    // Añadir un duplicado exacto deliberado (sobre un login, ya que las notas nunca se deduplican por la Regla 3)
    const exactDup: VaultEntry = {
      ...entries[1],
      id: 'synth-duplicate-exact',
      notes: 'Nota adicional del duplicado',
    }
    const withDup = [exactDup, ...entries]
    const dupCheck = findDuplicatePairs(withDup)
    expect(dupCheck.filter((d) => d.isExact).length).toBe(1)

    // Fusionar el duplicado con contraseña anterior diferente para verificar historial
    const dupWithOldPw: VaultEntry = {
      ...exactDup,
      password: 'DifferentOldPassword123!',
    }
    const { merged } = mergeDuplicateEntries(withDup[2], dupWithOldPw)
    expect(merged.passwordHistory?.some((ph) => ph.password === 'DifferentOldPassword123!')).toBe(true)
  })

  it('Paso 3: Exportar 3.000 entradas a Bitwarden JSON y reimportar sin pérdidas', () => {
    const folders: VaultFolder[] = [
      { id: 'f-1', name: 'Finanzas', parentId: null, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
    ]

    const entries: VaultEntry[] = []
    for (let i = 0; i < 3000; i++) {
      entries.push({
        id: `e-${i}`,
        title: `Site ${i}`,
        entryType: 'login',
        username: `user_${i}`,
        password: `=P@ss_${i}+Word-!`,
        url: `https://site${i}.com`,
        notes: `Nota ${i}`,
        folderId: 'f-1',
        category: 'Finanzas',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      })
    }

    const t0 = performance.now()
    const bwReport = exportBitwardenJson({ entries, folders, username: 'Admin' })
    const exportTime = performance.now() - t0

    expect(bwReport.exportedCount).toBe(3000)
    expect(bwReport.omittedCount).toBe(0)
    expect(exportTime).toBeLessThan(1000) // Menos de 1 segundo para 3.000 entradas

    // Reimportar en un cofre vacio
    const t1 = performance.now()
    const reimported = parseBitwarden(bwReport.files[0].content)
    const importTime = performance.now() - t1

    expect(reimported.entries.length).toBe(3000)
    expect(importTime).toBeLessThan(1000) // Menos de 1 segundo para 3.000 entradas

    // Comparar primer y ultimo registro
    const first = reimported.entries.find((e) => e.title === 'Site 0')
    expect(first).toBeDefined()
    expect(first?.username).toBe('user_0')
    expect(first?.password).toBe('=P@ss_0+Word-!')
    expect(first?.category).toBe('Finanzas')

    const last = reimported.entries.find((e) => e.title === 'Site 2999')
    expect(last).toBeDefined()
    expect(last?.username).toBe('user_2999')
    expect(last?.password).toBe('=P@ss_2999+Word-!')
  })
})
