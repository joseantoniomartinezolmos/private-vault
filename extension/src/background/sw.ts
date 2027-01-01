declare const chrome: any

const AUTOLOCK_ALARM = 'pv-autolock'
const DEFAULT_AUTOLOCK_MINUTES = 15
const PENDING_SAVE_KEY = 'pv_pending_save'

async function resetAutoLockAlarm(minutes = DEFAULT_AUTOLOCK_MINUTES): Promise<void> {
  if (!chrome?.alarms) return
  try {
    await chrome.alarms.clear(AUTOLOCK_ALARM)
    chrome.alarms.create(AUTOLOCK_ALARM, { delayInMinutes: Math.max(1, minutes) })
  } catch {
    /* ignore */
  }
}

async function lockAllInBackground(): Promise<void> {
  try {
    await chrome.alarms?.clear?.(AUTOLOCK_ALARM)
    if (chrome?.storage?.session) {
      const all = await chrome.storage.session.get(null)
      const keysToRemove = Object.keys(all).filter(
        (k) => k.startsWith('pv_vault_key::') || k === PENDING_SAVE_KEY || k === 'pv_unlocked_entries',
      )
      if (keysToRemove.length > 0) {
        await chrome.storage.session.remove(keysToRemove)
      }
    }
    await chrome.action?.setBadgeText?.({ text: '' })
  } catch {
    /* ignore */
  }
}

chrome?.alarms?.onAlarm?.addListener?.((alarm: { name?: string }) => {
  if (alarm?.name === AUTOLOCK_ALARM) {
    void lockAllInBackground()
  }
})

chrome?.runtime?.onInstalled?.addListener?.(() => {
  console.log('Private Vault Extension v2 installed')
})

chrome?.runtime?.onMessage?.addListener?.(
  (message: any, _sender: any, sendResponse: (res: any) => void) => {
    const type = message?.type
    if (!type) return false

    if (type === 'PV_UNLOCKED_SYNC') {
      void (async () => {
        await resetAutoLockAlarm(message.autoLockMinutes)
        sendResponse({ ok: true })
      })()
      return true
    }

    if (type === 'PV_RESET_AUTOLOCK') {
      void resetAutoLockAlarm(message.autoLockMinutes).then(() => sendResponse({ ok: true }))
      return true
    }

    if (type === 'PV_LOCK_NOW') {
      void lockAllInBackground().then(() => sendResponse({ ok: true }))
      return true
    }

    if (type === 'PV_CAPTURE_SUBMIT') {
      void (async () => {
        const username = typeof message.username === 'string' ? message.username.trim() : ''
        const password = typeof message.password === 'string' ? message.password : ''
        const url = typeof message.url === 'string' ? message.url : ''
        if (password && chrome?.storage?.session) {
          await chrome.storage.session.set({
            [PENDING_SAVE_KEY]: {
              url,
              username,
              password,
              capturedAt: Date.now(),
            },
          })
          await chrome.action?.setBadgeText?.({ text: '+' })
          await chrome.action?.setBadgeBackgroundColor?.({ color: '#ec4899' })
        }
        sendResponse({ ok: true })
      })()
      return true
    }

    if (type === 'PV_FILL_TAB') {
      void (async () => {
        try {
          const tabId = message.tabId
          if (!tabId) {
            sendResponse({ ok: false, error: 'Pestaña activa no disponible' })
            return
          }
          await chrome.scripting.executeScript({
            target: { tabId },
            files: ['assets/content.js'],
          })
          const result = await chrome.tabs.sendMessage(tabId, {
            type: 'PV_FILL_CREDENTIALS',
            username: message.username || '',
            password: message.password || '',
          })
          await resetAutoLockAlarm()
          sendResponse({ ok: true, filled: Boolean(result?.filled) })
        } catch (err: any) {
          sendResponse({ ok: false, error: err?.message || 'No se pudo rellenar esta página' })
        }
      })()
      return true
    }

    return false
  },
)
