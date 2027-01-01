import { describe, it } from 'vitest'
import assert from 'node:assert'
import { parseUniversal, detectFormat, parseCsvRows, stripBom, detectDelimiter } from './index'

describe('Phase 6: Universal Import Engine', () => {
  it('strips BOM and autodetects delimiters', () => {
    const withBom = '\uFEFFname,url,username,password\nGoogle,https://google.com,user,pass'
    assert.strictEqual(stripBom(withBom).startsWith('\uFEFF'), false)
    assert.strictEqual(detectDelimiter('Title,URL,Username,Password'), ',')
    assert.strictEqual(detectDelimiter('Title;URL;Username;Password'), ';')
    assert.strictEqual(detectDelimiter('Title\tURL\tUsername\tPassword'), '\t')
  })

  it('correctly handles quoted fields with commas, newlines, and escaped quotes', () => {
    const csv = `name,url,note
"Service, with comma","https://service.com","Note with
multiline
and ""escaped quotes"""`

    const rows = parseCsvRows(csv)
    assert.strictEqual(rows.length, 2)
    assert.strictEqual(rows[1][0], 'Service, with comma')
    assert.strictEqual(rows[1][1], 'https://service.com')
    assert.strictEqual(rows[1][2], 'Note with\nmultiline\nand "escaped quotes"')
  })

  it('parses NordPass CSV matching exact Phase 0 discovery schema', () => {
    const nordpassCsv = `name,url,additional_urls,username,password,note,cardholdername,cardnumber,cvc,pin,expirydate,zipcode,folder,shared_folder,full_name,phone_number,email,address1,address2,city,country,state,type,custom_fields
Finanzas,,,,,,,,,,,,,,,,,,,,,,folder,
Netflix,https://netflix.com,,netflix_user,Secret123!,Mi nota de netflix,,,,,,,Finanzas,,,,netflix_user@gmail.com,,,,,,password,"[{""isDisabled"":false,""label"":""PIN de perfil"",""type"":""secret"",""value"":""1234""}]"
Nota Privada,,,,,nota secreta,,,,,,,Personal,,,,,,,,,,note,`

    const result = parseUniversal(nordpassCsv)
    assert.strictEqual(result.report.format, 'NordPass CSV')
    assert.strictEqual(result.entries.length, 2) // 2 entries, the folder row is skipped as an entry
    assert.strictEqual(result.folders.length, 2) // Finanzas and Personal
    assert.ok(result.folders.includes('Finanzas'))
    assert.ok(result.folders.includes('Personal'))

    // Entry 1: Netflix
    const netflix = result.entries.find((e) => e.title === 'Netflix')
    assert.ok(netflix)
    assert.strictEqual(netflix.entryType, 'login')
    assert.strictEqual(netflix.username, 'netflix_user')
    assert.strictEqual(netflix.password, 'Secret123!')
    assert.strictEqual(netflix.category, 'Finanzas')
    // Email differed from username -> customField Email
    assert.ok(netflix.customFields?.some((cf) => cf.name === 'Email' && cf.value === 'netflix_user@gmail.com'))
    // custom_fields parsed correctly
    assert.ok(netflix.customFields?.some((cf) => cf.name === 'PIN de perfil' && cf.value === '1234' && cf.hidden === true))

    // Entry 2: Nota Privada
    const nota = result.entries.find((e) => e.title === 'Nota Privada')
    assert.ok(nota)
    assert.strictEqual(nota.entryType, 'note')
    assert.strictEqual(nota.category, 'Personal')

    // Folder row was registered in skippedRows
    assert.ok(result.report.skippedRows.some((s) => s.reason.includes('Definición de carpeta')))
  })

  it('parses Apple Passwords CSV with OTPAuth and Title URL fallback', () => {
    const appleCsv = `Title,URL,Username,Password,Notes,OTPAuth
google.com,,user@gmail.com,PassGoogle123!,Notas de google,otpauth://totp/Google:user@gmail.com?secret=JBSWY3DPEHPK3PXP
GitHub,https://github.com,gituser,GitPass456!,Notas git,`

    const result = parseUniversal(appleCsv)
    assert.strictEqual(result.report.format, 'Apple Passwords CSV')
    assert.strictEqual(result.entries.length, 2)

    // Entry 1: google.com (URL inferred from Title)
    const google = result.entries.find((e) => e.title === 'google.com')
    assert.ok(google)
    assert.strictEqual(google.url, 'google.com')
    assert.strictEqual(google.totpSecret, 'otpauth://totp/Google:user@gmail.com?secret=JBSWY3DPEHPK3PXP')

    // Entry 2: GitHub
    const github = result.entries.find((e) => e.title === 'GitHub')
    assert.ok(github)
    assert.strictEqual(github.url, 'https://github.com')
  })

  it('parses Google Chrome CSV', () => {
    const chromeCsv = `name,url,username,password,note
Twitter,https://x.com,twitter_handle,Tw1tt3r!,Cuenta de twitter`

    const result = parseUniversal(chromeCsv)
    assert.strictEqual(result.report.format, 'Google Chrome CSV')
    assert.strictEqual(result.entries.length, 1)
    const entry = result.entries[0]
    assert.strictEqual(entry.title, 'Twitter')
    assert.strictEqual(entry.username, 'twitter_handle')
    assert.strictEqual(entry.password, 'Tw1tt3r!')
    assert.strictEqual(entry.notes, 'Cuenta de twitter')
  })

  it('parses Bitwarden JSON including logins, notes, cards, identities, and folders', () => {
    const bwJson = JSON.stringify({
      folders: [
        { id: 'f-bw-1', name: 'Servidores' },
      ],
      items: [
        {
          id: 'item-1',
          type: 1, // login
          name: 'Hetzner',
          notes: 'Servidor cloud',
          folderId: 'f-bw-1',
          login: {
            username: 'admin',
            password: 'HetznerPassword!',
            uris: [{ uri: 'https://console.hetzner.cloud' }],
            totp: 'otpauth://totp/hetzner?secret=XYZ',
          },
        },
        {
          id: 'item-2',
          type: 2, // note
          name: 'SSH Keys',
          notes: 'ssh-ed25519 AAAAC3...',
          folderId: 'f-bw-1',
        },
        {
          id: 'item-3',
          type: 3, // card
          name: 'Mastercard Revolut',
          card: {
            cardholderName: 'Ana Pulido',
            number: '5500123456789999',
            expMonth: '11',
            expYear: '2028',
            code: '999',
          },
        },
      ],
    })

    const result = parseUniversal(bwJson)
    assert.strictEqual(result.report.format, 'Bitwarden JSON')
    assert.strictEqual(result.entries.length, 3)
    assert.strictEqual(result.folders.length, 1)
    assert.strictEqual(result.folders[0], 'Servidores')

    const hetzner = result.entries.find((e) => e.title === 'Hetzner')
    assert.strictEqual(hetzner?.entryType, 'login')
    assert.strictEqual(hetzner?.category, 'Servidores')
    assert.strictEqual(hetzner?.totpSecret, 'otpauth://totp/hetzner?secret=XYZ')

    const card = result.entries.find((e) => e.title === 'Mastercard Revolut')
    assert.strictEqual(card?.entryType, 'card')
    assert.strictEqual(card?.cardNumber, '5500123456789999')
    assert.strictEqual(card?.cardExpiryMonth, '11')
    assert.strictEqual(card?.cardExpiryYear, '2028')
  })

  it('a malformed or empty row does NOT abort the remaining valid rows', () => {
    const csvWithCorruptRows = `name,url,username,password,note
Valid 1,https://v1.com,u1,p1,n1
,,,,
Valid 2,https://v2.com,u2,p2,n2`

    const result = parseUniversal(csvWithCorruptRows)
    assert.strictEqual(result.entries.length, 2)
    assert.strictEqual(result.entries[0].title, 'Valid 1')
    assert.strictEqual(result.entries[1].title, 'Valid 2')
  })

  it('rejects encrypted Bitwarden JSON and Private Vault backups with clear instructions', () => {
    assert.throws(
      () => parseUniversal(JSON.stringify({ encrypted: true, items: [] })),
      /cifrado/i,
    )
    assert.throws(
      () => parseUniversal(JSON.stringify({ schema_version: 2, vault_ciphertext_b64: 'abc' })),
      /copia de seguridad cifrada de Private Vault/i,
    )
  })

  it('handles leading blank lines and parses Firefox, LastPass, 1Password, KeePassXC, Proton Pass, Dashlane and ES Apple CSV', () => {
    const firefoxCsv = `\n\n"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"\n"https://github.com","dev@ex.com","P@ss1","","https://github.com","{1}","1700000000000","1700000000000","1700000005000"`
    const ff = parseUniversal(firefoxCsv)
    assert.strictEqual(ff.report.format, 'Firefox CSV')
    assert.strictEqual(ff.entries[0].username, 'dev@ex.com')

    const lastpassCsv = `url,username,password,totp,extra,name,grouping,fav\nhttp://sn,,, ,"Nota secreta LP",Mi Nota,Personal,1\nhttps://aws.amazon.com,root,AwsPass!,JBSWY3DPEHPK3PXP,"consola",AWS Root,Trabajo,0`
    const lp = parseUniversal(lastpassCsv)
    assert.strictEqual(lp.report.format, 'LastPass CSV')
    assert.strictEqual(lp.entries[0].entryType, 'note')
    assert.strictEqual(lp.entries[1].totpSecret, 'JBSWY3DPEHPK3PXP')
    assert.ok(lp.folders.includes('Personal'))

    const onePassCsv = `Title,Url,Username,Password,OTPAuth,Favorite,Type,Tags,Notes\nVercel,https://vercel.com,alice,VercPass!,JBSWY3DPEHPK3PXP,true,Login,Cloud,"nota"`
    const op = parseUniversal(onePassCsv)
    assert.strictEqual(op.report.format, '1Password CSV')
    assert.strictEqual(op.entries[0].favorite, true)
    assert.strictEqual(op.entries[0].totpSecret, 'JBSWY3DPEHPK3PXP')

    const keepassCsv = `Group,Title,Username,Password,URL,Notes,TOTP\nRoot/Finanzas,ING,12345,IngPass,https://ing.es,banco,SECRETKP`
    const kp = parseUniversal(keepassCsv)
    assert.strictEqual(kp.report.format, 'KeePassXC CSV')
    assert.strictEqual(kp.entries[0].category, 'Finanzas')
    assert.strictEqual(kp.entries[0].totpSecret, 'SECRETKP')

    const protonCsv = `type,name,url,email,username,password,note,totp,createTime,modifyTime,vault\nlogin,Proton,https://proton.me,me@pm.me,,PassProton,,TOTPPP,1700000000,1700000010,Personal`
    const pp = parseUniversal(protonCsv)
    assert.strictEqual(pp.report.format, 'Proton Pass CSV')
    assert.strictEqual(pp.entries[0].username, 'me@pm.me')

    const dashlaneCsv = `username,username2,username3,title,password,note,url,category,otpSecret\njuan,juan@alt.com,,Cloudflare,CfPass!,cdn,https://dash.cloudflare.com,Trabajo,OTPDL`
    const dl = parseUniversal(dashlaneCsv)
    assert.strictEqual(dl.report.format, 'Dashlane CSV')
    assert.strictEqual(dl.entries[0].totpSecret, 'OTPDL')
    assert.ok(dl.entries[0].customFields?.some((f) => f.value === 'juan@alt.com'))

    const appleEsCsv = `Título,URL,Nombre de usuario,Contraseña,Notas,OTPAuth\nMi Banco,https://banco.es,pepe,123456,,otpauth://totp/Banco?secret=ABC`
    const ap = parseUniversal(appleEsCsv)
    assert.strictEqual(ap.report.format, 'Apple Passwords CSV')
    assert.strictEqual(ap.entries[0].totpSecret, 'otpauth://totp/Banco?secret=ABC')
    assert.strictEqual(detectFormat('col1,col2\na,b'), 'unknown')
  })

  it('strictly separates notes from logins across NordPass, Bitwarden BOM, Dashlane, Proton, 1Password ES and LastPass', () => {
    // Leading whitespace before quoted field
    const spacedRows = parseCsvRows('name,note\nItem, "hello, world"')
    assert.strictEqual(spacedRows[1][1], 'hello, world')

    // NordPass with missing type column value infers note vs login vs card vs contact
    const npMixed = `name,url,additional_urls,username,password,note,cardholdername,cardnumber,cvc,pin,expirydate,zipcode,folder,shared_folder,full_name,phone_number,email,address1,address2,city,country,state,type,custom_fields
Solo Nota,,,,,Texto secreto de nota,,,,,,,,,,,,,,,,,,
Solo Login,https://app.test,"https://a.test\nhttps://b.test",alice,Pass123!,,,,,,,,,,,,,,,,,,,
Solo Contacto,,,,,,,,,,,,,,,María,+34600111222,,Calle 1,,Madrid,España,,,
,,,,,,,,,,,,,,,,,,,,,,,`
    const npRes = parseUniversal(npMixed)
    assert.strictEqual(npRes.entries.length, 3)
    const npNote = npRes.entries.find((e) => e.title === 'Solo Nota')
    assert.strictEqual(npNote?.entryType, 'note')
    assert.strictEqual(npNote?.password, '')
    const npLogin = npRes.entries.find((e) => e.title === 'Solo Login')
    assert.strictEqual(npLogin?.entryType, 'login')
    assert.deepStrictEqual(npLogin?.urls, ['https://app.test', 'https://a.test', 'https://b.test'])
    const npContact = npRes.entries.find((e) => e.title === 'Solo Contacto')
    assert.strictEqual(npContact?.entryType, 'contact')

    // Bitwarden JSON with UTF-8 BOM
    const bwBom = '\uFEFF' + JSON.stringify({
      items: [
        { type: 2, name: 'Nota BOM', notes: 'Contenido confidencial' },
        { type: 1, name: 'Login BOM', login: { username: 'u', password: 'p' } },
      ],
    })
    const bwRes = parseUniversal(bwBom)
    assert.strictEqual(bwRes.report.format, 'Bitwarden JSON')
    assert.strictEqual(bwRes.entries.find((e) => e.title === 'Nota BOM')?.entryType, 'note')
    assert.strictEqual(bwRes.entries.find((e) => e.title === 'Login BOM')?.entryType, 'login')

    // Dashlane securenotes.csv
    const dlNotes = `title,note\nRecuperación,"Códigos 1111-2222"`
    const dlRes = parseUniversal(dlNotes)
    assert.strictEqual(dlRes.report.format, 'Dashlane CSV')
    assert.strictEqual(dlRes.entries.length, 1)
    assert.strictEqual(dlRes.entries[0].entryType, 'note')
    assert.strictEqual(dlRes.entries[0].password, '')

    // Proton Pass note + alias + creditCard + login
    const ppMixed = `type,name,url,email,username,password,note,totp,createTime,modifyTime,vault
note,Nota Proton,,,,,Mi nota segura,,1700000000,1700000000,Personal
alias,Alias Shop,https://shop.test,shop123@passmail.net,,,Alias compras,,1700000000,1700000000,Personal
creditCard,Tarjeta Proton,,,,,"{""cardholderName"":""Ana"",""number"":""4111222233334444"",""expirationDate"":""09/2029"",""verificationNumber"":""321""}",,1700000000,1700000000,Personal`
    const ppRes = parseUniversal(ppMixed)
    assert.strictEqual(ppRes.report.format, 'Proton Pass CSV')
    assert.strictEqual(ppRes.entries.find((e) => e.title === 'Nota Proton')?.entryType, 'note')
    const ppAlias = ppRes.entries.find((e) => e.title === 'Alias Shop')
    assert.strictEqual(ppAlias?.entryType, 'note')
    assert.ok(ppAlias?.notes?.includes('shop123@passmail.net'))
    assert.strictEqual(ppRes.entries.find((e) => e.title === 'Tarjeta Proton')?.entryType, 'card')
    assert.strictEqual(ppRes.entries.find((e) => e.title === 'Tarjeta Proton')?.cardNumber, '4111222233334444')

    // 1Password Spanish Type + 1Password 8 format
    const opEs = `Title,Url,Username,Password,OTPAuth,Favorite,Type,Tags,Notes\nNota Privada,,,,,,Nota segura,,"Texto secreto"\nVisa,,,,,,Tarjeta de crédito,,"Datos"`
    const opEsRes = parseUniversal(opEs)
    assert.strictEqual(opEsRes.report.format, '1Password CSV')
    assert.strictEqual(opEsRes.entries[0].entryType, 'note')
    assert.strictEqual(opEsRes.entries[1].entryType, 'card')

    // LastPass https://sn + card with month name
    const lpCard = `url,username,password,totp,extra,name,grouping,fav\nhttps://sn,,,"","NoteType:Payment Card\nName on Card:Carlos\nNumber:4000111122223333\nSecurity Code:456\nExpiration Date:October,2029\nNotes:Linea 1\nLinea 2",Visa LP,Finanzas,0`
    const lpCardRes = parseUniversal(lpCard)
    assert.strictEqual(lpCardRes.entries[0].entryType, 'card')
    assert.strictEqual(lpCardRes.entries[0].cardExpiryMonth, '10')
    assert.strictEqual(lpCardRes.entries[0].cardExpiryYear, '2029')
    assert.ok(lpCardRes.entries[0].notes?.includes('Linea 2'))

    // Empty PV v2 backup detected properly
    assert.throws(
      () => parseUniversal(JSON.stringify({ schema_version: 2, entries: [] })),
      /copia de seguridad cifrada de Private Vault/i,
    )
  })
})
