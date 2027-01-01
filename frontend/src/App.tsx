import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Toaster } from '@/components/ui/sonner'
import { AuthCard } from '@/components/vault/AuthCard'
import { TotpStep } from '@/components/vault/TotpStep'
import { VaultView } from '@/components/vault/VaultView'
import { UnlockOverlay } from '@/components/vault/UnlockOverlay'
const AppTour = lazy(() => import('@/components/vault/AppTour').then((m) => ({ default: m.AppTour })))
const SettingsPanel = lazy(() => import('@/components/vault/SettingsPanel').then((m) => ({ default: m.SettingsPanel })))
const ImportPreviewDialog = lazy(() => import('./components/vault/ImportPreviewDialog').then((m) => ({ default: m.ImportPreviewDialog })))
const ExportModal = lazy(() => import('./components/vault/ExportModal').then((m) => ({ default: m.ExportModal })))
import { parseUniversal, type ParseResult } from './lib/csv'
const EmergencyReadOnlyView = lazy(() => import('@/components/vault/EmergencyReadOnlyView').then((m) => ({ default: m.EmergencyReadOnlyView })))
import { TauriSetupScreen } from '@/components/TauriSetupScreen'
import type { VaultEntry as UiVaultEntry } from '@/components/vault/types'
import {
  authParams,
  changePassword,
  login,
  logout,
  me,
  registerFinish,
  registerStart,
  deleteSelfAccount,
  getAdminBackup,
  importAdminBackup,
  verifyCurrentPassword,
  verifyTrustedDevice,
  getSecurityStatus,
  getEmergencyVaultKey,
  getEmergencyReadonlyVault,
  getOwnKeypair,
  v2GetVaultKey,
  deleteAttachment,
  VersionConflictError,
  setSessionId,
  clearCsrf,
  isNativeRuntime,
} from './lib/api'
import { getApiBaseUrl, hasConfiguredNativeServerUrl } from './lib/apiBase'
import { unwrapPrivateKey, openSealedVaultKey } from './lib/emergencyCrypto'
import {
  aesGcmDecryptB64,
  authVerifierB64,
  deriveMasterKeyBytes,
  importAesGcmKey,
  randomBytes,
  unwrapVaultKeyWithMasterKey,
  bytesToUtf8,
  wrapVaultKeyWithMasterKey,
  encryptRecordPayload,
  decryptRecordPayload,
} from './lib/crypto'
import type { VaultEntry, VaultFolder, VaultPlain } from './lib/types'
import { bytesToB64 } from './lib/base64'
import { buildBackupV2, downloadBackup, parseBackupFile, downloadAdminBackup, type VaultBackupRecord } from './lib/backup'
import { clearClipboardIfOwned } from './lib/clipboard'
import { clearStrengthCache, releasePasswordStrengthEngine } from './lib/passwordStrength'
import { useAutoLock } from './hooks/useAutoLock'
import { refreshCsrfAfterAuth, syncCsrfFromCookie } from './lib/csrf'
import { toast } from 'sonner'
import {
  vaultStore,
  serializeEntryPayload,
  deserializeEntryPayload,
  serializeFolderPayload,
  deserializeFolderPayload,
} from './lib/store'
import {
  tryAutoUnlock,
  disableTrustedDevice,
  clearLocalTrustedDevice,
  isTrustedDeviceEnabled,
  getTrustedDeviceInfo,
} from './lib/trustedDevice'

const AUTO_LOCK_KEY = 'pv_autolock_minutes'
const AUTO_BACKUP_EVERY = 30
const TRASH_RETENTION_DAYS = 30

function purgeOldTrash(entries: VaultEntry[]): VaultEntry[] {
  const cutoff = Date.now() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000
  return entries.filter((e) => {
    if (!e.deletedAt) return true
    return new Date(e.deletedAt).getTime() > cutoff
  })
}

import { deduplicateVault, countPotentialDuplicates } from './lib/deduplication'

function nowIso() {
  return new Date().toISOString()
}

function toUiEntry(e: VaultEntry): UiVaultEntry {
  const detectedType = e.entryType || 'login'

  return {
    ...e,
    id: e.id,
    entryType: detectedType,
    title: e.title,
    username: e.username ?? '',
    password: e.password ?? '',
    url: e.url ?? '',
    urls: e.urls ?? (e.url ? [e.url] : []),
    notes: e.notes ?? '',
    category: e.category || 'General',
    folderId: e.folderId ?? null,
    customFields: e.customFields ?? [],
    importBatchId: e.importBatchId,
    favorite: e.favorite,
    totpSecret: e.totpSecret,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    passwordUpdatedAt: e.passwordUpdatedAt,
    attachmentIds: e.attachmentIds,
    deletedAt: e.deletedAt,
    cardholderName: e.cardholderName ?? '',
    cardNumber: e.cardNumber ?? '',
    cardExpiry: e.cardExpiry ?? '',
    cardExpiryMonth: e.cardExpiryMonth ?? '',
    cardExpiryYear: e.cardExpiryYear ?? '',
    cardCvv: e.cardCvv ?? '',
    cardBrand: e.cardBrand ?? '',
    cardPin: e.cardPin ?? '',
    cardZipCode: e.cardZipCode ?? '',
    fullName: e.fullName ?? '',
    idDocumentNumber: e.idDocumentNumber ?? '',
    idDocumentType: e.idDocumentType ?? 'DNI',
    dateOfBirth: e.dateOfBirth ?? '',
    nationality: e.nationality ?? '',
    address: e.address ?? '',
    phone: e.phone ?? '',
    address1: e.address1 ?? '',
    address2: e.address2 ?? '',
    city: e.city ?? '',
    stateProvince: e.stateProvince ?? '',
    zipCode: e.zipCode ?? '',
    countryRegion: e.countryRegion ?? '',
    passwordHistory: e.passwordHistory ?? [],
  }
}

export default function App() {
  const isNative = isNativeRuntime()
  const [nativeServerUrl, setNativeServerUrl] = useState<string>(() =>
    isNative && hasConfiguredNativeServerUrl() ? getApiBaseUrl() : '',
  )
  const [showServerSetup, setShowServerSetup] = useState(false)
  const [authMode, setAuthMode] = useState<'login' | 'register' | 'totp'>('login')
  const [preAuthToken, setPreAuthToken] = useState<string | null>(null)
  const [pendingAuth, setPendingAuth] = useState<{ user: string; masterKeyBytes: Uint8Array } | null>(null)
  const saveCountRef = useRef(0)
  const createdFoldersByBatchRef = useRef<Map<string, string[]>>(new Map())
  const [sessionUser, setSessionUser] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  const [locked, setLocked] = useState(false)
  const [inVault, setInVault] = useState(false)
  const [importing, setImporting] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [tourOpen, setTourOpen] = useState(false)
  const [pendingImport, setPendingImport] = useState<ParseResult | null>(null)
  const [importPreviewOpen, setImportPreviewOpen] = useState(false)
  const [exportModalOpen, setExportModalOpen] = useState(false)
  const [autoLockMinutes, setAutoLockMinutes] = useState(() => {
    try {
      const v = localStorage.getItem(AUTO_LOCK_KEY)
      return v ? Number(v) : 15
    } catch {
      return 15
    }
  })

  const [vaultKey, setVaultKey] = useState<Uint8Array | null>(null)
  const [vault, setVault] = useState<VaultPlain>({ entries: [] })
  const [vaultVersion, setVaultVersion] = useState(0)
  const uiEntries = useMemo(() => {
    return vault.entries.map(toUiEntry)
  }, [vault.entries])
  const [emergencyReadOnlyVault, setEmergencyReadOnlyVault] = useState<{
    entries: UiVaultEntry[]
    username: string
  } | null>(null)

  const lockVault = useCallback(() => {
    setVaultKey((prev) => {
      if (prev) prev.fill(0)
      return null
    })
    vaultStore.clear()
    clearStrengthCache()
    releasePasswordStrengthEngine()
    void clearClipboardIfOwned()
    setVault({ entries: [] })
    setLocked(true)
  }, [])

  useAutoLock(autoLockMinutes * 60_000, lockVault, inVault && !locked && !!vaultKey)

  useEffect(() => {
    void (async () => {
      try {
        syncCsrfFromCookie()
        const m = await me()
        setSessionUser(m.username)
        setIsAdmin(m.is_admin)
        setInVault(true)

        // Intentar desbloqueo automático SOLO si el servidor confirma explícitamente que el dispositivo sigue autorizado (fail-closed)
        const record = await getTrustedDeviceInfo()
        if (record) {
          try {
            const { valid } = await verifyTrustedDevice(record.deviceId)
            if (!valid) {
              await clearLocalTrustedDevice().catch(() => {})
            } else {
              const autoKey = await tryAutoUnlock(m.username)
              if (autoKey) {
                try {
                  await loadVaultWithKnownVaultKey(m.username, autoKey)
                  return // ya estamos dentro del vault
                } finally {
                  autoKey.fill(0)
                }
              }
            }
          } catch {
            // Fail-closed: ante cualquier error de verificación, exigir desbloqueo manual con contraseña maestra
          }
        }

        setLocked(true)
      } catch {
        /* sin sesión */
      }
    })()
  }, [])

  // Real-Time Multi-Device Synchronization Engine
  useEffect(() => {
    if (!inVault || locked || !vaultKey) return

    let isSyncing = false
    const checkAndSync = async () => {
      if (isSyncing) return
      isSyncing = true
      try {
        const sec = await getSecurityStatus()
        const remoteRev = sec.vault_revision ?? sec.vault_version
        if (remoteRev > vaultStore.currentRevision) {
          const cryptoKey = await importAesGcmKey(new Uint8Array(vaultKey))
          const res = await vaultStore.applyRemote(cryptoKey)
          if (res.changed) {
            setVault({ entries: res.entries, folders: res.folders })
            setVaultVersion(res.revision)
            toast.info('Bóveda sincronizada con cambios remotos.')
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : ''
        if (msg.includes('Sesión expirada') || msg.includes('Not authenticated')) {
          toast.error('Tu sesión ha expirado. Inicia sesión de nuevo.')
          lockVault()
        }
      } finally {
        isSyncing = false
      }
    }

    const handleFocus = () => {
      void checkAndSync()
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkAndSync()
      }
    }

    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibility)

    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      void checkAndSync()
    }, 30000)

    return () => {
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibility)
      clearInterval(timer)
    }
  }, [inVault, locked, vaultKey])

  if (isNative && (!nativeServerUrl || showServerSetup)) {
    return (
      <TauriSetupScreen
        onSave={(url) => {
          setNativeServerUrl(url)
          setShowServerSetup(false)
        }}
        onCancel={nativeServerUrl ? () => setShowServerSetup(false) : undefined}
      />
    )
  }

  async function cleanupRemovedAttachments(removedEntries: VaultEntry[]) {
    const ids = new Set<string>()
    for (const e of removedEntries) {
      for (const attId of e.attachmentIds || []) {
        if (attId) ids.add(attId)
      }
    }
    if (ids.size === 0) return
    await Promise.allSettled(Array.from(ids).map((id) => deleteAttachment(id)))
  }

  async function loadVaultWithKnownVaultKey(u: string, vk: Uint8Array) {
    const clonedVk = new Uint8Array(vk)
    try {
      const cryptoKey = await importAesGcmKey(clonedVk)
      const res = await vaultStore.loadAll(cryptoKey)
      const purgedEntries = purgeOldTrash(res.entries)
      const expiredEntries = res.entries.filter((e) => !purgedEntries.some((p) => p.id === e.id))
      if (purgedEntries.length < res.entries.length) {
        try {
          const synced = await vaultStore.syncVaultAdapter(cryptoKey, {
            entries: purgedEntries,
            folders: res.folders,
          })
          setVault({ entries: synced.entries, folders: synced.folders })
          setVaultVersion(synced.revision)
          void cleanupRemovedAttachments(expiredEntries)
        } catch {
          setVault({ entries: res.entries, folders: res.folders })
          setVaultVersion(res.revision)
        }
      } else {
        setVault({ entries: res.entries, folders: res.folders })
        setVaultVersion(res.revision)
      }

      if (res.unreadableCount > 0) {
        toast.error(
          `Atención: se encontraron ${res.unreadableCount} registros ilegibles que no se pudieron descifrar. Puedes revisarlos o exportarlos desde Ajustes > Estado del vault.`,
          { duration: 10000 },
        )
      }
    } catch (err) {
      clonedVk.fill(0)
      vaultStore.clear()
      const msg = err instanceof Error ? err.message : 'Error al cargar los registros del almacén'
      toast.error(msg)
      if (msg.includes('Sesión expirada')) {
        await handleLogout()
      }
      throw err
    }

    setVaultKey((prev) => {
      if (prev) prev.fill(0)
      return clonedVk
    })

    try {
      const m = await me()
      setIsAdmin(m.is_admin)
    } catch {
      /* ignore */
    }
    setSessionUser(u)
    setInVault(true)
    setLocked(false)
  }

  async function loadVaultWithKey(u: string, masterKeyBytes: Uint8Array) {
    const keyInfo = await v2GetVaultKey()
    const vk = await unwrapVaultKeyWithMasterKey(
      masterKeyBytes,
      keyInfo.wrapped_vault_key_b64,
      keyInfo.wrapped_vault_key_nonce_b64,
    )
    try {
      await loadVaultWithKnownVaultKey(u, vk)
    } finally {
      vk.fill(0)
    }
  }

  async function handleLoginSubmit(user: string, password: string) {
    const params = await authParams(user)
    const masterKeyBytes = await deriveMasterKeyBytes(password, params.auth_salt_b64, params.kdf_params)
    let handedOffToTotp = false
    try {
      const verifier = await authVerifierB64(masterKeyBytes)
      const result = await login(user, verifier)
      if ('totp_required' in result && result.totp_required) {
        handedOffToTotp = true
        setPreAuthToken(result.pre_auth_token)
        setPendingAuth({ user, masterKeyBytes })
        setAuthMode('totp')
      } else {
        await loadVaultWithKey(user, masterKeyBytes)
        toast.success('Sesión iniciada')
      }
    } finally {
      if (!handedOffToTotp) masterKeyBytes.fill(0)
    }
  }

  async function handleRegisterSubmit(user: string, password: string, inviteCode?: string) {
    const start = await registerStart(user, inviteCode)
    const masterKeyBytes = await deriveMasterKeyBytes(password, start.auth_salt_b64, start.kdf_params)
    const vaultKeyBytes = randomBytes(32)
    try {
      const verifier = await authVerifierB64(masterKeyBytes)
      const wrapped = await wrapVaultKeyWithMasterKey(masterKeyBytes, vaultKeyBytes)

      await registerFinish({
        username: user,
        auth_salt_b64: start.auth_salt_b64,
        auth_verifier_b64: verifier,
        wrapped_vault_key_b64: wrapped.wrapped_b64,
        wrapped_vault_key_nonce_b64: wrapped.nonce_b64,
        kdf_params: start.kdf_params,
        invite_code: inviteCode || undefined,
      })

      await loadVaultWithKey(user, masterKeyBytes)
      toast.success('Cuenta creada. Te recomendamos generar tu Kit de Recuperación en Ajustes > Seguridad.')
      setTimeout(() => {
        setTourOpen(true)
      }, 700)
    } finally {
      vaultKeyBytes.fill(0)
      masterKeyBytes.fill(0)
    }
  }

  async function handleUnlock(password: string) {
    const params = await authParams(sessionUser)
    const masterKeyBytes = await deriveMasterKeyBytes(password, params.auth_salt_b64, params.kdf_params)
    let handedOffToTotp = false
    try {
      const verifier = await authVerifierB64(masterKeyBytes)
      // Si la sesión del servidor sigue activa, verificar sin crear sesiones duplicadas
      try {
        await verifyCurrentPassword(verifier)
        await loadVaultWithKey(sessionUser, masterKeyBytes)
        toast.success('Vault desbloqueado')
        return
      } catch (err) {
        const msg = err instanceof Error ? err.message : ''
        if (!msg.includes('Sesión expirada') && !msg.includes('Not authenticated')) {
          throw err
        }
      }
      // Si la sesión expiró mientras estaba bloqueado, re-autenticar
      const result = await login(sessionUser, verifier)
      if ('totp_required' in result && result.totp_required) {
        handedOffToTotp = true
        setPreAuthToken(result.pre_auth_token)
        setPendingAuth({ user: sessionUser, masterKeyBytes })
        setAuthMode('totp')
      } else {
        await loadVaultWithKey(sessionUser, masterKeyBytes)
        toast.success('Vault desbloqueado')
      }
    } finally {
      if (!handedOffToTotp) masterKeyBytes.fill(0)
    }
  }

  async function handleTotpSuccess(csrfToken: string) {
    if (csrfToken) refreshCsrfAfterAuth(csrfToken)
    if (!pendingAuth) return
    const { user, masterKeyBytes } = pendingAuth
    setPreAuthToken(null)
    setPendingAuth(null)
    setAuthMode('login')
    try {
      await loadVaultWithKey(user, masterKeyBytes)
      toast.success('Sesión iniciada')
    } finally {
      masterKeyBytes.fill(0)
    }
  }

  function handleTotpBack() {
    if (pendingAuth?.masterKeyBytes) {
      pendingAuth.masterKeyBytes.fill(0)
    }
    setPreAuthToken(null)
    setPendingAuth(null)
    setAuthMode('login')
  }

  async function handleLogout(alreadyLoggedOutServer: boolean = false) {
    try {
      // Revocar dispositivo de confianza ANTES de destruir la sesión en el servidor
      if (!alreadyLoggedOutServer) {
        await disableTrustedDevice().catch(() => {})
        await logout().catch(() => {})
      } else {
        await clearLocalTrustedDevice().catch(() => {})
      }
    } finally {
      setVaultKey((prev) => {
        if (prev) prev.fill(0)
        return null
      })
      vaultStore.clear()
      clearStrengthCache()
      void clearClipboardIfOwned()
      setVault({ entries: [] })
      setVaultVersion(0)
      setSessionUser('')
      setInVault(false)
      setLocked(false)
      setAuthMode('login')
    }
  }



  async function reloadVaultFromServer() {
    const vk = vaultKey
    if (!vk) return
    try {
      const cryptoKey = await importAesGcmKey(new Uint8Array(vk))
      const res = await vaultStore.applyRemote(cryptoKey)
      if (res.changed) {
        setVault({ entries: res.entries, folders: res.folders })
        setVaultVersion(res.revision)
      }
    } catch (e) {
      console.warn('[sync] Error al recargar desde el servidor', e)
    }
  }

  function isReloadedConflictError(e: unknown): boolean {
    return e instanceof Error && e.name === 'VaultConflictReloaded'
  }

  async function mutateAndSyncVault(
    updater: (current: { entries: VaultEntry[]; folders: VaultFolder[] }) => {
      entries: VaultEntry[]
      folders?: VaultFolder[]
    },
  ): Promise<{ entries: VaultEntry[]; folders: VaultFolder[]; revision: number }> {
    const vk = vaultKey
    if (!vk) throw new Error('Bóveda bloqueada')
    const cryptoKey = await importAesGcmKey(new Uint8Array(vk))
    try {
      const res = await vaultStore.mutateVault(cryptoKey, updater)
      setVault({ entries: res.entries, folders: res.folders })
      setVaultVersion(res.revision)

      saveCountRef.current += 1
      if (saveCountRef.current >= AUTO_BACKUP_EVERY) {
        saveCountRef.current = 0
        toast.info('Llevas 30 cambios guardados. Te recomendamos exportar un backup.', {
          duration: 8000,
          action: {
            label: 'Exportar ahora',
            onClick: () => void handleExportPersonalBackup(),
          },
        })
      }
      return res
    } catch (e) {
      if (e instanceof VersionConflictError) {
        setVault({
          entries: Array.from(vaultStore.entries.values()),
          folders: Array.from(vaultStore.folders.values()),
        })
        setVaultVersion(vaultStore.currentRevision)
        toast.error('Conflicto de versión con otro dispositivo. Se recargó la versión más reciente del servidor.')
        const reloadedErr = new Error('Conflicto de versión recargado desde servidor')
        reloadedErr.name = 'VaultConflictReloaded'
        throw reloadedErr
      }
      if (vaultStore.currentRevision !== vaultVersion) {
        setVault({
          entries: Array.from(vaultStore.entries.values()),
          folders: Array.from(vaultStore.folders.values()),
        })
        setVaultVersion(vaultStore.currentRevision)
        toast.error(e instanceof Error ? e.message : 'Error de sincronización; estado re-sincronizado con el servidor.')
        const syncedErr = new Error('Estado re-sincronizado tras fallo parcial')
        syncedErr.name = 'VaultConflictReloaded'
        throw syncedErr
      }
      throw e
    }
  }

  async function upsertEntry(ui: UiVaultEntry) {
    const ts = nowIso()
    try {
      await mutateAndSyncVault((current) => {
        const existing = current.entries.find((e) => e.id === ui.id)
        const passwordChanged = !existing || existing.password !== ui.password

        let history = existing?.passwordHistory || []
        if (existing && passwordChanged && existing.password) {
          history = [
            { password: existing.password, updatedAt: existing.updatedAt || ts },
            ...history,
          ].slice(0, 10)
        }

        const next: VaultEntry = {
          ...(existing || {}),
          ...ui,
          id: ui.id || existing?.id || crypto.randomUUID(),
          entryType: ui.entryType || existing?.entryType || 'login',
          title: ui.title,
          username: ui.username,
          password: ui.password,
          url: ui.url,
          urls: ui.urls ?? (ui.url ? [ui.url] : []),
          notes: ui.notes,
          category: ui.category,
          folderId: ui.folderId !== undefined ? ui.folderId : (existing?.folderId ?? null),
          customFields: ui.customFields ?? existing?.customFields ?? [],
          importBatchId: ui.importBatchId ?? existing?.importBatchId,
          createdAt: existing?.createdAt ?? ts,
          updatedAt: ts,
          passwordUpdatedAt: passwordChanged ? ts : (existing?.passwordUpdatedAt ?? existing?.createdAt ?? ts),
          attachmentIds: ui.attachmentIds ?? existing?.attachmentIds ?? [],
          cardholderName: ui.cardholderName,
          cardNumber: ui.cardNumber,
          cardExpiry: ui.cardExpiry,
          cardExpiryMonth: ui.cardExpiryMonth,
          cardExpiryYear: ui.cardExpiryYear,
          cardCvv: ui.cardCvv,
          cardBrand: ui.cardBrand,
          cardPin: ui.cardPin,
          cardZipCode: ui.cardZipCode,
          fullName: ui.fullName,
          idDocumentNumber: ui.idDocumentNumber,
          idDocumentType: ui.idDocumentType,
          dateOfBirth: ui.dateOfBirth,
          nationality: ui.nationality,
          address: ui.address,
          phone: ui.phone,
          address1: ui.address1,
          address2: ui.address2,
          city: ui.city,
          stateProvince: ui.stateProvince,
          zipCode: ui.zipCode,
          countryRegion: ui.countryRegion,
          passwordHistory: history,
        }
        const entries = existing
          ? current.entries.map((e) => (e.id === next.id ? next : e))
          : [next, ...current.entries]
        return { entries, folders: current.folders }
      })
      toast.success('Guardado')
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al guardar')
      }
      throw e
    }
  }

  async function deleteEntry(id: string, permanent: boolean = false) {
    let wasPermanent = false
    let permanentlyRemoved: VaultEntry[] = []
    try {
      await mutateAndSyncVault((current) => {
        const existing = current.entries.find((e) => e.id === id)
        if (!existing) return current
        const now = nowIso()
        if (permanent || existing.deletedAt) {
          wasPermanent = true
          permanentlyRemoved = [existing]
          return {
            entries: current.entries.filter((e) => e.id !== id),
            folders: current.folders,
          }
        }
        return {
          entries: current.entries.map((e) =>
            e.id === id ? { ...e, deletedAt: now, updatedAt: now } : e,
          ),
          folders: current.folders,
        }
      })
      if (permanentlyRemoved.length > 0) {
        void cleanupRemovedAttachments(permanentlyRemoved)
      }
      toast.success(wasPermanent ? 'Eliminado permanentemente' : 'Movido a la papelera')
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al eliminar')
      }
    }
  }

  async function deleteEntries(ids: string[], permanent: boolean = false) {
    if (ids.length === 0) return
    let permanentlyRemoved: VaultEntry[] = []
    try {
      await mutateAndSyncVault((current) => {
        const idSet = new Set(ids)
        const now = nowIso()
        if (permanent) {
          permanentlyRemoved = current.entries.filter((e) => idSet.has(e.id))
          return {
            entries: current.entries.filter((e) => !idSet.has(e.id)),
            folders: current.folders,
          }
        }
        const alreadyInTrash = new Set(
          current.entries.filter((e) => idSet.has(e.id) && e.deletedAt).map((e) => e.id),
        )
        permanentlyRemoved = current.entries.filter((e) => alreadyInTrash.has(e.id))
        const nextEntries = current.entries
          .filter((e) => !alreadyInTrash.has(e.id))
          .map((e) =>
            idSet.has(e.id) && !e.deletedAt ? { ...e, deletedAt: now, updatedAt: now } : e,
          )
        return { entries: nextEntries, folders: current.folders }
      })
      if (permanentlyRemoved.length > 0) {
        void cleanupRemovedAttachments(permanentlyRemoved)
      }
      toast.success(permanent ? 'Elementos eliminados permanentemente' : 'Elementos procesados correctamente')
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al eliminar elementos')
      }
    }
  }

  async function importContactsBatch(newContacts: Omit<VaultEntry, 'id'>[]) {
    const ts = nowIso()
    const prepared: VaultEntry[] = newContacts.map((c) => ({
      id: crypto.randomUUID(),
      entryType: 'contact',
      title: c.title || c.fullName || 'Contacto',
      fullName: c.fullName || '',
      username: c.username || '',
      password: c.password || '',
      url: c.url || '',
      notes: c.notes || '',
      category: c.category || 'General',
      createdAt: ts,
      updatedAt: ts,
      phone: c.phone || '',
      address1: c.address1 || '',
      address2: c.address2 || '',
      city: c.city || '',
      stateProvince: c.stateProvince || '',
      zipCode: c.zipCode || '',
      countryRegion: c.countryRegion || '',
      attachmentIds: [],
      passwordHistory: [],
    }))

    let addedCount = 0
    let updatedCount = 0
    try {
      await mutateAndSyncVault((current) => {
        // Aislar la deduplicación exclusivamente a contactos (nunca tocar logins, notas, tarjetas ni identidades)
        const nonContacts = current.entries.filter((e) => e.entryType !== 'contact')
        const existingContacts = current.entries.filter((e) => e.entryType === 'contact')
        const { deduplicated, duplicatesFound } = deduplicateVault([...existingContacts, ...prepared])
        addedCount = Math.max(0, deduplicated.length - existingContacts.length)
        updatedCount = duplicatesFound
        return { entries: [...nonContacts, ...deduplicated], folders: current.folders }
      })
      if (addedCount > 0 && updatedCount > 0) {
        toast.success(`Contactos importados: ${addedCount} nuevos y ${updatedCount} actualizados a la versión más reciente.`)
      } else if (addedCount > 0) {
        toast.success(`Se importaron ${addedCount} contactos con éxito.`)
      } else {
        toast.info(`Se actualizaron ${updatedCount} contactos existentes con los datos más recientes.`)
      }
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al importar contactos')
      }
    }
  }

  async function restoreEntry(id: string) {
    try {
      await mutateAndSyncVault((current) => {
        const now = nowIso()
        return {
          entries: current.entries.map((e) => {
            if (e.id === id) {
              const copy = { ...e, updatedAt: now }
              delete copy.deletedAt
              return copy
            }
            return e
          }),
          folders: current.folders,
        }
      })
      toast.success('Entrada restaurada')
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al restaurar')
      }
    }
  }

  async function emptyTrash() {
    let permanentlyRemoved: VaultEntry[] = []
    try {
      await mutateAndSyncVault((current) => {
        permanentlyRemoved = current.entries.filter((e) => Boolean(e.deletedAt))
        return {
          entries: current.entries.filter((e) => !e.deletedAt),
          folders: current.folders,
        }
      })
      if (permanentlyRemoved.length > 0) {
        void cleanupRemovedAttachments(permanentlyRemoved)
      }
      toast.success('Papelera vaciada permanentemente')
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al vaciar la papelera')
      }
    }
  }

  async function createFolder(name: string): Promise<VaultFolder> {
    const trimmed = name.trim()
    if (!trimmed || trimmed.length > 100) {
      throw new Error('El nombre de la carpeta debe tener entre 1 y 100 caracteres')
    }
    const now = nowIso()
    const newFolder: VaultFolder = {
      id: crypto.randomUUID(),
      name: trimmed,
      parentId: null,
      createdAt: now,
      updatedAt: now,
    }
    try {
      await mutateAndSyncVault((current) => {
        if (current.folders.some((f) => f.name.toLowerCase() === trimmed.toLowerCase())) {
          throw new Error(`Ya existe una carpeta con el nombre "${trimmed}"`)
        }
        return { entries: current.entries, folders: [...current.folders, newFolder] }
      })
      toast.success(`Carpeta "${trimmed}" creada`)
      return newFolder
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al crear carpeta')
      }
      throw e
    }
  }

  async function renameFolder(folderId: string, newName: string): Promise<void> {
    const trimmed = newName.trim()
    if (!trimmed || trimmed.length > 100) {
      throw new Error('El nombre de la carpeta debe tener entre 1 y 100 caracteres')
    }
    try {
      await mutateAndSyncVault((current) => {
        if (current.folders.some((f) => f.id !== folderId && f.name.toLowerCase() === trimmed.toLowerCase())) {
          throw new Error(`Ya existe una carpeta con el nombre "${trimmed}"`)
        }
        const target = current.folders.find((f) => f.id === folderId)
        if (!target) return current
        const nextFolders = current.folders.map((f) =>
          f.id === folderId ? { ...f, name: trimmed, updatedAt: nowIso() } : f,
        )
        return { entries: current.entries, folders: nextFolders }
      })
      toast.success('Carpeta renombrada')
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al renombrar carpeta')
      }
      throw e
    }
  }

  async function deleteFolder(folderId: string, options?: { deleteEntries?: boolean }): Promise<void> {
    const shouldDeleteEntries = Boolean(options?.deleteEntries)
    let deletedName = ''
    let affectedEntries = 0
    try {
      await mutateAndSyncVault((current) => {
        const target = current.folders.find((f) => f.id === folderId)
        if (!target) return current
        deletedName = target.name
        const now = nowIso()
        const nextEntries = current.entries.map((e) => {
          if (e.folderId !== folderId) return e
          if (!e.deletedAt) affectedEntries += 1
          if (shouldDeleteEntries && !e.deletedAt) {
            return { ...e, folderId: null, deletedAt: now, updatedAt: now }
          }
          return { ...e, folderId: null, updatedAt: now }
        })
        const nextFolders = current.folders.filter((f) => f.id !== folderId)
        return { entries: nextEntries, folders: nextFolders }
      })
      if (deletedName) {
        if (shouldDeleteEntries && affectedEntries > 0) {
          toast.success(
            `Carpeta "${deletedName}" eliminada y ${affectedEntries} ${affectedEntries === 1 ? 'entrada movida' : 'entradas movidas'} a la Papelera`,
          )
        } else {
          toast.success(
            affectedEntries > 0
              ? `Carpeta "${deletedName}" eliminada. Sus ${affectedEntries} entradas pasaron a "Sin carpeta"`
              : `Carpeta "${deletedName}" eliminada`,
          )
        }
      }
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al eliminar carpeta')
      }
      throw e
    }
  }

  async function moveEntriesToFolder(entryIds: string[], folderId: string | null): Promise<void> {
    if (entryIds.length === 0) return
    const idSet = new Set(entryIds)
    try {
      await mutateAndSyncVault((current) => {
        const now = nowIso()
        const nextEntries = current.entries.map((e) =>
          idSet.has(e.id) ? { ...e, folderId, updatedAt: now } : e,
        )
        return { entries: nextEntries, folders: current.folders }
      })
      toast.success(`Movidas ${entryIds.length} ${entryIds.length === 1 ? 'entrada' : 'entradas'}`)
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al mover entradas')
      }
      throw e
    }
  }

  async function handleImportCsv(file: File) {
    try {
      const text = await file.text()
      const result = parseUniversal(text)
      if (result.entries.length === 0) {
        toast.error('No se encontraron credenciales válidas en el archivo CSV.')
        return
      }
      setPendingImport(result)
      setImportPreviewOpen(true)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al procesar el archivo CSV')
    }
  }

  async function handleImportParsedEntries(
    importedOrResult: Partial<VaultEntry>[] | ParseResult,
    formatName: string = "Importación",
  ) {
    if (!Array.isArray(importedOrResult)) {
      setPendingImport(importedOrResult)
      setImportPreviewOpen(true)
      return
    }
    const imported = importedOrResult
    const realFolders = Array.from(
      new Set(
        imported
          .map((e) => (e.category || '').trim())
          .filter((c) => c && c.toLowerCase() !== 'general'),
      ),
    )
    const dummyResult: ParseResult = {
      entries: imported,
      folders: realFolders,
      report: {
        format: formatName,
        totalRows: imported.length,
        validEntries: imported.length,
        byType: imported.reduce((acc, e) => {
          const t = e.entryType || 'login'
          acc[t] = (acc[t] || 0) + 1
          return acc
        }, {} as Record<string, number>),
        foldersToCreate: realFolders,
        skippedRows: [],
        unmappedCellsCount: 0,
        potentialDuplicatesCount: 0,
        manualWarnings: [],
      }
    }
    setPendingImport(dummyResult)
    setImportPreviewOpen(true)
  }

  async function executeImport(parseResult: ParseResult) {
    setImporting(true)
    const batchId = 'batch-' + crypto.randomUUID()
    let addedCount = 0
    let createdFoldersCount = 0
    try {
      const now = nowIso()
      await mutateAndSyncVault((current) => {
        const currentFolders = [...current.folders]
        const folderMap = new Map<string, string>()
        for (const f of currentFolders) {
          folderMap.set(f.name.toLowerCase(), f.id)
        }

        // Reunir todas las carpetas declaradas por el parser + cualquier categoría no-General presente en entradas
        const folderNamesSet = new Set<string>(parseResult.folders || [])
        for (const imp of parseResult.entries) {
          const cat = (imp.category || '').trim()
          if (cat && cat.toLowerCase() !== 'general') {
            folderNamesSet.add(cat)
          }
        }

        const createdInBatchIds: string[] = []
        for (const fName of folderNamesSet) {
          const trimmed = fName.trim().slice(0, 100)
          if (!trimmed) continue
          const lower = trimmed.toLowerCase()
          if (!folderMap.has(lower)) {
            const newF: VaultFolder = {
              id: crypto.randomUUID(),
              name: trimmed,
              parentId: null,
              createdAt: now,
              updatedAt: now,
            }
            currentFolders.push(newF)
            folderMap.set(lower, newF.id)
            createdInBatchIds.push(newF.id)
          }
        }
        createdFoldersCount = createdInBatchIds.length
        if (createdInBatchIds.length > 0) {
          createdFoldersByBatchRef.current.set(batchId, createdInBatchIds)
        }

        const newEntries: VaultEntry[] = parseResult.entries.map((imp) => {
          const rawCategory = (imp.category || '').trim().slice(0, 100)
          const assignedFolderId =
            rawCategory && rawCategory.toLowerCase() !== 'general'
              ? folderMap.get(rawCategory.toLowerCase()) || null
              : (imp.folderId ?? null)

          return {
            ...imp,
            id: imp.id || crypto.randomUUID(),
            entryType: imp.entryType || 'login',
            title: imp.title || 'Sin título',
            username: imp.username || '',
            password: imp.password || '',
            url: imp.url || '',
            urls: imp.urls ?? (imp.url ? [imp.url] : []),
            notes: imp.notes || '',
            category: rawCategory || 'General',
            folderId: assignedFolderId,
            customFields: imp.customFields ?? [],
            importBatchId: batchId,
            createdAt: imp.createdAt || now,
            updatedAt: imp.updatedAt || now,
            passwordHistory: imp.passwordHistory || [],
            attachmentIds: imp.attachmentIds || [],
          } as VaultEntry
        })
        addedCount = newEntries.length
        return { entries: [...current.entries, ...newEntries], folders: currentFolders }
      })

      const folderSuffix = createdFoldersCount > 0 ? ` y ${createdFoldersCount} ${createdFoldersCount === 1 ? 'carpeta' : 'carpetas'}` : ''
      toast.success(`Importación (${parseResult.report.format}) completada: ${addedCount} entradas${folderSuffix} añadidas.`, {
        duration: 10000,
        action: {
          label: 'Deshacer importación',
          onClick: () => void undoImportBatch(batchId),
        },
      })
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al importar datos')
      }
      throw e
    } finally {
      setImporting(false)
    }
  }

  async function undoImportBatch(batchId: string) {
    let removedCount = 0
    try {
      await mutateAndSyncVault((current) => {
        const nextEntries = current.entries.filter((e) => e.importBatchId !== batchId)
        removedCount = current.entries.length - nextEntries.length
        const createdFolderIds = new Set(createdFoldersByBatchRef.current.get(batchId) || [])
        const usedFolderIds = new Set(nextEntries.map((e) => e.folderId).filter(Boolean) as string[])
        const nextFolders = current.folders.filter(
          (f) => !(createdFolderIds.has(f.id) && !usedFolderIds.has(f.id)),
        )
        createdFoldersByBatchRef.current.delete(batchId)
        return { entries: nextEntries, folders: nextFolders }
      })
      toast.success(`Importación deshecha. Se eliminaron las ${removedCount} entradas importadas.`)
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al deshacer importación')
      }
    }
  }

  async function handleDeduplicateVault() {
    setImporting(true)
    let found = 0
    try {
      await mutateAndSyncVault((current) => {
        const { deduplicated, duplicatesFound } = deduplicateVault(current.entries)
        found = duplicatesFound
        if (duplicatesFound === 0) return current
        return { entries: deduplicated, folders: current.folders }
      })
      if (found === 0) {
        toast.info('No se detectaron duplicados exactos: todas tus contraseñas, notas y tarjetas son únicas.')
      } else {
        toast.success(
          `Se fusionaron ${found} elementos duplicados exactos conservando la versión más reciente y preservando adjuntos, campos e historial.`
        )
      }
    } catch (e) {
      if (!isReloadedConflictError(e)) {
        toast.error(e instanceof Error ? e.message : 'Error al fusionar duplicados')
      }
    } finally {
      setImporting(false)
    }
  }

  async function handleChangePassword(current: string, next: string) {
    const vk = vaultKey
    if (!vk) throw new Error('Bóveda bloqueada')
    const vkCopy = new Uint8Array(vk)
    let newMaster: Uint8Array | null = null
    try {
      const params = await authParams(sessionUser)
      const oldMaster = await deriveMasterKeyBytes(current, params.auth_salt_b64, params.kdf_params)
      const verifierCheck = await authVerifierB64(oldMaster)
      oldMaster.fill(0)
      try {
        await verifyCurrentPassword(verifierCheck)
      } catch {
        throw new Error('Contraseña actual incorrecta')
      }

      const newSalt = bytesToB64(randomBytes(16))
      const kdf = params.kdf_params
      newMaster = await deriveMasterKeyBytes(next, newSalt, kdf)
      const newVerifier = await authVerifierB64(newMaster)
      const wrapped = await wrapVaultKeyWithMasterKey(newMaster, vkCopy)

      await changePassword({
        current_auth_verifier_b64: verifierCheck,
        auth_salt_b64: newSalt,
        auth_verifier_b64: newVerifier,
        wrapped_vault_key_b64: wrapped.wrapped_b64,
        wrapped_vault_key_nonce_b64: wrapped.nonce_b64,
        kdf_params: kdf,
      })
    } finally {
      vkCopy.fill(0)
      if (newMaster) newMaster.fill(0)
    }
  }

  function handleExportCsv(_format?: 'compatible' | 'plain') {
    setExportModalOpen(true)
  }

  async function handleExportPersonalBackup(): Promise<boolean> {
    if (!sessionUser || !vaultKey) return false
    try {
      const keyInfo = await v2GetVaultKey()
      const params = await authParams(sessionUser)
      const cryptoKey = await importAesGcmKey(new Uint8Array(vaultKey))
      const snap = vaultStore.getSnapshot()

      const records: VaultBackupRecord[] = []
      for (const entry of snap.entries) {
        const enc = await encryptRecordPayload(cryptoKey, entry.id, serializeEntryPayload(entry))
        const meta = vaultStore.recordMeta.get(entry.id)
        records.push({
          id: entry.id,
          version: meta?.version || 1,
          enc_v: enc.enc_v,
          ciphertext_b64: enc.ciphertext_b64,
          nonce_b64: enc.nonce_b64,
        })
      }
      for (const folder of snap.folders) {
        const enc = await encryptRecordPayload(cryptoKey, folder.id, serializeFolderPayload(folder))
        const meta = vaultStore.recordMeta.get(folder.id)
        records.push({
          id: folder.id,
          version: meta?.version || 1,
          enc_v: enc.enc_v,
          ciphertext_b64: enc.ciphertext_b64,
          nonce_b64: enc.nonce_b64,
        })
      }
      for (const [id, unreadable] of vaultStore.unreadableRecords.entries()) {
        records.push({
          id,
          version: unreadable.version,
          enc_v: unreadable.enc_v,
          ciphertext_b64: unreadable.ciphertext_b64,
          nonce_b64: unreadable.nonce_b64,
        })
      }

      downloadBackup(
        buildBackupV2({
          username: sessionUser,
          auth_salt_b64: params.auth_salt_b64,
          kdf_params: params.kdf_params,
          wrapped_vault_key_b64: keyInfo.wrapped_vault_key_b64,
          wrapped_vault_key_nonce_b64: keyInfo.wrapped_vault_key_nonce_b64,
          vault_revision: snap.revision,
          records,
        }),
      )
      toast.success('Backup personal v2 exportado')
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al exportar backup personal')
      return false
    }
  }

  function handleExportAdminBackup() {
    void (async () => {
      try {
        const data = await getAdminBackup()
        downloadAdminBackup(data)
        toast.success('Copia de seguridad completa (admin) exportada')
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Error al exportar backup administrativo')
      }
    })()
  }

  function handleAutoLockChange(minutes: number) {
    setAutoLockMinutes(minutes)
    localStorage.setItem(AUTO_LOCK_KEY, String(minutes))
  }

  async function handleRestoreBackup(file: File, masterPassword: string) {
    const vk = vaultKey
    if (!vk) throw new Error('Bóveda bloqueada')
    const vkCopy = new Uint8Array(vk)
    let master: Uint8Array | null = null
    let restoredVk: Uint8Array | null = null
    try {
      const text = await file.text()

      if (isAdmin) {
        try {
          const parsed = JSON.parse(text)
          if (parsed && parsed.is_admin_backup && Array.isArray(parsed.users)) {
            await importAdminBackup(parsed)
            await reloadVaultFromServer()
            toast.success('Copia de seguridad de todos los perfiles restaurada correctamente')
            return
          }
        } catch {
          // Fall back to individual backup restore
        }
      }

      const backup = parseBackupFile(text)
      if (backup.username !== sessionUser) {
        throw new Error(`Este backup pertenece a "${backup.username}", no a "${sessionUser}".`)
      }

      master = await deriveMasterKeyBytes(
        masterPassword,
        backup.auth_salt_b64,
        backup.kdf_params,
      )
      restoredVk = await unwrapVaultKeyWithMasterKey(
        master,
        backup.wrapped_vault_key_b64,
        backup.wrapped_vault_key_nonce_b64,
      )

      const restoredEntries: VaultEntry[] = []
      const restoredFolders: VaultFolder[] = []
      let unreadableInBackup = 0

      if (backup.format === 'private-vault-backup-v2') {
        const key = await importAesGcmKey(restoredVk)
        for (const rec of backup.records) {
          try {
            const payload = await decryptRecordPayload<Record<string, unknown>>(
              key,
              rec.id,
              rec.ciphertext_b64,
              rec.nonce_b64,
              rec.enc_v,
            )
            if (payload.t === 'folder') {
              restoredFolders.push(deserializeFolderPayload(rec.id, payload, new Date().toISOString()))
            } else {
              restoredEntries.push(deserializeEntryPayload(rec.id, payload, new Date().toISOString()))
            }
          } catch {
            unreadableInBackup++
          }
        }

        if (backup.records.length > 0 && restoredEntries.length === 0 && restoredFolders.length === 0) {
          throw new Error(
            'Ninguno de los registros del backup pudo descifrarse con esa contraseña maestra. Restauración abortada para evitar pérdida de datos.',
          )
        }
      } else {
        const key = await importAesGcmKey(restoredVk)
        const pt = await aesGcmDecryptB64(key, backup.vault_ciphertext_b64, backup.vault_nonce_b64)
        const parsed = JSON.parse(bytesToUtf8(pt)) as VaultPlain
        restoredEntries.push(...(parsed.entries || []))
        restoredFolders.push(...(parsed.folders || []))
      }

      const cryptoKey = await importAesGcmKey(vkCopy)
      const res = await vaultStore.syncVaultAdapter(cryptoKey, { entries: restoredEntries, folders: restoredFolders })
      setVault({ entries: res.entries, folders: res.folders })
      setVaultVersion(res.revision)

      if (unreadableInBackup > 0) {
        toast.warning(`Backup restaurado con avisos: ${unreadableInBackup} registros no pudieron descifrarse y se omitieron.`)
      } else {
        toast.success('Backup restaurado correctamente')
      }
    } finally {
      vkCopy.fill(0)
      if (master) master.fill(0)
      if (restoredVk) restoredVk.fill(0)
    }
  }



  if (inVault && locked) {
    return (
      <>
        {preAuthToken ? (
          <div className="relative flex min-h-screen items-center justify-center bg-background px-4 py-12">
            <TotpStep
              preAuthToken={preAuthToken}
              onSuccess={(csrf) => void handleTotpSuccess(csrf)}
              onBack={handleTotpBack}
            />
          </div>
        ) : (
          <UnlockOverlay
            username={sessionUser}
            onUnlock={handleUnlock}
            onUnlockWithVaultKey={async (vk) => {
              try {
                await loadVaultWithKnownVaultKey(sessionUser, vk)
                toast.success('Bóveda desbloqueada con biometría')
              } finally {
                vk.fill(0)
              }
            }}
            onLogout={() => void handleLogout()}
          />
        )}
        <Toaster theme="dark" position="bottom-right" />
      </>
    )
  }

  async function handleViewEmergencyVault(grantId: number) {
    if (!vaultKey) return
    const vkCopy = new Uint8Array(vaultKey)
    let ownPrivKey: Uint8Array | null = null
    let grantorVk: Uint8Array | null = null
    try {
      const grantKeyInfo = await getEmergencyVaultKey(grantId)
      const ownKp = await getOwnKeypair()
      ownPrivKey = await unwrapPrivateKey(
        vkCopy,
        ownKp.encrypted_private_key_b64,
        ownKp.encrypted_private_key_nonce_b64,
      )
      grantorVk = openSealedVaultKey(grantKeyInfo.sealed_vault_key_b64, ownPrivKey)
      ownPrivKey.fill(0)

      const key = await importAesGcmKey(grantorVk)
      grantorVk.fill(0)

      const decryptedEntries: VaultEntry[] = []
      let offset = 0
      const pageSize = 2000
      let hasMore = true
      let firstPageFallback = true
      while (hasMore) {
        const roVault = await getEmergencyReadonlyVault(grantId, offset, pageSize)
        if (roVault.records && Array.isArray(roVault.records) && roVault.records.length > 0) {
          firstPageFallback = false
          for (const rec of roVault.records) {
            try {
              const payload = await decryptRecordPayload<Record<string, unknown>>(
                key,
                rec.id,
                rec.ciphertext_b64,
                rec.nonce_b64,
                rec.enc_v,
              )
              if (payload.t !== 'folder') {
                const entry = deserializeEntryPayload(rec.id, payload, new Date().toISOString())
                if (!entry.deletedAt) decryptedEntries.push(entry)
              }
            } catch {
              /* ignore unreadable in emergency view */
            }
          }
          offset += roVault.records.length
          hasMore = Boolean(roVault.has_more)
        } else {
          if (firstPageFallback && roVault.vault_ciphertext_b64 && roVault.vault_nonce_b64) {
            const plainBytes = await aesGcmDecryptB64(key, roVault.vault_ciphertext_b64, roVault.vault_nonce_b64)
            const parsed = JSON.parse(bytesToUtf8(plainBytes)) as VaultPlain
            decryptedEntries.push(...(parsed.entries || []).filter((e) => !e.deletedAt))
          }
          hasMore = false
        }
      }

      setEmergencyReadOnlyVault({
        username: grantKeyInfo.grantor_username,
        entries: decryptedEntries.map(toUiEntry),
      })
      setSettingsOpen(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al abrir el vault de emergencia')
    } finally {
      vkCopy.fill(0)
      if (ownPrivKey) ownPrivKey.fill(0)
      if (grantorVk) grantorVk.fill(0)
    }
  }

  if (inVault && !locked) {
    if (emergencyReadOnlyVault) {
      return (
        <>
          <Suspense fallback={null}>
            <EmergencyReadOnlyView
              grantorUsername={emergencyReadOnlyVault.username}
              entries={emergencyReadOnlyVault.entries}
              onBack={() => setEmergencyReadOnlyVault(null)}
            />
          </Suspense>
          <Toaster theme="dark" position="bottom-right" />
        </>
      )
    }

    return (
      <>
        <VaultView
          username={sessionUser}
          entries={uiEntries}
          folders={vault.folders || []}
          version={vaultVersion}
          onCreateFolder={createFolder}
          onRenameFolder={renameFolder}
          onDeleteFolder={deleteFolder}
          onMoveToFolder={moveEntriesToFolder}
          importing={importing}
          vaultKey={vaultKey}
          onLogout={() => void handleLogout()}
          onLock={lockVault}
          onSave={upsertEntry}
          onDelete={(id, perm) => void deleteEntry(id, perm)}
          onDeleteBatch={deleteEntries}
          onRestore={restoreEntry}
          onEmptyTrash={emptyTrash}
          onImportCsv={handleImportCsv}
          onExportCsv={handleExportCsv}
          onOpenSettings={() => setSettingsOpen(true)}
          onImportContacts={(contacts) => void importContactsBatch(contacts as any)}
          initialEditEntryId={new URLSearchParams(window.location.search).get('edit') || undefined}
          onImportParsedEntries={handleImportParsedEntries}
          onStartTour={() => setTourOpen(true)}
          onDeduplicate={handleDeduplicateVault}
          onEntryRestored={(restored) => {
            setVault((prev) => ({
              ...prev,
              entries: prev.entries.map((e) => (e.id === restored.id ? restored : e)),
            }))
            setVaultVersion(vaultStore.currentRevision)
          }}
        />
        <Suspense fallback={null}>
          <ImportPreviewDialog
            open={importPreviewOpen}
            onOpenChange={setImportPreviewOpen}
            parseResult={pendingImport}
            existingFolderNames={(vault.folders || []).map((f) => f.name)}
            potentialDuplicatesCount={
              pendingImport ? countPotentialDuplicates(vault.entries, pendingImport.entries) : 0
            }
            onConfirm={async (downloadBackupBefore) => {
              if (downloadBackupBefore) {
                const ok = await handleExportPersonalBackup()
                if (!ok) {
                  throw new Error('No se pudo generar la copia de seguridad previa. Importación cancelada por seguridad.')
                }
              }
              if (pendingImport) {
                await executeImport(pendingImport)
              }
            }}
          />
          <ExportModal
            open={exportModalOpen}
            onOpenChange={setExportModalOpen}
            entries={vault.entries}
            folders={vault.folders}
            username={sessionUser}
            onExportEncryptedBackup={handleExportPersonalBackup}
          />
          <SettingsPanel
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            username={sessionUser}
            isAdmin={isAdmin}
            vaultVersion={vaultVersion}
            autoLockMinutes={autoLockMinutes}
            onAutoLockChange={handleAutoLockChange}
            onExportCsv={handleExportCsv}
            entryCount={vault.entries.filter((e) => !e.deletedAt).length}
            onExportBackup={handleExportPersonalBackup}
            onExportAdminBackup={handleExportAdminBackup}
            onChangePassword={handleChangePassword}
            onRestoreBackup={handleRestoreBackup}
            onLogoutAll={() => void handleLogout(true)}
            onLogout={() => { setSettingsOpen(false); void handleLogout(); }}
            vaultKey={vaultKey}
            onViewEmergencyVault={handleViewEmergencyVault}
            onVaultReloaded={(entries, folders) => {
              setVault({ entries, folders })
              setVaultVersion(vaultStore.currentRevision)
            }}
            onWipeAllPasswords={async () => {
              let removedEntries: VaultEntry[] = []
              await mutateAndSyncVault((current) => {
                removedEntries = current.entries
                return { entries: [], folders: [] }
              })
              if (removedEntries.length > 0) {
                void cleanupRemovedAttachments(removedEntries)
              }
            }}
            onDeleteSelfAccount={async () => {
              await deleteSelfAccount()
              await clearLocalTrustedDevice().catch(() => {})
              clearCsrf()
              setSessionId(null)
              vaultStore.clear()
              clearStrengthCache()
              void clearClipboardIfOwned()
              toast.success("Cuenta eliminada correctamente")
              setInVault(false)
              setSessionUser('')
              setVault({ entries: [] })
              setVaultKey((prev) => {
                if (prev) prev.fill(0)
                return null
              })
            }}
            onImportParsedEntries={handleImportParsedEntries}
          />
          <AppTour
            open={tourOpen}
            onClose={() => setTourOpen(false)}
            onComplete={() => {
              setTourOpen(false)
              if (sessionUser) {
                localStorage.setItem('pv_tour_completed_' + sessionUser, 'true')
              }
            }}
          />
        </Suspense>
        <Toaster theme="dark" position="bottom-right" />
      </>
    )
  }

  return (
    <div className="relative flex min-h-[100dvh] w-full items-center justify-center bg-background px-3 sm:px-4 py-6 sm:py-12 overflow-y-auto">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse 60% 50% at 50% 0%, oklch(0.74 0.18 305 / 0.12), transparent 60%), radial-gradient(ellipse 40% 40% at 50% 100%, oklch(0.74 0.18 305 / 0.08), transparent 70%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 opacity-[0.025]"
        style={{
          backgroundImage:
            'linear-gradient(to right, white 1px, transparent 1px), linear-gradient(to bottom, white 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      {authMode === 'totp' && preAuthToken ? (
        <TotpStep
          preAuthToken={preAuthToken}
          onSuccess={(csrf) => void handleTotpSuccess(csrf)}
          onBack={handleTotpBack}
        />
      ) : (
        <AuthCard
          mode={authMode === 'register' ? 'register' : 'login'}
          onSubmit={authMode === 'register' ? handleRegisterSubmit : handleLoginSubmit}
          onToggleMode={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
          onChangeServer={isNative ? () => setShowServerSetup(true) : undefined}
        />
      )}

      <Toaster theme="dark" position="bottom-right" />
    </div>
  )
}
