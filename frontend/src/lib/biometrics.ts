import { bytesToB64, b64ToBytes } from './base64'

const DB_NAME = 'pv_biometrics_db'
const DB_VERSION = 1
const STORE_NAME = 'biometric_credentials'

interface BiometricRecord {
  username: string
  credentialIdB64: string
  wrappedVaultKeyB64: string
  nonceB64: string
  enabledAt: string
  deviceName: string
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idbPut(key: string, value: unknown): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(value, key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).get(key)
      req.onsuccess = () => resolve(req.result as T)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

async function idbDelete(key: string): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(key)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

function detectDeviceName(): string {
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/i.test(ua)) return 'Apple iOS (Face ID / Touch ID)'
  if (/Macintosh/i.test(ua)) return 'macOS (Touch ID / Clave de sistema)'
  if (/Android/i.test(ua)) return 'Android (Huella / Reconocimiento / PIN)'
  if (/Windows/i.test(ua)) return 'Windows (Windows Hello / PIN)'
  if (/Linux/i.test(ua)) return 'Linux (Autenticador de plataforma)'
  return 'Autenticador del Dispositivo'
}

/**
 * Comprueba si el hardware y el navegador soportan autenticación biométrica/de dispositivo (WebAuthn Platform Authenticator).
 */
export async function isBiometricsAvailable(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  if (!window.PublicKeyCredential) return false
  if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function') return false

  try {
    const available = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
    return !!available
  } catch {
    return false
  }
}

/**
 * Comprueba si la biometría está configurada y habilitada localmente para este usuario.
 */
export async function isBiometricsEnabled(username: string): Promise<boolean> {
  try {
    const record = await idbGet<BiometricRecord>(`bio_${username.toLowerCase()}`)
    return !!record && !!record.credentialIdB64
  } catch {
    return false
  }
}

/**
 * Devuelve información del registro biométrico de este usuario si existe.
 */
export async function getBiometricsInfo(username: string): Promise<{ enabledAt: string; deviceName: string } | null> {
  try {
    const record = await idbGet<BiometricRecord>(`bio_${username.toLowerCase()}`)
    if (!record) return null
    return {
      enabledAt: record.enabledAt,
      deviceName: record.deviceName,
    }
  } catch {
    return null
  }
}

/**
 * Registra las credenciales biométricas locales (Face ID, Touch ID, Windows Hello, Android)
 * y almacena la clave del almacén cifrada localmente con una clave AES-GCM no exportable.
 */
export async function registerBiometrics(
  username: string,
  vaultKey: Uint8Array,
): Promise<{ success: boolean; error?: string }> {
  const available = await isBiometricsAvailable()
  if (!available) {
    return {
      success: false,
      error: 'Tu navegador o dispositivo actual no tiene un sensor biométrico o clave de dispositivo compatible activa.',
    }
  }

  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32))
    const userId = new TextEncoder().encode(username.toLowerCase())

    // Solicitar al sistema operativo la creación de credencial biométrica de plataforma
    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: {
          name: 'Private Vault',
          id: window.location.hostname || 'localhost',
        },
        user: {
          id: userId,
          name: username,
          displayName: username,
        },
        pubKeyCredParams: [
          { alg: -7, type: 'public-key' }, // ES256
          { alg: -257, type: 'public-key' }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform', // Face ID, Touch ID, Windows Hello, Android
          userVerification: 'required', // Obligatorio verificar biometría o PIN de dispositivo
          residentKey: 'preferred',
        },
        timeout: 60000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null

    if (!credential) {
      return { success: false, error: 'No se completó la verificación biométrica.' }
    }

    const credentialIdB64 = bytesToB64(new Uint8Array(credential.rawId))

    // Generar clave de envoltura local no exportable en WebCrypto
    const wrappingKey = await crypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false, // non-extractable: no puede ser leída como texto
      ['encrypt', 'decrypt'],
    )

    const nonce = crypto.getRandomValues(new Uint8Array(12))
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce as any },
      wrappingKey,
      vaultKey as any,
    )

    // Guardar clave de envoltura y datos en IndexedDB
    await idbPut(`wrap_key_${username.toLowerCase()}`, wrappingKey)
    await idbPut(`bio_${username.toLowerCase()}`, {
      username: username.toLowerCase(),
      credentialIdB64,
      wrappedVaultKeyB64: bytesToB64(new Uint8Array(ciphertext)),
      nonceB64: bytesToB64(nonce),
      enabledAt: new Date().toISOString(),
      deviceName: detectDeviceName(),
    } as BiometricRecord)

    return { success: true }
  } catch (err: any) {
    if (err.name === 'NotAllowedError') {
      return { success: false, error: 'Se canceló la verificación biométrica o el tiempo expiró.' }
    }
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error desconocido al registrar biometría.',
    }
  }
}

/**
 * Desbloquea la clave de la bóveda utilizando Face ID / Touch ID / Windows Hello / Clave de pantalla.
 */
export async function authenticateBiometrics(
  username: string,
): Promise<{ success: boolean; vaultKey?: Uint8Array; error?: string }> {
  try {
    const record = await idbGet<BiometricRecord>(`bio_${username.toLowerCase()}`)
    const wrappingKey = await idbGet<CryptoKey>(`wrap_key_${username.toLowerCase()}`)

    if (!record || !wrappingKey) {
      return { success: false, error: 'No hay credenciales biométricas registradas para este usuario.' }
    }

    const challenge = crypto.getRandomValues(new Uint8Array(32))
    const credentialIdBytes = b64ToBytes(record.credentialIdB64)

    // Lanzar el aviso nativo de biometría en el sistema operativo
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [
          {
            id: credentialIdBytes as any,
            type: 'public-key',
          },
        ],
        userVerification: 'required', // Obligatorio Face ID / Huella / PIN
        timeout: 60000,
      },
    })

    if (!assertion) {
      return { success: false, error: 'Verificación biométrica rechazada.' }
    }

    // Descifrar la vault key con la clave no exportable de WebCrypto
    const ciphertext = b64ToBytes(record.wrappedVaultKeyB64)
    const nonce = b64ToBytes(record.nonceB64)

    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce as any },
      wrappingKey,
      ciphertext as any,
    )

    return { success: true, vaultKey: new Uint8Array(decrypted) }
  } catch (err: any) {
    if (err.name === 'NotAllowedError') {
      return { success: false, error: 'Verificación cancelada por el usuario.' }
    }
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Error al verificar biometría.',
    }
  }
}

/**
 * Desactiva y borra inmediatamente las credenciales biométricas y la clave de envoltura local.
 */
export async function disableBiometrics(username: string): Promise<void> {
  try {
    await idbDelete(`bio_${username.toLowerCase()}`)
    await idbDelete(`wrap_key_${username.toLowerCase()}`)
  } catch (err) {
    console.error('Error al desactivar biometría:', err)
  }
}
