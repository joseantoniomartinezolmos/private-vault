import nacl from 'tweetnacl'
import { aesGcmEncryptB64, aesGcmDecryptB64, importAesGcmKey, randomBytes } from './crypto'
import { bytesToB64, b64ToBytes } from './base64'

export type KeypairBundle = {
  publicKeyB64: string
  encryptedPrivateKeyB64: string
  encryptedPrivateKeyNonceB64: string
}

/** Genera un par de claves X25519 nuevo y cifra la privada con la vault key. */
export async function generateAndWrapKeypair(vaultKey: Uint8Array): Promise<KeypairBundle> {
  const keyPair = nacl.box.keyPair()
  try {
    const aesKey = await importAesGcmKey(vaultKey)
    const nonce = randomBytes(12)
    const encryptedPrivateKeyB64 = await aesGcmEncryptB64(aesKey, keyPair.secretKey, nonce)
    return {
      publicKeyB64: bytesToB64(keyPair.publicKey),
      encryptedPrivateKeyB64,
      encryptedPrivateKeyNonceB64: bytesToB64(nonce),
    }
  } finally {
    keyPair.secretKey.fill(0)
  }
}

/** Descifra la clave privada propia usando la vault key (ya desbloqueada). */
export async function unwrapPrivateKey(
  vaultKey: Uint8Array,
  encryptedPrivateKeyB64: string,
  nonceB64: string,
): Promise<Uint8Array> {
  const aesKey = await importAesGcmKey(vaultKey)
  return aesGcmDecryptB64(aesKey, encryptedPrivateKeyB64, nonceB64)
}

/** Sella la vault key propia dirigida a la clave pública de otro usuario (sealed box). */
export function sealVaultKeyForRecipient(vaultKey: Uint8Array, recipientPublicKeyB64: string): string {
  const recipientPublicKey = b64ToBytes(recipientPublicKeyB64)
  const ephemeral = nacl.box.keyPair()
  try {
    const nonce = nacl.randomBytes(24)
    const box = nacl.box(vaultKey, nonce, recipientPublicKey, ephemeral.secretKey)
    const combined = new Uint8Array(ephemeral.publicKey.length + nonce.length + box.length)
    combined.set(ephemeral.publicKey, 0)
    combined.set(nonce, ephemeral.publicKey.length)
    combined.set(box, ephemeral.publicKey.length + nonce.length)
    return bytesToB64(combined)
  } finally {
    ephemeral.secretKey.fill(0)
  }
}

/** Abre una caja sellada usando la propia clave privada, para obtener la vault key de otro usuario. */
export function openSealedVaultKey(sealedB64: string, ownPrivateKey: Uint8Array): Uint8Array {
  const combined = b64ToBytes(sealedB64)
  const ephemeralPublicKey = combined.slice(0, 32)
  const nonce = combined.slice(32, 32 + 24)
  const box = combined.slice(32 + 24)
  const opened = nacl.box.open(box, nonce, ephemeralPublicKey, ownPrivateKey)
  if (!opened) throw new Error('No se pudo abrir el acceso de emergencia (claves inválidas)')
  return opened
}
