import { aesGcmEncryptB64, aesGcmDecryptB64, importAesGcmKey, randomBytes } from './crypto'
import { bytesToB64, b64ToBytes } from './base64'

export type AttachmentPayload = {
  filename: string
  mimeType: string
  data: string // base64 del contenido del archivo
}

export async function encryptAttachment(
  vaultKey: Uint8Array,
  file: File,
): Promise<{ blob: Blob; nonceB64: string }> {
  const buf = await file.arrayBuffer()
  const payload: AttachmentPayload = {
    filename: file.name,
    mimeType: file.type || 'application/octet-stream',
    data: bytesToB64(new Uint8Array(buf)),
  }
  const plaintext = new TextEncoder().encode(JSON.stringify(payload))
  const key = await importAesGcmKey(vaultKey)
  const nonce = randomBytes(12)
  const ciphertextB64 = await aesGcmEncryptB64(key, plaintext, nonce)
  const ciphertextBytes = b64ToBytes(ciphertextB64)
  return { blob: new Blob([ciphertextBytes] as BlobPart[]), nonceB64: bytesToB64(nonce) }
}

export async function decryptAttachment(
  vaultKey: Uint8Array,
  ciphertextBytes: Uint8Array,
  nonceB64: string,
): Promise<AttachmentPayload> {
  const key = await importAesGcmKey(vaultKey)
  const ciphertextB64 = bytesToB64(ciphertextBytes)
  const plaintext = await aesGcmDecryptB64(key, ciphertextB64, nonceB64)
  return JSON.parse(new TextDecoder().decode(plaintext)) as AttachmentPayload
}
