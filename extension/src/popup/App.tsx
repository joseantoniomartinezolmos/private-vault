import React, { useState, useEffect, useRef, useMemo } from 'react'
import {
  Lock,
  UserPlus,
  KeyRound,
  User,
  Plus,
  Search,
  ShieldCheck,
  ShieldAlert,
  Activity,
  LogOut,
  Bell,
  Eye,
  EyeOff,
  CreditCard,
  FileText,
  Phone,
  Trash2,
  Check,
  ChevronsUpDown,
  ChevronLeft,
  RefreshCw,
  X,
  Copy,
  Wifi,
  Folder,
  FolderMinus,
  Maximize2,
  Archive,
  MoreHorizontal,
} from 'lucide-react'
import { Toaster, toast } from 'sonner'

import { StoredAccount, VaultEntry, VaultFolder } from '../lib/types'
import {
  getAccounts,
  saveAccounts,
  setActiveAccountId,
  getActiveAccount,
  getVaultKey,
  setVaultKey,
  clearVaultKey,
  getRecentEntryIds,
  pushRecentEntryId,
  clearRecentEntryIds,
} from '../lib/storage'
import {
  getAuthParams,
  login,
  loginTotp,
  logout,
  v2GetVaultKey,
  v2Sync,
  v2PutRecord,
} from '../lib/api'
import {
  deriveMasterKeyBytes,
  authVerifierB64,
  importAesGcmKey,
  encryptRecordPayload,
  decryptRecordPayload,
  unwrapVaultKeyWithMasterKey,
} from '../lib/crypto'
import { copySecretWithClear } from '../lib/clipboard'
import { getRecentActivity } from '../lib/recentActivity'
import { generatePassword } from '../lib/passwordGenerator'
import { evaluateMasterPassword } from '../lib/passwordStrength'
import { evaluateVaultHealth } from '../lib/passwordHealth'
import { EntryDetailView } from './components/EntryDetailView'

declare const chrome: any

type ViewMode = 'vault' | 'folders' | 'trash'
type SortMode = 'updated' | 'title_asc' | 'title_desc'

function extractHostname(url: string): string {
  try {
    return new URL(url.startsWith('http') ? url : `https://${url}`).hostname
      .replace(/^www\./i, '')
      .toLowerCase()
  } catch {
    return ''
  }
}

async function ensureHostPermission(baseUrl: string): Promise<boolean> {
  if (typeof chrome === 'undefined' || !chrome.permissions?.request) return true
  try {
    const parsed = new URL(baseUrl)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
    const originPattern = `${parsed.origin}/*`
    if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') return true
    const hasPerm = await chrome.permissions.contains({ origins: [originPattern] })
    if (hasPerm) return true
    return Boolean(await chrome.permissions.request({ origins: [originPattern] }))
  } catch {
    return false
  }
}

function renderEntryTile(entry: VaultEntry, size: 'sm' | 'md' = 'md') {
  const type = entry.entryType || 'login'
  const dim = size === 'sm' ? 'w-8 h-8 rounded-lg' : 'w-9 h-9 rounded-xl'
  const iconDim = size === 'sm' ? 'w-4 h-4' : 'w-4.5 h-4.5'

  switch (type) {
    case 'note':
      return (
        <div className={`${dim} bg-[#f5b7e0]/20 border border-[#f5b7e0]/25 flex items-center justify-center shrink-0`}>
          <FileText className={`${iconDim} text-[#f5b7e0]`} />
        </div>
      )
    case 'card':
      return (
        <div className={`${dim} bg-emerald-500/20 border border-emerald-500/25 flex items-center justify-center shrink-0`}>
          <CreditCard className={`${iconDim} text-emerald-400`} />
        </div>
      )
    case 'identity':
      return (
        <div className={`${dim} bg-sky-500/20 border border-sky-500/25 flex items-center justify-center shrink-0`}>
          <User className={`${iconDim} text-sky-400`} />
        </div>
      )
    case 'contact':
      return (
        <div className={`${dim} bg-amber-500/20 border border-amber-500/25 flex items-center justify-center shrink-0`}>
          <Phone className={`${iconDim} text-amber-400`} />
        </div>
      )
    case 'wifi':
      return (
        <div className={`${dim} bg-indigo-500/20 border border-indigo-500/25 flex items-center justify-center shrink-0`}>
          <Wifi className={`${iconDim} text-indigo-400`} />
        </div>
      )
    default:
      return (
        <div className={`${dim} bg-cyan-400/90 flex items-center justify-center shrink-0`}>
          <KeyRound className={`${iconDim} text-[#0e0e0e]`} />
        </div>
      )
  }
}

export default function App() {
  const [accounts, setAccounts] = useState<StoredAccount[]>([])
  const [activeAccount, setActiveAccount] = useState<StoredAccount | null>(null)
  const [viewState, setViewState] = useState<'login' | 'locked' | 'unlocked'>('locked')
  const [loading, setLoading] = useState(false)
  const [syncing, setSyncing] = useState(false)

  // Login state
  const [serverUrl, setServerUrl] = useState('')
  const [loginUsername, setLoginUsername] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [totpRequired, setTotpRequired] = useState(false)
  const [totpCode, setTotpCode] = useState('')
  const [preAuthToken, setPreAuthToken] = useState('')

  // Unlock state
  const [unlockPassword, setUnlockPassword] = useState('')
  const [showUnlockPassword, setShowUnlockPassword] = useState(false)

  // Vault state
  const [vaultKey, setLocalVaultKey] = useState<Uint8Array | null>(null)
  const [vaultEntries, setVaultEntries] = useState<VaultEntry[]>([])
  const [vaultFolders, setVaultFolders] = useState<VaultFolder[]>([])
  const [recentEntryIds, setRecentEntryIds] = useState<string[]>([])
  const recordMetaRef = useRef<Map<string, { version: number; rawPayload: Record<string, unknown> }>>(new Map())
  const [activeTabInfo, setActiveTabInfo] = useState<{ tabId: number; url: string; hostname: string } | null>(null)
  const [pendingSave, setPendingSave] = useState<{ url: string; username: string; password: string } | null>(null)

  // Navigation & filter state (NordPass style)
  const [viewMode, setViewMode] = useState<ViewMode>('vault')
  const [selectedFolderId, setSelectedFolderId] = useState<string | null>(null) // null | '__none__' | folder.id
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [sortMode, setSortMode] = useState<SortMode>('updated')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [selectedEntry, setSelectedEntry] = useState<VaultEntry | null>(null)

  // Popovers / dropdowns
  const [showViewMenu, setShowViewMenu] = useState(false)
  const [showProfileMenu, setShowProfileMenu] = useState(false)
  const [showNotificationPanel, setShowNotificationPanel] = useState(false)
  const [showHealthPanel, setShowHealthPanel] = useState(false)
  const [showGeneratorPanel, setShowGeneratorPanel] = useState(false)

  // Generator state
  const [genLength, setGenLength] = useState(18)
  const [genUppercase, setGenUppercase] = useState(true)
  const [genNumbers, setGenNumbers] = useState(true)
  const [genSymbols, setGenSymbols] = useState(true)
  const [generatedPass, setGeneratedPass] = useState('')
  const [copiedGen, setCopiedGen] = useState(false)

  const searchInputRef = useRef<HTMLInputElement>(null)

  const closeAllPopovers = () => {
    setShowViewMenu(false)
    setShowProfileMenu(false)
    setShowNotificationPanel(false)
    setShowHealthPanel(false)
    setShowGeneratorPanel(false)
  }

  useEffect(() => {
    void loadAccountsData()
    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs: any[]) => {
        const tab = tabs?.[0]
        if (tab?.id && tab?.url) {
          setActiveTabInfo({
            tabId: tab.id,
            url: tab.url,
            hostname: extractHostname(tab.url),
          })
        }
      })
    }
    if (typeof chrome !== 'undefined' && chrome.storage?.session) {
      chrome.storage.session.get(['pv_pending_save'], (res: any) => {
        if (res?.pv_pending_save?.password) {
          setPendingSave(res.pv_pending_save)
        }
      })
    }
  }, [])

  useEffect(() => {
    if (showGeneratorPanel) handleGenerate()
  }, [showGeneratorPanel, genLength, genUppercase, genNumbers, genSymbols])

  const loadAccountsData = async () => {
    try {
      const stored = await getAccounts()
      setAccounts(stored)
      const active = await getActiveAccount()
      setActiveAccount(active)

      if (active) {
        const recents = await getRecentEntryIds(active.accountId)
        setRecentEntryIds(recents)
        const key = await getVaultKey(active.accountId)
        if (key) {
          try {
            await syncVault(active, key)
            setLocalVaultKey(key)
            setViewState('unlocked')
          } catch (syncErr: any) {
            key.fill(0)
            setLocalVaultKey(null)
            setViewState('locked')
            toast.error(syncErr?.message || 'No se pudo sincronizar con el servidor')
          }
        } else {
          setViewState('locked')
        }
      } else {
        setViewState('login')
      }
    } catch (err: any) {
      toast.error(err.message || 'Error al iniciar extensión')
      setViewState('login')
    }
  }

  const syncVault = async (account: StoredAccount, keyBytes: Uint8Array) => {
    setSyncing(true)
    try {
      const aesKey = await importAesGcmKey(keyBytes)
      const nextEntries: VaultEntry[] = []
      const nextFolders: VaultFolder[] = []
      const nextMeta = new Map<string, { version: number; rawPayload: Record<string, unknown> }>()

      let cursor: string | undefined = undefined
      while (true) {
        const page = await v2Sync(account, cursor)
        for (const rec of page.records) {
          if (rec.deleted) continue
          try {
            const payload = await decryptRecordPayload<Record<string, unknown>>(
              aesKey,
              rec.id,
              rec.ciphertext_b64,
              rec.nonce_b64,
              rec.enc_v,
            )
            if (payload.t === 'folder') {
              nextFolders.push({
                id: rec.id,
                name: String(payload.name || 'Carpeta'),
                createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : rec.updated_at,
                updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : rec.updated_at,
              })
              continue
            }
            nextMeta.set(rec.id, { version: rec.version, rawPayload: payload })
            nextEntries.push({
              ...(payload as unknown as VaultEntry),
              id: rec.id,
              entryType: (payload.entryType as VaultEntry['entryType']) || 'login',
              title: String(payload.title || 'Sin título'),
              username: String(payload.username || ''),
              password: String(payload.password || ''),
              url: typeof payload.url === 'string' ? payload.url : '',
              urls: Array.isArray(payload.urls) ? (payload.urls as string[]) : undefined,
              notes: typeof payload.notes === 'string' ? payload.notes : '',
              category: typeof payload.category === 'string' ? payload.category : 'General',
              folderId: typeof payload.folderId === 'string' ? payload.folderId : null,
              createdAt: typeof payload.createdAt === 'string' ? payload.createdAt : rec.updated_at,
              updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : rec.updated_at,
            })
          } catch {
            /* skip unreadable */
          }
        }
        if (!page.has_more || !page.next_cursor) break
        cursor = page.next_cursor
      }

      nextFolders.sort((a, b) => a.name.localeCompare(b.name, 'es'))
      recordMetaRef.current = nextMeta
      setVaultEntries(nextEntries)
      setVaultFolders(nextFolders)
      try {
        chrome?.runtime?.sendMessage?.({ type: 'PV_UNLOCKED_SYNC' })
      } catch {
        /* ignore */
      }
    } catch (err: any) {
      if (err.message?.includes('Sesión expirada') || err.message?.includes('Not authenticated')) {
        await clearVaultKey(account.accountId)
        setLocalVaultKey((prev) => {
          prev?.fill(0)
          return null
        })
        setVaultEntries([])
        setVaultFolders([])
        recordMetaRef.current.clear()
        setViewState('locked')
      }
      throw err
    } finally {
      setSyncing(false)
    }
  }

  const handleOpenEntry = (entry: VaultEntry) => {
    setSelectedEntry(entry)
    closeAllPopovers()
    setSearchFocused(false)
    if (activeAccount) {
      void pushRecentEntryId(activeAccount.accountId, entry.id).then(setRecentEntryIds)
    }
  }

  const handleManualSync = async () => {
    if (!activeAccount || !vaultKey || syncing) return
    try {
      await syncVault(activeAccount, vaultKey)
      toast.success('Bóveda sincronizada')
    } catch (err: any) {
      toast.error(err?.message || 'Error al sincronizar')
    }
  }

  const handleSwitchAccount = async (account: StoredAccount) => {
    closeAllPopovers()
    setLoading(true)
    try {
      await setActiveAccountId(account.accountId)
      setActiveAccount(account)
      setSelectedEntry(null)
      setSelectedFolderId(null)
      setSearchQuery('')
      setRecentEntryIds(await getRecentEntryIds(account.accountId))

      const key = await getVaultKey(account.accountId)
      if (key) {
        await syncVault(account, key)
        setLocalVaultKey(key)
        setViewState('unlocked')
        toast.success(`Cambiado a ${account.username}`)
      } else {
        setLocalVaultKey((prev) => {
          prev?.fill(0)
          return null
        })
        setVaultEntries([])
        setVaultFolders([])
        setViewState('locked')
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!loginUsername || !loginPassword) {
      toast.error('Ingresa usuario y contraseña')
      return
    }
    setLoading(true)
    try {
      const cleanUrl = serverUrl.trim().replace(/\/+$/, '')
      if (!/^https?:\/\/.+/i.test(cleanUrl)) {
        throw new Error('Introduce una URL válida (https://tu-servidor.com)')
      }
      const granted = await ensureHostPermission(cleanUrl)
      if (!granted) {
        throw new Error('Permiso denegado para conectar con ese servidor.')
      }
      const authParams = await getAuthParams(cleanUrl, loginUsername.trim())
      const masterKey = await deriveMasterKeyBytes(
        loginPassword,
        authParams.auth_salt_b64,
        authParams.kdf_params,
      )
      const verifier = await authVerifierB64(masterKey)
      const res = await login(cleanUrl, loginUsername.trim(), verifier)

      if ('totp_required' in res && res.totp_required) {
        masterKey.fill(0)
        setTotpRequired(true)
        setPreAuthToken(res.pre_auth_token)
        return
      }

      if ('ok' in res && res.ok && res.session_id) {
        try {
          await completeLogin(cleanUrl, loginUsername.trim(), res.session_id, masterKey)
        } finally {
          masterKey.fill(0)
        }
      } else {
        masterKey.fill(0)
      }
    } catch (err: any) {
      toast.error(err.message || 'Error de conexión')
    } finally {
      setLoading(false)
    }
  }

  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!totpCode) return
    setLoading(true)
    try {
      const cleanUrl = serverUrl.trim().replace(/\/+$/, '')
      const res = await loginTotp(cleanUrl, preAuthToken, totpCode.trim())
      if (res.ok && res.session_id) {
        const authParams = await getAuthParams(cleanUrl, loginUsername.trim())
        const masterKey = await deriveMasterKeyBytes(
          loginPassword,
          authParams.auth_salt_b64,
          authParams.kdf_params,
        )
        try {
          await completeLogin(cleanUrl, loginUsername.trim(), res.session_id, masterKey)
        } finally {
          masterKey.fill(0)
        }
      }
    } catch (err: any) {
      toast.error(err.message || 'Código TOTP incorrecto')
    } finally {
      setLoading(false)
    }
  }

  const completeLogin = async (url: string, user: string, sid: string, masterKey: Uint8Array) => {
    const accountId = `${url}::${user}`
    const tempAccount: StoredAccount = {
      accountId,
      backendUrl: url,
      username: user,
      sessionId: sid,
      pinData: null,
      avatarInitial: user.slice(0, 2).toUpperCase(),
    }

    const keyInfo = await v2GetVaultKey(tempAccount)
    const vaultKeyBytes = await unwrapVaultKeyWithMasterKey(
      masterKey,
      keyInfo.wrapped_vault_key_b64,
      keyInfo.wrapped_vault_key_nonce_b64,
    )

    await setVaultKey(accountId, vaultKeyBytes)
    setLocalVaultKey(vaultKeyBytes)

    const updatedAccounts = accounts.filter((a) => a.accountId !== accountId)
    updatedAccounts.push(tempAccount)
    await saveAccounts(updatedAccounts)
    await setActiveAccountId(accountId)

    setAccounts(updatedAccounts)
    setActiveAccount(tempAccount)
    setRecentEntryIds(await getRecentEntryIds(accountId))
    setLoginPassword('')
    setLoginUsername('')
    setTotpRequired(false)
    setTotpCode('')
    setPreAuthToken('')

    await syncVault(tempAccount, vaultKeyBytes)
    setViewState('unlocked')
    toast.success('Sesión iniciada con éxito')
  }

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeAccount || !unlockPassword) return
    setLoading(true)
    let masterKey: Uint8Array | null = null
    try {
      const authParams = await getAuthParams(activeAccount.backendUrl, activeAccount.username)
      masterKey = await deriveMasterKeyBytes(
        unlockPassword,
        authParams.auth_salt_b64,
        authParams.kdf_params,
      )
      const keyInfo = await v2GetVaultKey(activeAccount)
      const vk = await unwrapVaultKeyWithMasterKey(
        masterKey,
        keyInfo.wrapped_vault_key_b64,
        keyInfo.wrapped_vault_key_nonce_b64,
      )
      await syncVault(activeAccount, vk)
      await setVaultKey(activeAccount.accountId, vk)
      setLocalVaultKey(vk)
      setUnlockPassword('')
      setViewState('unlocked')
      toast.success('Almacén desbloqueado')
    } catch (err: any) {
      toast.error(
        err?.message && !String(err.message).includes('OperationError')
          ? err.message
          : 'Contraseña incorrecta o error de red.',
      )
    } finally {
      masterKey?.fill(0)
      setLoading(false)
    }
  }

  const handleLockAccount = async () => {
    if (!activeAccount) return
    await clearVaultKey(activeAccount.accountId)
    try {
      chrome?.runtime?.sendMessage?.({ type: 'PV_LOCK_NOW' })
    } catch {
      /* ignore */
    }
    setLocalVaultKey((prev) => {
      prev?.fill(0)
      return null
    })
    setVaultEntries([])
    setVaultFolders([])
    setPendingSave(null)
    recordMetaRef.current.clear()
    closeAllPopovers()
    setSelectedEntry(null)
    setSelectedFolderId(null)
    setViewState('locked')
    toast.success('Almacén bloqueado')
  }

  const handleLogout = async () => {
    if (!activeAccount) return
    setLoading(true)
    try {
      try {
        await logout(activeAccount)
      } catch {
        /* ignore */
      }
      await clearVaultKey(activeAccount.accountId)
      await clearRecentEntryIds(activeAccount.accountId)
      try {
        chrome?.runtime?.sendMessage?.({ type: 'PV_LOCK_NOW' })
      } catch {
        /* ignore */
      }
      const updatedAccounts = accounts.filter((a) => a.accountId !== activeAccount.accountId)
      await saveAccounts(updatedAccounts)

      setAccounts(updatedAccounts)
      setLocalVaultKey((prev) => {
        prev?.fill(0)
        return null
      })
      setVaultEntries([])
      setVaultFolders([])
      setRecentEntryIds([])
      setPendingSave(null)
      recordMetaRef.current.clear()
      closeAllPopovers()
      setSelectedEntry(null)
      setSelectedFolderId(null)

      if (updatedAccounts.length > 0) {
        setActiveAccount(updatedAccounts[0])
        await setActiveAccountId(updatedAccounts[0].accountId)
        setViewState('locked')
      } else {
        setActiveAccount(null)
        await setActiveAccountId(null)
        setViewState('login')
      }
      toast.success('Sesión cerrada')
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }

  const handleDeleteEntry = async (entryId: string) => {
    if (!activeAccount || !vaultKey) return
    try {
      const target = vaultEntries.find((e) => e.id === entryId)
      const meta = recordMetaRef.current.get(entryId)
      if (!target || !meta) throw new Error('Registro no sincronizado')

      const now = new Date().toISOString()
      const updatedPayload = { ...meta.rawPayload, deletedAt: now, updatedAt: now }
      const aesKey = await importAesGcmKey(vaultKey)
      const enc = await encryptRecordPayload(aesKey, entryId, updatedPayload)
      const res = await v2PutRecord(activeAccount, entryId, {
        ...enc,
        base_version: meta.version,
      })

      recordMetaRef.current.set(entryId, { version: res.version, rawPayload: updatedPayload })
      setVaultEntries((prev) =>
        prev.map((e) => (e.id === entryId ? { ...e, deletedAt: now, updatedAt: now } : e)),
      )
      setSelectedEntry(null)
      toast.success('Movido a la papelera')
    } catch {
      toast.error('Error al eliminar credencial')
    }
  }

  const handleRestoreEntry = async (entryId: string) => {
    if (!activeAccount || !vaultKey) return
    try {
      const meta = recordMetaRef.current.get(entryId)
      if (!meta) throw new Error('Registro no sincronizado')

      const now = new Date().toISOString()
      const { deletedAt: _drop, ...cleanPayload } = meta.rawPayload
      const updatedPayload = { ...cleanPayload, updatedAt: now }
      const aesKey = await importAesGcmKey(vaultKey)
      const enc = await encryptRecordPayload(aesKey, entryId, updatedPayload)
      const res = await v2PutRecord(activeAccount, entryId, {
        ...enc,
        base_version: meta.version,
      })

      recordMetaRef.current.set(entryId, { version: res.version, rawPayload: updatedPayload })
      setVaultEntries((prev) => {
        const next = prev.map((e) => {
          if (e.id !== entryId) return e
          const { deletedAt, ...rest } = e
          return { ...rest, updatedAt: now } as VaultEntry
        })
        const restored = next.find((e) => e.id === entryId)
        if (restored) setSelectedEntry(restored)
        return next
      })
      toast.success('Entrada restaurada')
    } catch {
      toast.error('Error al restaurar credencial')
    }
  }

  const handleFillActiveTab = async (entry: VaultEntry) => {
    if (!activeTabInfo?.tabId) {
      toast.error('Abre una pestaña web para autocompletar')
      return
    }
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'PV_FILL_TAB',
        tabId: activeTabInfo.tabId,
        username: entry.username,
        password: entry.password,
      })
      if (res?.ok && res?.filled) {
        toast.success(`Rellenado "${entry.title}"`)
      } else {
        toast.error(res?.error || 'No se detectó un formulario visible en esta pestaña')
      }
    } catch {
      toast.error('No se pudo conectar con la pestaña activa')
    }
  }

  const handleSaveCapturedCredential = async () => {
    if (!pendingSave || !activeAccount || !vaultKey) return
    try {
      const now = new Date().toISOString()
      const id = crypto.randomUUID()
      const host = extractHostname(pendingSave.url) || 'Sitio web'
      const payload: Record<string, unknown> = {
        t: 'entry',
        id,
        entryType: 'login',
        title: host,
        username: pendingSave.username,
        password: pendingSave.password,
        url: pendingSave.url,
        urls: pendingSave.url ? [pendingSave.url] : [],
        createdAt: now,
        updatedAt: now,
      }
      const aesKey = await importAesGcmKey(vaultKey)
      const enc = await encryptRecordPayload(aesKey, id, payload)
      const res = await v2PutRecord(activeAccount, id, { ...enc, base_version: 0 })

      recordMetaRef.current.set(id, { version: res.version, rawPayload: payload })
      setVaultEntries((prev) => [
        {
          id,
          entryType: 'login',
          title: host,
          username: pendingSave.username,
          password: pendingSave.password,
          url: pendingSave.url,
          createdAt: now,
          updatedAt: now,
        },
        ...prev,
      ])
      setPendingSave(null)
      await chrome?.storage?.session?.remove?.(['pv_pending_save'])
      await chrome?.action?.setBadgeText?.({ text: '' })
      toast.success(`Credencial guardada para ${host}`)
    } catch {
      toast.error('No se pudo guardar la credencial')
    }
  }

  const handleDismissCaptured = async () => {
    setPendingSave(null)
    await chrome?.storage?.session?.remove?.(['pv_pending_save'])
    await chrome?.action?.setBadgeText?.({ text: '' })
  }

  const handleGenerate = () => {
    const pw = generatePassword({
      length: genLength,
      uppercase: genUppercase,
      lowercase: true,
      numbers: genNumbers,
      symbols: genSymbols,
    })
    setGeneratedPass(pw)
    setCopiedGen(false)
  }

  const handleCopyGenerated = () => {
    void copySecretWithClear(generatedPass)
    setCopiedGen(true)
    toast.success('Contraseña copiada (auto-borrado en 30s)')
    setTimeout(() => setCopiedGen(false), 1800)
  }

  const folderNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const f of vaultFolders) map.set(f.id, f.name)
    return map
  }, [vaultFolders])

  const counts = useMemo(() => {
    let active = 0
    let trash = 0
    let unassigned = 0
    const byFolder = new Map<string, number>()
    for (const e of vaultEntries) {
      if (e.deletedAt) {
        trash++
      } else {
        active++
        if (e.folderId && folderNameById.has(e.folderId)) {
          byFolder.set(e.folderId, (byFolder.get(e.folderId) || 0) + 1)
        } else {
          unassigned++
        }
      }
    }
    return { active, trash, unassigned, byFolder }
  }, [vaultEntries, folderNameById])

  const matchingSiteEntries = useMemo(() => {
    if (!activeTabInfo?.hostname) return []
    const host = activeTabInfo.hostname
    return vaultEntries.filter((e) => {
      if (e.deletedAt || (e.entryType && e.entryType !== 'login')) return false
      const hosts = [e.url, ...(e.urls || [])].filter(Boolean).map((u) => extractHostname(u!))
      return hosts.some((h) => h === host || h.endsWith(`.${host}`) || host.endsWith(`.${h}`))
    })
  }, [vaultEntries, activeTabInfo?.hostname])

  const recentEntries = useMemo(() => {
    if (recentEntryIds.length === 0) return []
    const byId = new Map<string, VaultEntry>()
    for (const e of vaultEntries) {
      if (!e.deletedAt) byId.set(e.id, e)
    }
    return recentEntryIds.map((id) => byId.get(id)).filter((e): e is VaultEntry => Boolean(e))
  }, [recentEntryIds, vaultEntries])

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const list = vaultEntries.filter((entry) => {
      const isDeleted = Boolean(entry.deletedAt)
      if (viewMode === 'trash') {
        if (!isDeleted) return false
      } else {
        if (isDeleted) return false
      }

      if (viewMode === 'folders' && selectedFolderId && !q) {
        if (selectedFolderId === '__none__') {
          if (entry.folderId && folderNameById.has(entry.folderId)) return false
        } else if (entry.folderId !== selectedFolderId) {
          return false
        }
      }

      const entryType = entry.entryType || 'login'
      if (selectedCategory !== 'all' && entryType !== selectedCategory) return false

      if (q) {
        return (
          entry.title.toLowerCase().includes(q) ||
          entry.username.toLowerCase().includes(q) ||
          (entry.url?.toLowerCase().includes(q) || false) ||
          (entry.notes?.toLowerCase().includes(q) || false)
        )
      }
      return true
    })

    list.sort((a, b) => {
      if (sortMode === 'title_asc') return a.title.localeCompare(b.title, 'es')
      if (sortMode === 'title_desc') return b.title.localeCompare(a.title, 'es')
      return (b.updatedAt || '').localeCompare(a.updatedAt || '')
    })
    return list
  }, [vaultEntries, viewMode, selectedFolderId, selectedCategory, searchQuery, sortMode, folderNameById])

  const activeActivities = useMemo(() => getRecentActivity(vaultEntries), [vaultEntries])

  const healthSummary = useMemo(
    () =>
      evaluateVaultHealth(vaultEntries, (pw) => evaluateMasterPassword(pw).score),
    [vaultEntries],
  )

  const cycleSortMode = () => {
    setSortMode((prev) =>
      prev === 'updated' ? 'title_asc' : prev === 'title_asc' ? 'title_desc' : 'updated',
    )
  }

  const sortLabel =
    sortMode === 'updated'
      ? 'Ordenar por Última actualización'
      : sortMode === 'title_asc'
      ? 'Ordenar por Título (A–Z)'
      : 'Ordenar por Título (Z–A)'

  const currentViewLabel =
    viewMode === 'trash' ? 'Papelera' : viewMode === 'folders' ? 'Carpetas' : 'Almacén'

  const showRecentSearchView =
    viewState === 'unlocked' && !selectedEntry && searchFocused && !searchQuery.trim()

  const entrySubtitle = (entry: VaultEntry) => {
    const type = entry.entryType || 'login'
    if (type === 'note') return entry.notes ? entry.notes.slice(0, 40) : 'Nota segura'
    if (type === 'card') {
      const last4 = (entry.cardNumber || '').replace(/\D/g, '').slice(-4)
      return last4 ? `•••• ${last4}` : entry.cardholderName || 'Tarjeta'
    }
    if (type === 'wifi') return 'Red Wi-Fi'
    if (type === 'identity') return entry.fullName || entry.idDocumentNumber || 'Identidad'
    if (type === 'contact') return entry.phone || entry.username || 'Contacto'
    return entry.username || extractHostname(entry.url || '') || 'Sin usuario'
  }

  return (
    <div className="w-full h-full flex flex-col bg-[#0e0e0e] text-[#f5f5f5] overflow-hidden relative select-none">
      <Toaster
        position="top-center"
        toastOptions={{
          style: {
            background: '#1c1c1c',
            border: '1px solid #303030',
            color: '#f5f5f5',
            fontSize: '11px',
          },
        }}
      />

      {/* 1. LOGIN */}
      {viewState === 'login' && (
        <div className="flex-1 flex flex-col justify-center px-6 py-5 space-y-5">
          <div className="text-center space-y-1.5">
            <div className="inline-flex p-3 bg-[#da5893]/15 border border-[#da5893]/30 rounded-2xl mb-1 text-[#da5893]">
              <ShieldCheck className="w-7 h-7" />
            </div>
            <h2 className="text-base font-bold text-white tracking-tight">Private Vault</h2>
            <p className="text-xs text-[#a1a1aa]">
              Conéctate a tu servidor propio con cifrado E2EE.
            </p>
          </div>

          {!totpRequired ? (
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#a1a1aa]">Servidor</label>
                <input
                  type="url"
                  value={serverUrl}
                  onChange={(e) => setServerUrl(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2c2c2c] focus:border-[#da5893] rounded-xl px-3 py-2 text-xs text-white outline-none transition-colors"
                  placeholder="https://vault.tu-dominio.com"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#a1a1aa]">Usuario</label>
                <input
                  type="text"
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2c2c2c] focus:border-[#da5893] rounded-xl px-3 py-2 text-xs text-white outline-none transition-colors"
                  placeholder="tu_usuario"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[#a1a1aa]">Contraseña maestra</label>
                <input
                  type="password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2c2c2c] focus:border-[#da5893] rounded-xl px-3 py-2 text-xs text-white outline-none transition-colors"
                  placeholder="••••••••••••"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full bg-white hover:bg-[#e5e5e5] text-[#0e0e0e] rounded-xl text-xs font-bold py-2.5 transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 mt-2"
              >
                {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : 'Iniciar sesión'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleTotpSubmit} className="space-y-4">
              <div className="bg-[#161616] border border-[#2a2a2a] rounded-xl p-3.5 text-center space-y-1">
                <ShieldAlert className="w-5 h-5 text-[#da5893] mx-auto" />
                <h4 className="text-xs font-bold">Doble factor requerido</h4>
                <p className="text-[11px] text-[#a1a1aa]">
                  Introduce tu código TOTP de 6 dígitos o código de respaldo.
                </p>
              </div>
              <input
                type="text"
                maxLength={12}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="w-48 bg-[#1a1a1a] border border-[#2c2c2c] focus:border-[#da5893] rounded-xl px-3 py-2.5 text-sm text-center tracking-[0.2em] font-mono text-white outline-none mx-auto block"
                placeholder="000000"
                required
                autoFocus
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setTotpRequired(false)}
                  className="w-1/2 bg-[#1a1a1a] hover:bg-[#252525] border border-[#2c2c2c] text-[#f5f5f5] text-xs font-medium py-2.5 rounded-xl cursor-pointer"
                >
                  Atrás
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-1/2 bg-white hover:bg-[#e5e5e5] text-[#0e0e0e] text-xs font-bold py-2.5 rounded-xl flex items-center justify-center cursor-pointer"
                >
                  {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : 'Verificar'}
                </button>
              </div>
            </form>
          )}

          {accounts.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setViewState('locked')
                setTotpRequired(false)
              }}
              className="text-xs text-[#a1a1aa] hover:text-white underline mx-auto cursor-pointer"
            >
              Volver a mis cuentas
            </button>
          )}
        </div>
      )}

      {/* 2. LOCKED */}
      {viewState === 'locked' && activeAccount && (
        <div className="flex-1 flex flex-col justify-between px-6 py-6">
          <div className="flex justify-between items-center">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-amber-600 flex items-center justify-center font-bold text-xs text-white shrink-0">
                {activeAccount.avatarInitial}
              </div>
              <div className="min-w-0">
                <h4 className="text-xs font-bold text-white truncate">{activeAccount.username}</h4>
                <p className="text-[10px] text-[#71717a] font-mono truncate">
                  {activeAccount.backendUrl.replace(/^https?:\/\//i, '')}
                </p>
              </div>
            </div>
            {accounts.length > 1 && (
              <select
                value={activeAccount.accountId}
                onChange={(e) => {
                  const target = accounts.find((a) => a.accountId === e.target.value)
                  if (target) void handleSwitchAccount(target)
                }}
                className="bg-[#1a1a1a] border border-[#2c2c2c] rounded-lg px-2 py-1 text-[10px] text-[#d4d4d8] outline-none max-w-[110px]"
              >
                {accounts.map((acc) => (
                  <option key={acc.accountId} value={acc.accountId}>
                    {acc.username}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="space-y-4 text-center my-auto">
            <div className="inline-flex p-3.5 bg-[#161616] border border-[#262626] rounded-full text-[#d4d4d8]">
              <Lock className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-white">Bóveda bloqueada</h3>
              <p className="text-xs text-[#a1a1aa]">
                Introduce tu contraseña maestra para desbloquear.
              </p>
            </div>
            <form onSubmit={handleUnlockSubmit} className="space-y-3 max-w-[260px] mx-auto">
              <div className="relative">
                <input
                  type={showUnlockPassword ? 'text' : 'password'}
                  value={unlockPassword}
                  onChange={(e) => setUnlockPassword(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2c2c2c] focus:border-[#da5893] rounded-xl px-3.5 py-2.5 pr-9 text-xs text-white text-center outline-none font-mono"
                  placeholder="Contraseña maestra"
                  required
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowUnlockPassword((s) => !s)}
                  className="absolute right-2.5 top-2.5 text-[#71717a] hover:text-white cursor-pointer"
                >
                  {showUnlockPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full bg-white hover:bg-[#e5e5e5] text-[#0e0e0e] rounded-xl text-xs font-bold py-2.5 transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : 'Desbloquear'}
              </button>
            </form>
          </div>

          <div className="flex justify-between items-center text-[11px] text-[#a1a1aa] border-t border-[#222222] pt-3">
            <button
              type="button"
              onClick={() => setViewState('login')}
              className="hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Añadir cuenta</span>
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="hover:text-rose-400 flex items-center gap-1 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Cerrar sesión</span>
            </button>
          </div>
        </div>
      )}

      {/* 3. UNLOCKED (ESTILO NORDPASS) */}
      {viewState === 'unlocked' && activeAccount && (
        <div className="flex-1 flex flex-col h-full overflow-hidden">
          {selectedEntry ? (
            <div className="flex-1 min-h-0 overflow-hidden">
              <EntryDetailView
                entry={selectedEntry}
                folderName={selectedEntry.folderId ? folderNameById.get(selectedEntry.folderId) : null}
                backendUrl={activeAccount.backendUrl}
                onBack={() => setSelectedEntry(null)}
                onDelete={handleDeleteEntry}
                onRestore={handleRestoreEntry}
                onFillPage={(entry) => void handleFillActiveTab(entry)}
              />
            </div>
          ) : (
            <>
              {/* Cabecera ocultada si estamos en búsqueda focalizada (fiel a Captura 4) */}
              {!showRecentSearchView && (
                <div className="flex items-center justify-between px-3.5 pt-3 pb-2 relative shrink-0">
                  {/* Selector Almacén / Carpetas / Papelera */}
                  <button
                    type="button"
                    onClick={() => {
                      const next = !showViewMenu
                      closeAllPopovers()
                      setShowViewMenu(next)
                    }}
                    className={`flex items-center gap-1.5 px-2 py-1 -ml-2 rounded-lg text-[17px] font-bold tracking-tight transition-colors cursor-pointer ${
                      showViewMenu ? 'bg-[#1f1f1f] text-white' : 'text-white hover:bg-[#1a1a1a]'
                    }`}
                  >
                    <span>{currentViewLabel}</span>
                    <ChevronsUpDown className="w-4 h-4 text-[#a1a1aa]" />
                  </button>

                  {/* Iconos derecha: Campana, Salud, Avatar */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const next = !showNotificationPanel
                        closeAllPopovers()
                        setShowNotificationPanel(next)
                      }}
                      className={`p-2 rounded-full transition-colors relative cursor-pointer ${
                        showNotificationPanel ? 'bg-[#262626] text-white' : 'text-[#d4d4d8] hover:bg-[#1f1f1f]'
                      }`}
                      title="Actividad reciente (24h)"
                    >
                      <Bell className="w-[18px] h-[18px]" />
                      {activeActivities.length > 0 && (
                        <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 bg-[#da5893] rounded-full" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const next = !showHealthPanel
                        closeAllPopovers()
                        setShowHealthPanel(next)
                      }}
                      className={`p-2 rounded-full transition-colors cursor-pointer ${
                        showHealthPanel ? 'bg-[#262626] text-white' : 'text-[#d4d4d8] hover:bg-[#1f1f1f]'
                      }`}
                      title="Salud de contraseñas"
                    >
                      <Activity className="w-[18px] h-[18px]" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const next = !showProfileMenu
                        closeAllPopovers()
                        setShowProfileMenu(next)
                      }}
                      className={`w-7 h-7 ml-1 rounded-full bg-amber-600 text-white text-[11px] font-bold flex items-center justify-center transition-all cursor-pointer ${
                        showProfileMenu ? 'ring-2 ring-white/70' : 'hover:opacity-90'
                      }`}
                      title={activeAccount.username}
                    >
                      {activeAccount.avatarInitial}
                    </button>
                  </div>

                  {/* Menú desplegable de vistas (Captura 2) */}
                  {showViewMenu && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setShowViewMenu(false)} />
                      <div className="absolute left-3.5 top-12 z-40 w-60 rounded-2xl bg-[#1c1c1c] border border-[#2f2f2f] shadow-2xl p-1.5 space-y-0.5">
                        {(
                          [
                            { id: 'vault', label: 'Almacén', icon: Archive, count: counts.active },
                            { id: 'folders', label: 'Carpetas', icon: Folder, count: vaultFolders.length },
                            { id: 'trash', label: 'Papelera', icon: Trash2, count: counts.trash },
                          ] as const
                        ).map((item) => {
                          const Icon = item.icon
                          const active = viewMode === item.id
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                setViewMode(item.id)
                                setSelectedFolderId(null)
                                setSelectedCategory('all')
                                setShowViewMenu(false)
                              }}
                              className={`flex w-full items-center justify-between px-3 py-2.5 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                                active ? 'bg-[#2a2a2a] text-white' : 'text-[#d4d4d8] hover:bg-[#242424]'
                              }`}
                            >
                              <span className="flex items-center gap-2.5">
                                <Icon className="w-4 h-4 text-[#d4d4d8]" />
                                {item.label}
                              </span>
                              <span className="flex items-center gap-2">
                                <span className="text-[11px] font-mono text-[#71717a]">{item.count}</span>
                                {active && <Check className="w-4 h-4 text-white" />}
                              </span>
                            </button>
                          )
                        })}

                        <div className="h-px bg-[#2c2c2c] my-1.5 mx-2" />
                        <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#71717a]">
                          Filtrar por tipo
                        </div>
                        <div className="grid grid-cols-2 gap-1 px-1.5 pb-1">
                          {[
                            { id: 'all', label: 'Todo' },
                            { id: 'login', label: 'Claves' },
                            { id: 'note', label: 'Notas' },
                            { id: 'card', label: 'Tarjetas' },
                            { id: 'identity', label: 'Identidad' },
                            { id: 'contact', label: 'Contactos' },
                            { id: 'wifi', label: 'Wi-Fi' },
                          ].map((cat) => (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => {
                                setSelectedCategory(cat.id)
                                if (viewMode === 'folders' && !selectedFolderId) {
                                  setViewMode('vault')
                                }
                                setShowViewMenu(false)
                              }}
                              className={`px-2 py-1.5 rounded-lg text-[11px] font-medium text-left transition-colors cursor-pointer ${
                                selectedCategory === cat.id
                                  ? 'bg-[#da5893]/20 text-[#f9a8d4] border border-[#da5893]/40'
                                  : 'text-[#a1a1aa] hover:bg-[#262626] hover:text-white'
                              }`}
                            >
                              {cat.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  {/* Panel de Actividad Reciente */}
                  {showNotificationPanel && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setShowNotificationPanel(false)} />
                      <div className="absolute right-3.5 top-12 z-40 w-64 max-h-80 rounded-2xl bg-[#1c1c1c] border border-[#2f2f2f] shadow-2xl p-3 flex flex-col">
                        <div className="flex items-center justify-between pb-2 mb-2 border-b border-[#2a2a2a]">
                          <span className="text-xs font-bold text-white flex items-center gap-1.5">
                            <Bell className="w-3.5 h-3.5 text-[#da5893]" />
                            Actividad reciente (24h)
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowNotificationPanel(false)}
                            className="text-[#71717a] hover:text-white cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="overflow-y-auto space-y-1.5">
                          {activeActivities.length === 0 ? (
                            <p className="text-[11px] text-[#71717a] text-center py-6">
                              Sin cambios en las últimas 24 horas.
                            </p>
                          ) : (
                            activeActivities.map((item) => (
                              <button
                                key={item.id + item.type}
                                type="button"
                                onClick={() => {
                                  const found = vaultEntries.find((e) => e.id === item.id)
                                  if (found) handleOpenEntry(found)
                                }}
                                className="w-full text-left p-2 rounded-xl hover:bg-[#262626] transition-colors cursor-pointer"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-medium text-white truncate">
                                    {item.entryTitle}
                                  </span>
                                  <span className="text-[9px] font-semibold uppercase px-1.5 py-0.5 rounded bg-[#2a2a2a] text-[#d4d4d8]">
                                    {item.type === 'created'
                                      ? 'Creado'
                                      : item.type === 'updated'
                                      ? 'Editado'
                                      : 'Borrado'}
                                  </span>
                                </div>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    </>
                  )}

                  {/* Panel de Salud de Contraseñas */}
                  {showHealthPanel && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setShowHealthPanel(false)} />
                      <div className="absolute right-3.5 top-12 z-40 w-72 max-h-96 rounded-2xl bg-[#1c1c1c] border border-[#2f2f2f] shadow-2xl p-3.5 flex flex-col space-y-2.5">
                        <div className="flex items-center justify-between border-b border-[#2a2a2a] pb-2">
                          <span className="text-xs font-bold text-white flex items-center gap-1.5">
                            <Activity className="w-3.5 h-3.5 text-emerald-400" />
                            Salud de contraseñas
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowHealthPanel(false)}
                            className="text-[#71717a] hover:text-white cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="flex items-center justify-between bg-[#141414] rounded-xl p-3 border border-[#262626]">
                          <div>
                            <div className="text-[11px] text-[#a1a1aa]">Puntuación global</div>
                            <div className="text-xl font-bold text-white">{healthSummary.score}%</div>
                          </div>
                          <div className="text-right text-[11px] space-y-0.5">
                            <div className="text-rose-400">
                              {healthSummary.weakEntryIds.length} débiles
                            </div>
                            <div className="text-amber-400">
                              {healthSummary.duplicateGroups.length} reutilizadas
                            </div>
                          </div>
                        </div>
                        <div className="overflow-y-auto space-y-1 max-h-48">
                          {healthSummary.weakEntryIds.length === 0 &&
                          healthSummary.duplicateGroups.length === 0 ? (
                            <div className="flex items-center justify-center gap-1.5 py-4 text-xs text-emerald-400">
                              <ShieldCheck className="w-4 h-4" />
                              <span>Tus contraseñas se ven fuertes</span>
                            </div>
                          ) : (
                            Array.from(
                              new Set([
                                ...healthSummary.weakEntryIds,
                                ...healthSummary.duplicateGroups.flat(),
                              ]),
                            )
                              .slice(0, 8)
                              .map((id) => {
                                const entry = vaultEntries.find((e) => e.id === id)
                                if (!entry) return null
                                const isWeak = healthSummary.weakEntryIds.includes(id)
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    onClick={() => handleOpenEntry(entry)}
                                    className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-[#262626] text-left cursor-pointer"
                                  >
                                    <span className="text-xs text-white truncate max-w-[160px]">
                                      {entry.title}
                                    </span>
                                    <span
                                      className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                        isWeak
                                          ? 'bg-rose-500/15 text-rose-400'
                                          : 'bg-amber-500/15 text-amber-400'
                                      }`}
                                    >
                                      {isWeak ? 'Débil' : 'Repetida'}
                                    </span>
                                  </button>
                                )
                              })
                          )}
                        </div>
                      </div>
                    </>
                  )}

                  {/* Menú de Perfil / Multi-cuenta */}
                  {showProfileMenu && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setShowProfileMenu(false)} />
                      <div className="absolute right-3.5 top-12 z-40 w-60 rounded-2xl bg-[#1c1c1c] border border-[#2f2f2f] shadow-2xl p-3 space-y-2.5">
                        <div className="flex items-center gap-2.5 pb-2.5 border-b border-[#2a2a2a]">
                          <div className="w-8 h-8 rounded-full bg-amber-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                            {activeAccount.avatarInitial}
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white truncate">
                              {activeAccount.username}
                            </div>
                            <div className="text-[10px] text-[#71717a] font-mono truncate">
                              {activeAccount.backendUrl.replace(/^https?:\/\//i, '')}
                            </div>
                          </div>
                        </div>

                        {accounts.length > 1 && (
                          <div className="space-y-1 max-h-24 overflow-y-auto">
                            {accounts
                              .filter((a) => a.accountId !== activeAccount.accountId)
                              .map((acc) => (
                                <button
                                  key={acc.accountId}
                                  type="button"
                                  onClick={() => void handleSwitchAccount(acc)}
                                  className="w-full flex items-center gap-2 p-1.5 rounded-lg hover:bg-[#262626] text-left cursor-pointer"
                                >
                                  <div className="w-5 h-5 rounded-full bg-[#333] text-[9px] font-bold flex items-center justify-center">
                                    {acc.avatarInitial}
                                  </div>
                                  <span className="text-xs text-[#e4e4e7] truncate">{acc.username}</span>
                                </button>
                              ))}
                          </div>
                        )}

                        <div className="space-y-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              closeAllPopovers()
                              setViewState('login')
                            }}
                            className="w-full flex items-center gap-2 px-2 py-2 rounded-xl hover:bg-[#262626] text-xs text-[#e4e4e7] cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#da5893]" />
                            <span>Conectar otra cuenta</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleLockAccount()}
                            className="w-full flex items-center gap-2 px-2 py-2 rounded-xl hover:bg-[#262626] text-xs text-[#e4e4e7] cursor-pointer"
                          >
                            <Lock className="w-3.5 h-3.5 text-amber-400" />
                            <span>Bloquear bóveda</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleLogout()}
                            className="w-full flex items-center gap-2 px-2 py-2 rounded-xl hover:bg-rose-500/10 text-xs text-rose-400 cursor-pointer"
                          >
                            <LogOut className="w-3.5 h-3.5" />
                            <span>Cerrar sesión</span>
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Barra de búsqueda estilo NordPass (Captura 4) */}
              <div className={`px-3.5 pb-2.5 flex items-center gap-2.5 shrink-0 ${showRecentSearchView ? 'pt-3' : ''}`}>
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#8e8e93] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onFocus={() => setSearchFocused(true)}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar todos los elementos"
                    className={`w-full bg-[#1a1a1a] rounded-xl pl-9 pr-8 py-2 text-[13px] text-white placeholder-[#8e8e93] outline-none border transition-colors ${
                      searchFocused ? 'border-white/70' : 'border-[#262626]'
                    }`}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8e8e93] hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {(searchFocused || searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('')
                      setSearchFocused(false)
                      searchInputRef.current?.blur()
                    }}
                    className="text-xs font-semibold text-white hover:text-[#d4d4d8] shrink-0 cursor-pointer"
                  >
                    Cancelar
                  </button>
                )}
              </div>

              {/* Contenido principal scrollable */}
              <div className="flex-1 overflow-y-auto px-3.5 pb-3 space-y-2">
                {/* Búsquedas recientes (Captura 4) */}
                {showRecentSearchView ? (
                  <div className="rounded-2xl bg-[#141414] border border-[#222222] p-3 space-y-1.5">
                    <h3 className="text-sm font-bold text-white px-1 pb-1">
                      Búsquedas recientes
                    </h3>
                    {recentEntries.length === 0 ? (
                      <p className="text-xs text-[#71717a] px-1 py-4 text-center">
                        Tus elementos abiertos recientemente aparecerán aquí.
                      </p>
                    ) : (
                      recentEntries.map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => handleOpenEntry(entry)}
                          className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-[#222222] transition-colors text-left cursor-pointer"
                        >
                          {renderEntryTile(entry, 'sm')}
                          <div className="min-w-0 flex-1">
                            <div className="text-[13px] font-semibold text-white truncate">
                              {entry.title}
                            </div>
                            <div className="text-[11px] text-[#8e8e93] truncate">
                              {entrySubtitle(entry)}
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                ) : viewMode === 'folders' && !selectedFolderId && !searchQuery.trim() ? (
                  /* Vista de Carpetas estilo NordPass (Captura 3) */
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={cycleSortMode}
                      className="flex items-center gap-1 px-1 pb-1 text-xs font-medium text-[#a1a1aa] hover:text-white cursor-pointer"
                    >
                      <span>{sortLabel}</span>
                      <ChevronsUpDown className="w-3.5 h-3.5" />
                    </button>

                    {vaultFolders.length === 0 && counts.unassigned === 0 ? (
                      <div className="text-center py-10 text-xs text-[#71717a]">
                        No tienes carpetas creadas aún.
                      </div>
                    ) : (
                      <>
                        {vaultFolders.map((folder) => {
                          const count = counts.byFolder.get(folder.id) || 0
                          return (
                            <button
                              key={folder.id}
                              type="button"
                              onClick={() => setSelectedFolderId(folder.id)}
                              className="group w-full flex items-center justify-between px-3 py-2.5 rounded-2xl hover:bg-[#1a1a1a] border border-transparent hover:border-[#2a2a2a] transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <Folder className="w-7 h-7 text-[#38bdf8] fill-[#38bdf8]/80 shrink-0" />
                                <div className="text-left min-w-0">
                                  <div className="text-[14px] font-semibold text-white truncate">
                                    {folder.name}
                                  </div>
                                  <div className="text-[11px] text-[#71717a]">
                                    {count} {count === 1 ? 'elemento' : 'elementos'}
                                  </div>
                                </div>
                              </div>
                              <div className="w-7 h-7 rounded-lg bg-[#262626] opacity-0 group-hover:opacity-100 flex items-center justify-center text-[#d4d4d8] transition-opacity">
                                <MoreHorizontal className="w-4 h-4" />
                              </div>
                            </button>
                          )
                        })}

                        {counts.unassigned > 0 && (
                          <button
                            type="button"
                            onClick={() => setSelectedFolderId('__none__')}
                            className="w-full flex items-center justify-between px-3 py-2.5 rounded-2xl hover:bg-[#1a1a1a] border border-transparent hover:border-[#2a2a2a] transition-colors cursor-pointer"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-7 h-7 rounded-lg bg-[#262626] flex items-center justify-center shrink-0">
                                <FolderMinus className="w-4 h-4 text-[#a1a1aa]" />
                              </div>
                              <div className="text-left min-w-0">
                                <div className="text-[14px] font-semibold text-[#d4d4d8] truncate">
                                  Sin carpeta
                                </div>
                                <div className="text-[11px] text-[#71717a]">
                                  {counts.unassigned}{' '}
                                  {counts.unassigned === 1 ? 'elemento' : 'elementos'}
                                </div>
                              </div>
                            </div>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  /* Lista de elementos (Almacén, interior de carpeta, Papelera o Búsqueda) */
                  <>
                    {/* Cabecera de carpeta abierta */}
                    {viewMode === 'folders' && selectedFolderId && !searchQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => setSelectedFolderId(null)}
                        className="flex items-center gap-1.5 text-xs font-semibold text-[#d4d4d8] hover:text-white px-1 pb-1 cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                        <span>
                          {selectedFolderId === '__none__'
                            ? 'Sin carpeta'
                            : folderNameById.get(selectedFolderId) || 'Carpeta'}
                        </span>
                      </button>
                    )}

                    {/* Banner de credencial recién capturada */}
                    {viewMode === 'vault' && pendingSave && !searchQuery && (
                      <div className="rounded-2xl border border-[#da5893]/40 bg-[#da5893]/10 p-3 space-y-2">
                        <div className="text-xs font-semibold text-[#f9a8d4]">
                          ¿Guardar credencial de {extractHostname(pendingSave.url) || 'esta web'}?
                        </div>
                        <div className="text-[11px] font-mono text-[#d4d4d8] truncate">
                          {pendingSave.username || '(sin usuario)'}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleSaveCapturedCredential()}
                            className="px-3 py-1.5 rounded-lg bg-[#da5893] hover:bg-[#c2417b] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Guardar en bóveda
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDismissCaptured()}
                            className="px-2.5 py-1.5 rounded-lg text-[#a1a1aa] hover:text-white text-[11px] cursor-pointer"
                          >
                            Descartar
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Autocompletar para la pestaña activa */}
                    {viewMode === 'vault' && matchingSiteEntries.length > 0 && !searchQuery && (
                      <div className="rounded-2xl bg-[#161616] border border-[#2a2a2a] p-2.5 space-y-2">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9a9a9a] px-1">
                          Sugerido para {activeTabInfo?.hostname}
                        </div>
                        {matchingSiteEntries.slice(0, 3).map((match) => (
                          <div key={match.id} className="flex items-center justify-between gap-2 px-1">
                            <button
                              type="button"
                              onClick={() => handleOpenEntry(match)}
                              className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                            >
                              {renderEntryTile(match, 'sm')}
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-white truncate">
                                  {match.title}
                                </div>
                                <div className="text-[10px] text-[#8e8e93] truncate">
                                  {match.username}
                                </div>
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleFillActiveTab(match)}
                              className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#e5e5e5] text-[#0e0e0e] text-[11px] font-bold shrink-0 cursor-pointer"
                            >
                              Rellenar
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Selector de ordenación */}
                    <div className="flex items-center justify-between px-1 pt-0.5">
                      <button
                        type="button"
                        onClick={cycleSortMode}
                        className="flex items-center gap-1 text-xs font-medium text-[#a1a1aa] hover:text-white cursor-pointer"
                      >
                        <span>{sortLabel}</span>
                        <ChevronsUpDown className="w-3.5 h-3.5" />
                      </button>
                      {selectedCategory !== 'all' && (
                        <button
                          type="button"
                          onClick={() => setSelectedCategory('all')}
                          className="text-[10px] font-semibold text-[#f472b6] hover:underline cursor-pointer"
                        >
                          Limpiar filtro
                        </button>
                      )}
                    </div>

                    {/* Lista de elementos */}
                    {filteredEntries.length === 0 ? (
                      <div className="py-12 text-center space-y-1.5">
                        <ShieldAlert className="w-5 h-5 text-[#52525b] mx-auto" />
                        <p className="text-xs text-[#71717a]">
                          {searchQuery ? 'Sin resultados.' : 'No hay elementos aquí.'}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        {filteredEntries.map((entry) => (
                          <button
                            key={entry.id}
                            type="button"
                            onClick={() => handleOpenEntry(entry)}
                            className="w-full flex items-center gap-3 px-2.5 py-2 rounded-2xl hover:bg-[#1a1a1a] transition-colors text-left cursor-pointer"
                          >
                            {renderEntryTile(entry, 'md')}
                            <div className="min-w-0 flex-1">
                              <div className="text-[13px] font-semibold text-white truncate">
                                {entry.title}
                              </div>
                              <div className="text-[11px] text-[#8e8e93] truncate">
                                {entrySubtitle(entry)}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Generador de contraseñas (panel flotante desde barra inferior) */}
              {showGeneratorPanel && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setShowGeneratorPanel(false)} />
                  <div className="absolute left-3.5 bottom-14 z-40 w-72 rounded-2xl bg-[#1c1c1c] border border-[#2f2f2f] shadow-2xl p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">Generador de contraseñas</span>
                      <button
                        type="button"
                        onClick={() => setShowGeneratorPanel(false)}
                        className="text-[#71717a] hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="bg-[#111111] border border-[#2a2a2a] rounded-xl px-2.5 py-2 flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-white break-all select-all">
                        {generatedPass}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={handleGenerate}
                          className="p-1 rounded-lg hover:bg-[#262626] text-[#a1a1aa] hover:text-white cursor-pointer"
                          title="Regenerar"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={handleCopyGenerated}
                          className="p-1 rounded-lg hover:bg-[#262626] text-[#a1a1aa] hover:text-white cursor-pointer"
                          title="Copiar"
                        >
                          {copiedGen ? (
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div className="flex justify-between text-[11px] text-[#a1a1aa]">
                        <span>Longitud</span>
                        <span className="font-mono text-white">{genLength}</span>
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={64}
                        value={genLength}
                        onChange={(e) => setGenLength(parseInt(e.target.value, 10))}
                        className="w-full accent-[#da5893] cursor-pointer"
                      />
                      <div className="flex items-center justify-between text-[11px] text-[#d4d4d8]">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={genUppercase}
                            onChange={(e) => setGenUppercase(e.target.checked)}
                            className="accent-[#da5893]"
                          />
                          A-Z
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={genNumbers}
                            onChange={(e) => setGenNumbers(e.target.checked)}
                            className="accent-[#da5893]"
                          />
                          0-9
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={genSymbols}
                            onChange={(e) => setGenSymbols(e.target.checked)}
                            className="accent-[#da5893]"
                          />
                          !@#$
                        </label>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {/* Barra inferior persistente fiel a NordPass (Capturas 1-4) */}
          <div className="flex items-center justify-between px-3 py-2.5 border-t border-[#222222] bg-[#0e0e0e] shrink-0">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleLockAccount()}
                className="p-2 rounded-xl text-[#d4d4d8] hover:text-white hover:bg-[#1f1f1f] transition-colors cursor-pointer"
                title="Bloquear bóveda"
              >
                <Lock className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => void handleManualSync()}
                className="p-2 rounded-xl text-[#d4d4d8] hover:text-white hover:bg-[#1f1f1f] transition-colors cursor-pointer"
                title="Sincronizar ahora"
              >
                <RefreshCw className={`w-[18px] h-[18px] ${syncing ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = !showGeneratorPanel
                  closeAllPopovers()
                  setShowGeneratorPanel(next)
                }}
                className={`p-2 rounded-xl transition-colors cursor-pointer ${
                  showGeneratorPanel
                    ? 'bg-[#262626] text-white'
                    : 'text-[#d4d4d8] hover:text-white hover:bg-[#1f1f1f]'
                }`}
                title="Generador de contraseñas"
              >
                <Plus className="w-[18px] h-[18px]" />
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                window.open(activeAccount.backendUrl, '_blank', 'noopener,noreferrer')
              }
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white hover:bg-[#e5e5e5] text-[#0e0e0e] text-xs font-bold transition-colors cursor-pointer"
              title="Abrir Private Vault a pantalla completa"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Pantalla completa</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
