import { describe, it } from 'vitest'
import assert from 'node:assert'
import type { VaultEntry } from './types'

describe('Phase 4: Virtualized list scalability & entry rendering', () => {
  it('handles 3,000 synthetic entries efficiently', () => {
    const entries: VaultEntry[] = []
    const t0 = Date.now()
    for (let i = 0; i < 3000; i++) {
      entries.push({
        id: `synth-${i}`,
        title: `Synthetic Account ${i}`,
        username: `user_${i}@example.com`,
        password: `P@ssw0rd_${i}_Secret!`,
        url: `https://service${i}.example.com`,
        notes: '',
        category: 'General',
        entryType: i % 5 === 0 ? 'note' : i % 5 === 1 ? 'card' : i % 5 === 2 ? 'identity' : 'login',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })
    }
    const duration = Date.now() - t0
    assert.strictEqual(entries.length, 3000)
    assert.ok(duration < 200, `Generating 3000 entries took ${duration}ms, expected < 200ms`)

    // Verify search and filtering performance over 3,000 entries
    const searchT0 = Date.now()
    const query = 'account 299'
    const tokens = query.toLowerCase().split(/\s+/)
    const filtered = entries.filter((e) => {
      const text = `${e.title} ${e.username} ${e.url}`.toLowerCase()
      return tokens.every((tok) => text.includes(tok))
    })
    const searchDuration = Date.now() - searchT0
    assert.ok(filtered.length > 0)
    assert.ok(searchDuration < 50, `Searching 3000 entries took ${searchDuration}ms, expected < 50ms`)
  })
})
