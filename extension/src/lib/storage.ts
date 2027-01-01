import { StoredAccount } from './types'
import { bytesToB64, b64ToBytes } from './base64'

declare const chrome: any


// Fallback memory session store for non-extension environments (e.g. preview)
const memorySessionStore: Record<string, string> = {}

export async function getAccounts(): Promise<StoredAccount[]> {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    return new Promise((resolve) => {
      chrome.storage.local.get(['pv_accounts'], (result: any) => {
        resolve(result.pv_accounts || [])
      })
    })
  } else {
    const raw = localStorage.getItem('pv_accounts')
    return raw ? JSON.parse(raw) : []
  }
}

export async function saveAccounts(accounts: StoredAccount[]): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    return new Promise((resolve) => {
      chrome.storage.local.set({ pv_accounts: accounts }, () => {
        resolve()
      })
    })
  } else {
    localStorage.setItem('pv_accounts', JSON.stringify(accounts))
  }
}

export async function getActiveAccountId(): Promise<string | null> {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    return new Promise((resolve) => {
      chrome.storage.local.get(['pv_active_account_id'], (result: any) => {
        resolve(result.pv_active_account_id || null)
      })
    })
  } else {
    return localStorage.getItem('pv_active_account_id')
  }
}

export async function setActiveAccountId(accountId: string | null): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    return new Promise((resolve) => {
      if (accountId === null) {
        chrome.storage.local.remove(['pv_active_account_id'], () => resolve())
      } else {
        chrome.storage.local.set({ pv_active_account_id: accountId }, () => resolve())
      }
    })
  } else {
    if (accountId === null) {
      localStorage.removeItem('pv_active_account_id')
    } else {
      localStorage.setItem('pv_active_account_id', accountId)
    }
  }
}

export async function getActiveAccount(): Promise<StoredAccount | null> {
  const accounts = await getAccounts()
  const activeId = await getActiveAccountId()
  if (!activeId) return accounts[0] || null
  return accounts.find(a => a.accountId === activeId) || accounts[0] || null
}

export async function getVaultKey(accountId: string): Promise<Uint8Array | null> {
  const keyName = `pv_vault_key::${accountId}`
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
    return new Promise((resolve) => {
      chrome.storage.session.get([keyName], (result: any) => {
        const b64 = result[keyName]
        if (b64) {
          try {
            resolve(b64ToBytes(b64))
          } catch {
            resolve(null)
          }
        } else {
          resolve(null)
        }
      })
    })
  } else {
    const b64 = memorySessionStore[keyName] || sessionStorage.getItem(keyName)
    if (b64) {
      try {
        return b64ToBytes(b64)
      } catch {
        return null
      }
    }
    return null
  }
}

export async function setVaultKey(accountId: string, key: Uint8Array): Promise<void> {
  const keyName = `pv_vault_key::${accountId}`
  const b64 = bytesToB64(key)
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
    return new Promise((resolve) => {
      chrome.storage.session.set({ [keyName]: b64 }, () => {
        resolve()
      })
    })
  } else {
    memorySessionStore[keyName] = b64
    sessionStorage.setItem(keyName, b64)
  }
}

export async function clearVaultKey(accountId: string): Promise<void> {
  const keyName = `pv_vault_key::${accountId}`
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
    return new Promise((resolve) => {
      chrome.storage.session.remove([keyName], () => {
        resolve()
      })
    })
  } else {
    delete memorySessionStore[keyName]
    sessionStorage.removeItem(keyName)
  }
}

export async function clearAllVaultKeys(): Promise<void> {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
    return new Promise((resolve) => {
      chrome.storage.session.clear(() => {
        resolve()
      })
    })
  } else {
    for (const key of Object.keys(memorySessionStore)) {
      delete memorySessionStore[key]
    }
    sessionStorage.clear()
  }
}

const MAX_RECENT_IDS = 8

export async function getRecentEntryIds(accountId: string): Promise<string[]> {
  const keyName = `pv_recent_ids::${accountId}`
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    return new Promise((resolve) => {
      chrome.storage.local.get([keyName], (result: any) => {
        const arr = result[keyName]
        resolve(Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [])
      })
    })
  } else {
    try {
      const raw = localStorage.getItem(keyName)
      const parsed = raw ? JSON.parse(raw) : []
      return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : []
    } catch {
      return []
    }
  }
}

export async function pushRecentEntryId(accountId: string, entryId: string): Promise<string[]> {
  const keyName = `pv_recent_ids::${accountId}`
  const existing = await getRecentEntryIds(accountId)
  const next = [entryId, ...existing.filter((id) => id !== entryId)].slice(0, MAX_RECENT_IDS)
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    await new Promise<void>((resolve) => {
      chrome.storage.local.set({ [keyName]: next }, () => resolve())
    })
  } else {
    localStorage.setItem(keyName, JSON.stringify(next))
  }
  return next
}

export async function clearRecentEntryIds(accountId: string): Promise<void> {
  const keyName = `pv_recent_ids::${accountId}`
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    await new Promise<void>((resolve) => {
      chrome.storage.local.remove([keyName], () => resolve())
    })
  } else {
    localStorage.removeItem(keyName)
  }
}
