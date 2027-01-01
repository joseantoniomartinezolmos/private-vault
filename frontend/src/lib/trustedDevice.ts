import { bytesToB64, b64ToBytes } from './base64'
import { registerTrustedDevice, revokeTrustedDevice } from './api'

const DB_NAME = 'pv_trusted_device'
const DB_VERSION = 1
const STORE_NAME = 'keys'
const KEY_RECORD_ID = 'device_key'

// ── IndexedDB helpers ──────────────────────────────────────────────────────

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

// ── Tipos guardados ──────────────────────────────────────────────────────────

interface TrustedDeviceRecord {
  wrappedVaultKeyB64: string
  nonceB64: string
  username: string
  savedAt: string
  deviceId: string
  ttlDays?: number
}

// ── API pública ────────────────────────────────────────────────────────────

/**
 * Activa "Confiar en este dispositivo": genera una clave NO exportable,
 * cifra la vault key actual con ella, y guarda todo en IndexedDB con días de validez.
 */
export async function enableTrustedDevice(username: string, vaultKey: Uint8Array, ttlDays: number = 15): Promise<void> {
  const deviceKey = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false, // extractable: false
    ['encrypt', 'decrypt'],
  )

  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce as any },
    deviceKey,
    vaultKey as any,
  )

  const deviceId = crypto.randomUUID()

  // Registrar el dispositivo en el backend primero (propagar error si falla para no dejar estado inconsistente)
  await registerTrustedDevice({ device_id: deviceId, device_name: "Dispositivo actual" })

  await idbPut(KEY_RECORD_ID, deviceKey)
  await idbPut('vault_blob', {
    wrappedVaultKeyB64: bytesToB64(new Uint8Array(ciphertext)),
    nonceB64: bytesToB64(nonce),
    username,
    savedAt: new Date().toISOString(),
    deviceId,
    ttlDays,
  } as TrustedDeviceRecord)
}

/**
 * Comprueba si este dispositivo tiene una vault key de confianza guardada
 * para el username dado, y si no ha caducado según sus días de validez.
 */
export async function tryAutoUnlock(expectedUsername: string): Promise<Uint8Array | null> {
  try {
    const deviceKey = await idbGet<CryptoKey>(KEY_RECORD_ID)
    const record = await idbGet<TrustedDeviceRecord>('vault_blob')
    if (!deviceKey || !record) return null
    if (record.username !== expectedUsername) return null

    // Verificar caducidad por días configurados (por defecto 15)
    const ttlDays = record.ttlDays ?? 15
    const savedTime = new Date(record.savedAt).getTime()
    const nowTime = Date.now()
    const maxAgeMs = ttlDays * 24 * 60 * 60 * 1000
    if (nowTime - savedTime > maxAgeMs) {
      await disableTrustedDevice()
      return null
    }

    const ciphertext = b64ToBytes(record.wrappedVaultKeyB64)
    const nonce = b64ToBytes(record.nonceB64)

    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce as any },
      deviceKey,
      ciphertext as any,
    )
    return new Uint8Array(plain)
  } catch {
    return null
  }
}

/** Comprueba si HAY un dispositivo de confianza configurado (para mostrar el estado en Ajustes). */
export async function isTrustedDeviceEnabled(): Promise<boolean> {
  const record = await idbGet<TrustedDeviceRecord>('vault_blob')
  if (!record) return false
  const ttlDays = record.ttlDays ?? 15
  const savedTime = new Date(record.savedAt).getTime()
  if (Date.now() - savedTime > ttlDays * 24 * 60 * 60 * 1000) {
    await disableTrustedDevice()
    return false
  }
  return true
}

export async function getTrustedDeviceInfo(): Promise<{ savedAt: string; deviceId: string; ttlDays: number } | null> {
  const record = await idbGet<TrustedDeviceRecord>('vault_blob')
  if (!record) return null
  const ttlDays = record.ttlDays ?? 15
  return { savedAt: record.savedAt, deviceId: record.deviceId, ttlDays }
}

/** Desactiva la función en este dispositivo, borrando la clave y el blob local. */
export async function disableTrustedDevice(): Promise<void> {
  const info = await getTrustedDeviceInfo()
  if (info) {
    try {
      await revokeTrustedDevice(info.deviceId)
    } catch (err) {
      console.error("No se pudo revocar el dispositivo de confianza en el servidor:", err)
    }
  }
  await idbDelete(KEY_RECORD_ID)
  await idbDelete('vault_blob')
}

export async function updateTrustedDeviceTtl(ttlDays: number): Promise<void> {
  const record = await idbGet<TrustedDeviceRecord>('vault_blob')
  if (!record) return
  record.ttlDays = ttlDays
  await idbPut('vault_blob', record)
}

export async function clearLocalTrustedDevice(): Promise<void> {
  await idbDelete(KEY_RECORD_ID)
  await idbDelete('vault_blob')
}

