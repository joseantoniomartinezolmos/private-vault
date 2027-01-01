import { describe, it, expect, vi, afterEach } from 'vitest'
import { evaluateVaultHealth } from './passwordHealth'
import { checkEntriesForBreaches } from './breachCheck'
import type { VaultEntry } from './types'

describe('Password Health & HIBP Breach Check', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('evaluates ONLY active login entries and flags empty, weak, reused, old, and missing-TOTP logins', () => {
    const oldDate = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000).toISOString()
    const freshDate = new Date().toISOString()

    const entries: VaultEntry[] = [
      {
        id: 'login-1',
        entryType: 'login',
        title: 'Site A',
        username: 'alice',
        password: 'password123',
        url: 'https://a.test',
        createdAt: oldDate,
        updatedAt: oldDate,
      },
      {
        id: 'login-2',
        entryType: 'login',
        title: 'Site B',
        username: 'alice',
        password: 'password123',
        url: 'https://b.test',
        createdAt: 'not-a-date',
        updatedAt: 'not-a-date',
      },
      {
        id: 'login-empty',
        entryType: 'login',
        title: 'Incomplete Login',
        username: 'bob',
        password: '',
        createdAt: freshDate,
        updatedAt: freshDate,
      },
      {
        id: 'login-strong',
        entryType: 'login',
        title: 'Strong Account',
        username: 'carol',
        password: 'X9#kL2!mP8$vR4@qW7&nT5*zB',
        totpSecret: 'JBSWY3DPEHPK3PXP',
        createdAt: freshDate,
        updatedAt: freshDate,
      },
      // Non-login types and trashed login MUST be ignored
      {
        id: 'note-1',
        entryType: 'note',
        title: 'Secret Note',
        username: '',
        password: '123',
        notes: 'should never be scored',
        createdAt: oldDate,
        updatedAt: oldDate,
      },
      {
        id: 'card-1',
        entryType: 'card',
        title: 'Visa',
        username: '',
        password: '',
        cardNumber: '4111111111111111',
        createdAt: oldDate,
        updatedAt: oldDate,
      },
      {
        id: 'trashed-1',
        entryType: 'login',
        title: 'Deleted Login',
        username: 'old',
        password: '123',
        deletedAt: freshDate,
        createdAt: oldDate,
        updatedAt: oldDate,
      },
    ]

    const scorePassword = (pw: string) => (pw.length >= 16 ? 4 : 1)
    const report = evaluateVaultHealth(entries, scorePassword)
    expect(report.totalEntries).toBe(4)
    expect(report.emptyPasswordIds).toEqual(['login-empty'])
    expect(report.weakEntryIds).toContain('login-1')
    expect(report.weakEntryIds).toContain('login-2')
    expect(report.weakEntryIds).not.toContain('note-1')
    expect(report.weakEntryIds).not.toContain('trashed-1')
    expect(report.duplicateGroups.length).toBe(1)
    expect(report.duplicateGroups[0]).toEqual(['login-1', 'login-2'])
    expect(report.oldEntryIds).toEqual(['login-1'])
    expect(report.noTotpEntryIds).toContain('login-1')
    expect(report.noTotpEntryIds).not.toContain('login-strong')
    expect(report.score).toBe(25) // 1 healthy (login-strong) out of 4 logins
  })

  it('checkEntriesForBreaches uses K-Anonymity prefix and reports network failures honestly', async () => {
    const login: VaultEntry = {
      id: 'b-1',
      entryType: 'login',
      title: 'Test Breach',
      username: 'u',
      password: 'password', // SHA-1: 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
      createdAt: '',
      updatedAt: '',
    }

    // 1. Simulated HIBP hit via prefix 5BAA6
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('1E4C9B93F3F0682250B6CF8331B7EE68FD8:98765\r\n00000000000000000000000000000000000:1\r\n', {
        status: 200,
      }),
    )

    const summary = await checkEntriesForBreaches([login])
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.pwnedpasswords.com/range/5BAA6',
      expect.objectContaining({ headers: expect.objectContaining({ 'Add-Padding': 'true' }) }),
    )
    expect(summary.results).toEqual([{ entryId: 'b-1', count: 98765 }])
    expect(summary.checkedCount).toBe(1)
    expect(summary.failedCount).toBe(0)

    // 2. Network failure must NOT silently report 0 breaches as clean
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const failSummary = await checkEntriesForBreaches([login])
    expect(failSummary.results.length).toBe(0)
    expect(failSummary.checkedCount).toBe(0)
    expect(failSummary.failedCount).toBe(1)
    expect(failSummary.errorMessage).toBeTruthy()
  })
})
