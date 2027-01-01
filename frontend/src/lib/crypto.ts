import { argon2idAsync } from '@noble/hashes/argon2.js'
import { b64ToBytes, bytesToB64 } from './base64'

export type KdfParams = {
  algorithm: 'argon2id'
  opslimit: number
  memlimit_kib: number
  output_len: number
}

export const DEFAULT_KDF_PARAMS: KdfParams = {
  algorithm: 'argon2id',
  opslimit: 2,
  memlimit_kib: 65536,
  output_len: 32,
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export async function sha256(bytes: Uint8Array): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(bytes))
  return new Uint8Array(digest)
}

/** Argon2id (misma lógica que libsodium ARGON2ID13: t=opslimit, m=KiB, p=1). */
export async function deriveMasterKeyBytes(
  password: string,
  authSaltB64: string,
  kdfParams: KdfParams,
): Promise<Uint8Array> {
  const salt = b64ToBytes(authSaltB64)
  if (salt.byteLength !== 16) throw new Error('Invalid salt length')

  return argon2idAsync(password, salt, {
    t: kdfParams.opslimit,
    m: kdfParams.memlimit_kib,
    p: 1,
    dkLen: kdfParams.output_len,
  })
}

export async function authVerifierB64(masterKeyBytes: Uint8Array): Promise<string> {
  const hashed = await sha256(masterKeyBytes)
  return bytesToB64(hashed)
}

export function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n))
}

export async function importAesGcmKey(raw32: Uint8Array): Promise<CryptoKey> {
  if (raw32.byteLength !== 32) throw new Error('Expected 32-byte key')
  return crypto.subtle.importKey('raw', toArrayBuffer(raw32), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

export async function aesGcmEncryptB64(
  key: CryptoKey,
  plaintext: Uint8Array,
  nonce12: Uint8Array,
  additionalData?: Uint8Array,
): Promise<string> {
  const params: AesGcmParams = {
    name: 'AES-GCM',
    iv: toArrayBuffer(nonce12),
  }
  if (additionalData) {
    params.additionalData = toArrayBuffer(additionalData)
  }
  const ct = await crypto.subtle.encrypt(params, key, toArrayBuffer(plaintext))
  return bytesToB64(new Uint8Array(ct))
}

export async function aesGcmDecryptB64(
  key: CryptoKey,
  ciphertextB64: string,
  nonce12B64: string,
  additionalData?: Uint8Array,
): Promise<Uint8Array> {
  const ct = b64ToBytes(ciphertextB64)
  const iv = b64ToBytes(nonce12B64)
  const params: AesGcmParams = {
    name: 'AES-GCM',
    iv: toArrayBuffer(iv),
  }
  if (additionalData) {
    params.additionalData = toArrayBuffer(additionalData)
  }
  const pt = await crypto.subtle.decrypt(params, key, toArrayBuffer(ct))
  return new Uint8Array(pt)
}

export function makeRecordAad(recordId: string): Uint8Array {
  return utf8ToBytes(`pv:v2:${recordId}`)
}

export async function encryptRecordPayload(
  vaultKey: CryptoKey,
  recordId: string,
  payload: Record<string, unknown>,
): Promise<{ ciphertext_b64: string; nonce_b64: string; enc_v: number }> {
  const nonce = randomBytes(12)
  const plainBytes = utf8ToBytes(JSON.stringify(payload))
  const aad = makeRecordAad(recordId)
  const ciphertext_b64 = await aesGcmEncryptB64(vaultKey, plainBytes, nonce, aad)
  return {
    ciphertext_b64,
    nonce_b64: bytesToB64(nonce),
    enc_v: 2,
  }
}

export async function decryptRecordPayload<T = Record<string, unknown>>(
  vaultKey: CryptoKey,
  recordId: string,
  ciphertext_b64: string,
  nonce_b64: string,
  enc_v: number,
): Promise<T> {
  if (enc_v !== 2) {
    throw new Error(`Unsupported enc_v: ${enc_v}`)
  }
  const aad = makeRecordAad(recordId)
  const plainBytes = await aesGcmDecryptB64(vaultKey, ciphertext_b64, nonce_b64, aad)
  const jsonStr = bytesToUtf8(plainBytes)
  return JSON.parse(jsonStr) as T
}

export async function wrapVaultKeyWithMasterKey(
  masterKeyBytes: Uint8Array,
  vaultKeyBytes: Uint8Array,
): Promise<{ wrapped_b64: string; nonce_b64: string }> {
  const masterKey = await importAesGcmKey(masterKeyBytes)
  const nonce = randomBytes(12)
  const wrapped = await aesGcmEncryptB64(masterKey, vaultKeyBytes, nonce)
  return { wrapped_b64: wrapped, nonce_b64: bytesToB64(nonce) }
}

export async function unwrapVaultKeyWithMasterKey(
  masterKeyBytes: Uint8Array,
  wrappedVaultKeyB64: string,
  wrappedNonceB64: string,
): Promise<Uint8Array> {
  const masterKey = await importAesGcmKey(masterKeyBytes)
  const pt = await aesGcmDecryptB64(masterKey, wrappedVaultKeyB64, wrappedNonceB64)
  return pt
}

export function utf8ToBytes(s: string): Uint8Array {
  return new TextEncoder().encode(s)
}

export function bytesToUtf8(b: Uint8Array): string {
  return new TextDecoder().decode(b)
}
