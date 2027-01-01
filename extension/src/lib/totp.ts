const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export type TotpAlgorithm = 'SHA-1' | 'SHA-256' | 'SHA-512'

export type ParsedTotpConfig = {
  secret: string
  algorithm: TotpAlgorithm
  digits: number
  period: number
  issuer?: string
  label?: string
}

export type TotpResult = {
  code: string
  remainingSeconds: number
  period: number
  digits: number
  algorithm: TotpAlgorithm
}

function normalizeAlgorithm(raw: string | null): TotpAlgorithm {
  const upper = (raw ?? 'SHA1').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (upper === 'SHA256') return 'SHA-256'
  if (upper === 'SHA512') return 'SHA-512'
  return 'SHA-1'
}

export function decodeBase32(input: string): Uint8Array {
  const clean = input.toUpperCase().replace(/[\s\-=]+/g, '')
  if (!clean) {
    throw new Error('El secreto TOTP está vacío')
  }

  let bits = 0
  let value = 0
  const bytes: number[] = []

  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char)
    if (idx === -1) {
      throw new Error('El secreto TOTP contiene caracteres Base32 no válidos')
    }
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }

  if (bytes.length === 0) {
    throw new Error('El secreto TOTP no tiene bytes válidos')
  }
  return new Uint8Array(bytes)
}

export function parseTotpInput(raw: string): ParsedTotpConfig {
  const trimmed = raw.trim()
  if (!trimmed) {
    throw new Error('Introduce un secreto Base32 o URI otpauth://')
  }

  if (trimmed.toLowerCase().startsWith('otpauth://')) {
    let url: URL
    try {
      url = new URL(trimmed)
    } catch {
      throw new Error('URI otpauth:// no válida')
    }
    const secret = url.searchParams.get('secret') ?? ''
    const digitsRaw = Number(url.searchParams.get('digits') ?? '6')
    const periodRaw = Number(url.searchParams.get('period') ?? '30')
    const digits = digitsRaw === 8 ? 8 : 6
    const period = Number.isFinite(periodRaw) && periodRaw > 0 && periodRaw <= 300 ? Math.floor(periodRaw) : 30
    const algorithm = normalizeAlgorithm(url.searchParams.get('algorithm'))
    const rawPath = url.pathname.replace(/^\/+/, '')
    let label: string | undefined
    try {
      label = decodeURIComponent(rawPath) || undefined
    } catch {
      label = rawPath || undefined
    }
    const issuer = url.searchParams.get('issuer') ?? undefined
    return { secret, algorithm, digits, period, issuer, label }
  }

  return {
    secret: trimmed,
    algorithm: 'SHA-1',
    digits: 6,
    period: 30,
  }
}

export async function generateTotp(raw: string, timestampMs = Date.now()): Promise<TotpResult> {
  const config = parseTotpInput(raw)
  const keyBytes = decodeBase32(config.secret)
  const keyBuffer = keyBytes.buffer.slice(
    keyBytes.byteOffset,
    keyBytes.byteOffset + keyBytes.byteLength,
  ) as ArrayBuffer

  const epochSeconds = Math.floor(timestampMs / 1000)
  const counter = Math.floor(epochSeconds / config.period)
  const remainingSeconds = config.period - (epochSeconds % config.period)

  const counterBuf = new ArrayBuffer(8)
  const view = new DataView(counterBuf)
  const high = Math.floor(counter / 0x1_0000_0000)
  const low = counter >>> 0
  view.setUint32(0, high, false)
  view.setUint32(4, low, false)

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBuffer,
    { name: 'HMAC', hash: config.algorithm },
    false,
    ['sign'],
  )

  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', cryptoKey, counterBuf))
  const offset = signature[signature.length - 1] & 0x0f
  const binCode =
    ((signature[offset] & 0x7f) << 24) |
    ((signature[offset + 1] & 0xff) << 16) |
    ((signature[offset + 2] & 0xff) << 8) |
    (signature[offset + 3] & 0xff)

  const mod = 10 ** config.digits
  const code = String(binCode % mod).padStart(config.digits, '0')

  return {
    code,
    remainingSeconds,
    period: config.period,
    digits: config.digits,
    algorithm: config.algorithm,
  }
}
