import { aesGcmEncryptB64, aesGcmDecryptB64, importAesGcmKey, randomBytes, utf8ToBytes } from './crypto'
import { bytesToB64 } from './base64'

const GROUP_SIZE = 4
const GROUPS = 6

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // sin caracteres ambiguos (0/O, 1/I/l)

function bytesToReadableCode(bytes: Uint8Array): string {
  let bits = 0, value = 0, output = ''
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      output += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) output += ALPHABET[(value << (5 - bits)) & 31]
  const groups: string[] = []
  for (let i = 0; i < output.length; i += GROUP_SIZE) groups.push(output.slice(i, i + GROUP_SIZE))
  return groups.slice(0, GROUPS).join('-')
}

function readableCodeToBytes(code: string): Uint8Array {
  const clean = code.replace(/-/g, '').toUpperCase()
  let bits = 0, value = 0
  const out: number[] = []
  for (const char of clean) {
    const idx = ALPHABET.indexOf(char)
    if (idx === -1) continue
    value = (value << 5) | idx
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

function normalizeRecoveryCode(displayCode: string): string {
  return bytesToReadableCode(readableCodeToBytes(displayCode))
}

async function deriveRecoveryKeyBytes(displayCode: string): Promise<Uint8Array> {
  const normalized = normalizeRecoveryCode(displayCode)
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(utf8ToBytes(normalized)))
  return new Uint8Array(digest)
}

export type RecoveryKitBundle = {
  displayCode: string                 // para mostrar/imprimir al usuario, UNA SOLA VEZ
  recoveryWrappedVaultKeyB64: string
  recoveryWrappedNonceB64: string
  recoveryVerifierB64: string
}

export async function generateRecoveryKit(vaultKey: Uint8Array): Promise<RecoveryKitBundle> {
  const displayCode = bytesToReadableCode(randomBytes(15))
  const recoveryKeyBytes = await deriveRecoveryKeyBytes(displayCode)
  const aesKey = await importAesGcmKey(recoveryKeyBytes)
  const nonce = randomBytes(12)
  const recoveryWrappedVaultKeyB64 = await aesGcmEncryptB64(aesKey, vaultKey, nonce)

  const verifierHash = await crypto.subtle.digest('SHA-256', toArrayBuffer(recoveryKeyBytes))
  const recoveryVerifierB64 = bytesToB64(new Uint8Array(verifierHash))

  recoveryKeyBytes.fill(0)

  return {
    displayCode,
    recoveryWrappedVaultKeyB64,
    recoveryWrappedNonceB64: bytesToB64(nonce),
    recoveryVerifierB64,
  }
}

/** Usado durante el flujo de recuperación: a partir del código introducido por el usuario,
 * recalcula el verifier (para enviarlo al servidor) y deja la clave lista para desenvolver. */
export async function deriveFromRecoveryCode(displayCode: string) {
  const recoveryKeyBytes = await deriveRecoveryKeyBytes(displayCode)
  const verifierHash = await crypto.subtle.digest('SHA-256', toArrayBuffer(recoveryKeyBytes))
  const recoveryVerifierB64 = bytesToB64(new Uint8Array(verifierHash))
  return { recoveryKeyBytes, recoveryVerifierB64 }
}

export async function unwrapVaultKeyWithRecoveryCode(
  recoveryKeyBytes: Uint8Array,
  wrappedVaultKeyB64: string,
  nonceB64: string,
): Promise<Uint8Array> {
  const aesKey = await importAesGcmKey(recoveryKeyBytes)
  return aesGcmDecryptB64(aesKey, wrappedVaultKeyB64, nonceB64)
}
