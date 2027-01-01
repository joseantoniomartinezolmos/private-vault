import { describe, it, expect } from 'vitest'
import {
  importAesGcmKey,
  randomBytes,
  encryptRecordPayload,
  decryptRecordPayload,
} from './crypto'

describe('Phase 3: Encryption with AAD ("pv:v2:" + record_id)', () => {
  it('correctly encrypts and decrypts with valid AAD, and fails on mismatched record ID', async () => {
    const rawKey = randomBytes(32)
    const key = await importAesGcmKey(rawKey)

    const recordIdA = '11111111-1111-4111-8111-111111111111'
    const recordIdB = '22222222-2222-4222-8222-222222222222'

    const payloadA = {
      t: 'entry',
      id: recordIdA,
      title: 'Secret Login A',
      password: 'PasswordA123!',
    }

    // 1. Encrypt record A
    const encA = await encryptRecordPayload(key, recordIdA, payloadA)
    expect(encA.enc_v).toBe(2)

    // 2. Decrypt record A with correct recordIdA -> MUST SUCCEED
    const decA = await decryptRecordPayload<typeof payloadA>(
      key,
      recordIdA,
      encA.ciphertext_b64,
      encA.nonce_b64,
      encA.enc_v,
    )
    expect(decA.title).toBe('Secret Login A')
    expect(decA.password).toBe('PasswordA123!')

    // 3. Attempt to decrypt ciphertext of record A with recordIdB (tampered / swapped ID) -> MUST FAIL
    let failedAsExpected = false
    try {
      await decryptRecordPayload(
        key,
        recordIdB,
        encA.ciphertext_b64,
        encA.nonce_b64,
        encA.enc_v,
      )
    } catch {
      failedAsExpected = true
    }
    expect(failedAsExpected).toBe(true)
  })
})
