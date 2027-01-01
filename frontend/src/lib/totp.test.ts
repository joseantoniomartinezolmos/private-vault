import { describe, it, expect } from 'vitest'
import { generateTotp, parseTotpInput, decodeBase32 } from './totp'

// Clave de prueba oficial RFC 6238 ASCII "12345678901234567890" (20 bytes)
const RFC6238_SHA1_BASE32 = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'

describe('TOTP RFC 6238 Authenticator', () => {
  it('generates RFC 6238 SHA-1 test vectors accurately', async () => {
    // En t = 59s, RFC 6238 (8 dígitos) = 94287082 -> 6 dígitos = 287082
    const r59 = await generateTotp(
      `otpauth://totp/Test:user?secret=${RFC6238_SHA1_BASE32}&digits=8&period=30&algorithm=SHA1`,
      59_000,
    )
    expect(r59.code).toBe('94287082')

    const r59_6 = await generateTotp(RFC6238_SHA1_BASE32, 59_000)
    expect(r59_6.code).toBe('287082')
    expect(r59_6.remainingSeconds).toBe(1)

    // En t = 1111111109s -> RFC 6238 (8 dígitos) = 07081804
    const r111 = await generateTotp(
      `otpauth://totp/Test?secret=${RFC6238_SHA1_BASE32}&digits=8`,
      1_111_111_109_000,
    )
    expect(r111.code).toBe('07081804')

    // En t = 1234567890s -> RFC 6238 (8 dígitos) = 89005924
    const r123 = await generateTotp(
      `otpauth://totp/Test?secret=${RFC6238_SHA1_BASE32}&digits=8`,
      1_234_567_890_000,
    )
    expect(r123.code).toBe('89005924')
  })

  it('normalizes spaces, hyphens and lowercase in Base32 secrets', async () => {
    const a = await generateTotp('gezd gnbv-gy3t qojq gezd gnbv gy3t qojq', 59_000)
    const b = await generateTotp(RFC6238_SHA1_BASE32, 59_000)
    expect(a.code).toBe(b.code)
  })

  it('parses otpauth URI with custom period, algorithm and issuer', () => {
    const parsed = parseTotpInput(
      `otpauth://totp/GitHub:alice@example.com?secret=${RFC6238_SHA1_BASE32}&issuer=GitHub&algorithm=SHA256&digits=6&period=60`,
    )
    expect(parsed.issuer).toBe('GitHub')
    expect(parsed.label).toBe('GitHub:alice@example.com')
    expect(parsed.algorithm).toBe('SHA-256')
    expect(parsed.period).toBe(60)
    expect(parsed.digits).toBe(6)
  })

  it('rejects invalid Base32 strings', () => {
    expect(() => decodeBase32('INVALID!SECRET*0189')).toThrow()
    expect(() => decodeBase32('   ')).toThrow()
  })
})
