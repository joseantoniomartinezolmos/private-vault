import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Download, Upload, LogOut, KeyRound, Clock, Activity, Database, Lock, Loader2, Trash2, User, Users, Eye, EyeOff, Search, LockKeyhole, AlertTriangle, Smartphone, RefreshCw, Image, X, ZoomIn, Shield, Fingerprint, Copy, Ticket } from 'lucide-react'
import { toast } from 'sonner'
import {
  getSecurityStatus,
  logoutAll,
  totpDisable,
  totpSetup,
  totpStatus,
  totpVerify,
  getAdminUsers,
  deleteUserAdmin,
  logoutUserAdmin,
  resetUserTotpAdmin,
  createInviteAdmin,
  listInvitesAdmin,
  revokeInviteAdmin,
  type AdminInvite,
  createUserAdmin,
  getPublicKey,
  registerStart,
  getAdminSecurityEvents,
  importAdminBackup,
  listTrustedDevices,
  revokeTrustedDevice,
  setupRecoveryKit,
  getRecoveryKitStatus,
  type TrustedDeviceOut,
  type BugReport,
  type BugReportAttachment,
  getAdminBugReports,
  deleteBugReportAdmin,
  getAdminSupportRequests,
  deleteAdminSupportRequest,
  type SupportRequest,
  isNativeRuntime,
  getApiBaseUrl,
  setCustomApiBaseUrl,
  DEFAULT_NATIVE_SERVER_URL,
} from '@/lib/api'
import {
  deriveMasterKeyBytes,
  authVerifierB64,
  randomBytes,
  wrapVaultKeyWithMasterKey,
  importAesGcmKey,
} from '@/lib/crypto'
import { vaultStore } from '@/lib/store'
import { saveOrDownloadFile } from '@/lib/saveFile'
import { copySecret } from '@/lib/clipboard'
import { generateRecoveryKit } from '@/lib/recoveryKit'
import type { VaultEntry, VaultFolder } from '@/lib/types'
import { evaluateMasterPassword, isPasswordAcceptable } from '@/lib/passwordStrength'
import { ActivityPanel } from './ActivityPanel'
import { HelpButton } from './HelpButton'
import {
  isTrustedDeviceEnabled,
  enableTrustedDevice,
  disableTrustedDevice,
  getTrustedDeviceInfo,
  clearLocalTrustedDevice,
  updateTrustedDeviceTtl,
} from '@/lib/trustedDevice'
import {
  isBiometricsAvailable,
  isBiometricsEnabled,
  registerBiometrics,
  disableBiometrics,
  getBiometricsInfo,
} from '@/lib/biometrics'

// Nuevas importaciones de análisis e importación
import { parseUniversal, stripBom, type DetectedImportFormat, type ParseResult } from '@/lib/csv'
import { TextImportDialog } from './TextImportDialog'
import { EmergencyAccessPanel } from './EmergencyAccessPanel'
import { sealVaultKeyForRecipient } from '@/lib/emergencyCrypto'

interface SettingsPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  username: string
  isAdmin?: boolean
  vaultVersion: number
  autoLockMinutes: number
  onAutoLockChange: (minutes: number) => void
  onExportCsv: () => void
  entryCount: number
  onExportBackup: () => void
  onExportAdminBackup?: () => void
  onChangePassword: (current: string, next: string) => Promise<void>
  onRestoreBackup: (file: File, masterPassword: string) => Promise<void>
  onLogoutAll: () => void
  onLogout: () => void
  vaultKey: Uint8Array | null
  onWipeAllPasswords: () => Promise<void>
  onDeleteSelfAccount: () => Promise<void>
  onImportParsedEntries?: (entries: Partial<VaultEntry>[] | ParseResult, formatName?: string) => void | Promise<void>
  onViewEmergencyVault?: (grantId: number) => void
  onVaultReloaded?: (entries: VaultEntry[], folders: VaultFolder[]) => void
}

export function SettingsPanel({
  open,
  onOpenChange,
  username,
  isAdmin = false,
  vaultVersion: _vaultVersion,
  autoLockMinutes,
  onAutoLockChange,
  onExportCsv: _onExportCsv,
  entryCount,
  onExportBackup,
  onExportAdminBackup,
  onChangePassword,
  onRestoreBackup,
  onLogoutAll,
  onLogout,
  vaultKey,
  onWipeAllPasswords,
  onDeleteSelfAccount,
  onImportParsedEntries,
  onViewEmergencyVault,
  onVaultReloaded,
}: SettingsPanelProps) {
  const [trustedEnabled, setTrustedEnabled] = useState(false)
  const [trustedSavedAt, setTrustedSavedAt] = useState<string | null>(null)
  const [trustedWarningOpen, setTrustedWarningOpen] = useState(false)
  const [localDeviceId, setLocalDeviceId] = useState<string | null>(null)
  const [trustedDevices, setTrustedDevices] = useState<TrustedDeviceOut[]>([])
  const [devicesLoading, setDevicesLoading] = useState(false)

  const fetchTrustedDevices = async () => {
    setDevicesLoading(true)
    try {
      const list = await listTrustedDevices()
      setTrustedDevices(list)
    } catch (err) {
      console.error("Error al cargar dispositivos de confianza:", err)
    } finally {
      setDevicesLoading(false)
    }
  }

  const [trustedTtlDays, setTrustedTtlDays] = useState(15)

  const handleTtlDaysChange = async (newDays: number) => {
    setTrustedTtlDays(newDays)
    if (trustedEnabled) {
      await updateTrustedDeviceTtl(newDays)
      toast.success(`Plazo de acceso rápido actualizado a ${newDays} días`)
    }
  }

  const handleConfirmEnableTrusted = async () => {
    if (!vaultKey) return
    await enableTrustedDevice(username, vaultKey, trustedTtlDays)
    setTrustedEnabled(true)
    setTrustedSavedAt(new Date().toISOString())
    const info = await getTrustedDeviceInfo()
    setLocalDeviceId(info?.deviceId ?? null)
    setTrustedWarningOpen(false)
    toast.success(`Este dispositivo ahora entrará sin pedir contraseña (hasta ${trustedTtlDays} días o hasta que lo desactives)`)
    void fetchTrustedDevices()
  }

  const handleDisableTrusted = async () => {
    await disableTrustedDevice()
    setTrustedEnabled(false)
    setTrustedSavedAt(null)
    setLocalDeviceId(null)
    toast.success('Confianza de este dispositivo desactivada')
    void fetchTrustedDevices()
  }

  const handleRevokeDevice = async (deviceId: string) => {
    try {
      await revokeTrustedDevice(deviceId)
      toast.success('Acceso del dispositivo revocado.')
      const info = await getTrustedDeviceInfo()
      if (info && info.deviceId === deviceId) {
        // desactivación local inmediata sin reenviar revoke a la API
        await clearLocalTrustedDevice()
        setTrustedEnabled(false)
        setTrustedSavedAt(null)
        setLocalDeviceId(null)
      }
      void fetchTrustedDevices()
    } catch {
      toast.error('Error al revocar el dispositivo.')
    }
  }

  // ── Biometría (Face ID / Touch ID / Windows Hello) ─────────────────────────
  const [bioAvailable, setBioAvailable] = useState<boolean>(false)
  const [bioEnabled, setBioEnabled] = useState<boolean>(false)
  const [bioDeviceName, setBioDeviceName] = useState<string>('')
  const [bioLoading, setBioLoading] = useState<boolean>(false)

  useEffect(() => {
    void (async () => {
      const avail = await isBiometricsAvailable()
      setBioAvailable(avail)
      const enabled = await isBiometricsEnabled(username)
      setBioEnabled(enabled)
      if (enabled) {
        const info = await getBiometricsInfo(username)
        if (info) setBioDeviceName(info.deviceName)
      }
    })()
  }, [username])

  const handleToggleBiometrics = async () => {
    if (bioEnabled) {
      await disableBiometrics(username)
      setBioEnabled(false)
      setBioDeviceName('')
      toast.success('Desbloqueo biométrico desactivado en este dispositivo.')
    } else {
      if (!vaultKey) {
        toast.error('La clave de la bóveda no está en memoria para vincular la biometría.')
        return
      }
      setBioLoading(true)
      const res = await registerBiometrics(username, vaultKey)
      setBioLoading(false)
      if (res.success) {
        setBioEnabled(true)
        const info = await getBiometricsInfo(username)
        if (info) setBioDeviceName(info.deviceName)
        toast.success('¡Inicio rápido biométrico activado!', {
          description: 'Ahora puedes acceder con Face ID, Touch ID, Windows Hello o la clave de tu dispositivo.',
        })
      } else {
        toast.error(res.error || 'No se pudo configurar la biometría.')
      }
    }
  }

  const [restorePw, setRestorePw] = useState("")
  const restoreInputRef = useRef<HTMLInputElement>(null)
  const [adminRestorePending, setAdminRestorePending] = useState<any | null>(null)
  const [adminRestoreConfirmText, setAdminRestoreConfirmText] = useState('')
  const [status, setStatus] = useState<{
    active_sessions: number
    vault_updated_at: string | null
  } | null>(null)
  const [currentPw, setCurrentPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [changing, setChanging] = useState(false)
  const [totpEnabled, setTotpEnabled] = useState(false)
  const [totpSetupData, setTotpSetupData] = useState<{ qr_data_url: string; secret: string } | null>(null)
  const [totpConfirmCode, setTotpConfirmCode] = useState('')
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null)
  const [totpDisableCode, setTotpDisableCode] = useState('')
  const [totpLoading, setTotpLoading] = useState(false)

  // Estados para importadores ampliados y texto libre
  const [importSource, setImportSource] = useState<
    | 'auto'
    | 'nordpass'
    | 'bitwarden'
    | 'chrome'
    | 'apple'
    | 'google'
    | 'firefox'
    | 'lastpass'
    | 'onepassword'
    | 'keepass'
    | 'protonpass'
    | 'dashlane'
    | 'freetext'
  >('auto')
  const [freeTextOpen, setFreeTextOpen] = useState(false)
  const csvFileRef = useRef<HTMLInputElement>(null)



  // Admin Dashboard States
  const [adminUsers, setAdminUsers] = useState<any[]>([])
  const [adminLoading, setAdminLoading] = useState(false)
  const [newAdminUsername, setNewAdminUsername] = useState('')
  const [newAdminPassword, setNewAdminPassword] = useState('')
  const [creatingUser, setCreatingUser] = useState(false)

  // Bug reports administrative states
  const [bugReports, setBugReports] = useState<BugReport[]>([])
  const [bugReportsLoading, setBugReportsLoading] = useState(false)
  const [lightboxImages, setLightboxImages] = useState<BugReportAttachment[] | null>(null)
  const [lightboxIdx, setLightboxIdx] = useState(0)


  const [activeTab, setActiveTab] = useState<'general' | '2fa' | 'emergency' | 'import_export' | 'activity' | 'admin' | 'vault_status'>('general')
  const [diagnostics, setDiagnostics] = useState(() => vaultStore.getDiagnostics())
  const [verifyingVault, setVerifyingVault] = useState(false)
  const [nativeServerUrl, setNativeServerUrl] = useState(() => getApiBaseUrl() || DEFAULT_NATIVE_SERVER_URL)

  const handleVerifyVaultIntegrity = async () => {
    if (!vaultKey) return
    setVerifyingVault(true)
    try {
      const cryptoKey = await importAesGcmKey(vaultKey)
      const loaded = await vaultStore.loadAll(cryptoKey)
      setDiagnostics(vaultStore.getDiagnostics())
      onVaultReloaded?.(loaded.entries, loaded.folders)
      toast.success('Comprobación de integridad completada con éxito')
    } catch {
      toast.error('Error durante la verificación del almacén')
    } finally {
      setVerifyingVault(false)
    }
  }

  const handleExportUnreadableRecords = async () => {
    const json = vaultStore.exportUnreadableRecordsJson()
    await saveOrDownloadFile(
      `private-vault-unreadable-records-${new Date().toISOString().slice(0, 10)}.json`,
      json,
      'application/json',
    )
    toast.success('Archivo de diagnóstico exportado')
  }

  const newPwStrength = newPw ? evaluateMasterPassword(newPw) : null
  const [confirmNewPw, setConfirmNewPw] = useState('')
  const [showChangePw, setShowChangePw] = useState(false)
  const [showAdminNewPw, setShowAdminNewPw] = useState(false)

  // Self-service Personal Recovery Kit state
  const [recoveryKitConfigured, setRecoveryKitConfigured] = useState(false)
  const [recoveryKitCreatedAt, setRecoveryKitCreatedAt] = useState<string | null>(null)
  const [generatingPersonalKit, setGeneratingPersonalKit] = useState(false)
  const [personalRecoveryCode, setPersonalRecoveryCode] = useState<string | null>(null)

  // Admin invites state
  const [adminInvites, setAdminInvites] = useState<AdminInvite[]>([])
  const [inviteLabel, setInviteLabel] = useState('')
  const [creatingInvite, setCreatingInvite] = useState(false)
  const [latestCreatedInviteCode, setLatestCreatedInviteCode] = useState<string | null>(null)

  // Confirmation states
  const [wipeConfirmOpen, setWipeConfirmOpen] = useState(false)
  const [deleteSelfConfirmOpen, setDeleteSelfConfirmOpen] = useState(false)
  const [deleteSelfConfirmUsername, setDeleteSelfConfirmUsername] = useState('')
  const [adminDeleteUserConfirmOpen, setAdminDeleteUserConfirmOpen] = useState(false)
  const [adminUserToDeleteData, setAdminUserToDeleteData] = useState<{ id: number; username: string } | null>(null)
  const [adminLogoutUserConfirmOpen, setAdminLogoutUserConfirmOpen] = useState(false)
  const [adminUserToLogoutData, setAdminUserToLogoutData] = useState<{ id: number; username: string } | null>(null)
  const [logoutAllConfirmOpen, setLogoutAllConfirmOpen] = useState(false)


  // Support requests administrative states
  const [supportRequests, setSupportRequests] = useState<SupportRequest[]>([])
  const [supportRequestsLoading, setSupportRequestsLoading] = useState(false)

  const loadAdminDashboard = async () => {
    setAdminLoading(true)
    setBugReportsLoading(true)
    setSupportRequestsLoading(true)

    try {
      const userData = await getAdminUsers()
      setAdminUsers(userData)
    } catch (err) {
      toast.error(`Error de administración: ${err instanceof Error ? err.message : 'No se pudo cargar la lista de usuarios'}`)
    } finally {
      setAdminLoading(false)
    }

    try {
      const reportData = await getAdminBugReports()
      setBugReports(reportData)
    } catch {
      setBugReports([])
    } finally {
      setBugReportsLoading(false)
    }

    try {
      const supportData = await getAdminSupportRequests()
      setSupportRequests(supportData)
    } catch {
      setSupportRequests([])
    } finally {
      setSupportRequestsLoading(false)
    }

    try {
      const invs = await listInvitesAdmin()
      setAdminInvites(invs)
    } catch {
      setAdminInvites([])
    }
  }

  const handleGeneratePersonalRecoveryKit = async () => {
    if (!vaultKey) {
      toast.error('Bóveda bloqueada')
      return
    }
    setGeneratingPersonalKit(true)
    const vkCopy = new Uint8Array(vaultKey)
    try {
      const kit = await generateRecoveryKit(vkCopy)
      await setupRecoveryKit({
        recovery_wrapped_vault_key_b64: kit.recoveryWrappedVaultKeyB64,
        recovery_wrapped_nonce_b64: kit.recoveryWrappedNonceB64,
        recovery_verifier_b64: kit.recoveryVerifierB64,
      })
      setPersonalRecoveryCode(kit.displayCode)
      setRecoveryKitConfigured(true)
      setRecoveryKitCreatedAt(new Date().toISOString())
      toast.success('Kit de Recuperación personal generado. ¡Guárdalo en un lugar seguro!')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al generar el kit de recuperación')
    } finally {
      vkCopy.fill(0)
      setGeneratingPersonalKit(false)
    }
  }

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault()
    setCreatingInvite(true)
    try {
      const inv = await createInviteAdmin({ label: inviteLabel.trim() || undefined, expires_hours: 72 })
      setLatestCreatedInviteCode(inv.code || null)
      setInviteLabel('')
      toast.success('Código de invitación generado (válido 72 h, un solo uso)')
      void loadAdminDashboard()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al crear invitación')
    } finally {
      setCreatingInvite(false)
    }
  }

  const handleAdminResetTotp = async (userId: number, uname: string) => {
    try {
      await resetUserTotpAdmin(userId)
      toast.success(`2FA restablecido para "${uname}"`)
      void loadAdminDashboard()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al restablecer 2FA')
    }
  }

  const handleResolveSupportRequest = async (id: number) => {
    try {
      await deleteAdminSupportRequest(id)
      setSupportRequests((prev) => prev.filter((r) => r.id !== id))
      toast.success("Solicitud de asistencia atendida correctamente")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al procesar solicitud")
    }
  }

  const handleResolveBugReport = async (id: number) => {
    try {
      await deleteBugReportAdmin(id)
      setBugReports((prev) => prev.filter((r) => r.id !== id))
      toast.success("Reporte de error marcado como solucionado")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al resolver el reporte")
    }
  }


  const handleAdminCreateUser = async (e: React.FormEvent) => {
    e.preventDefault()
    const name = newAdminUsername.trim()
    const pass = newAdminPassword.trim()
    if (!name || !pass) {
      toast.error("Rellena todos los campos")
      return
    }
    const strength = evaluateMasterPassword(pass)
    if (strength.score < 2) {
      toast.error("La contraseña es demasiado débil. Elige una contraseña más robusta para esta cuenta.")
      return
    }
    setCreatingUser(true)
    const loadToast = toast.loading("Derivando claves criptográficas locales...")
    let master: Uint8Array | null = null
    let vaultKeyBytes: Uint8Array | null = null
    try {
      const start = await registerStart(name)
      master = await deriveMasterKeyBytes(pass, start.auth_salt_b64, start.kdf_params)
      const verifier = await authVerifierB64(master)
      vaultKeyBytes = randomBytes(32)
      const wrapped = await wrapVaultKeyWithMasterKey(master, vaultKeyBytes)
      master.fill(0)
      master = null

      let sealedEmergencyVaultKeyB64: string | undefined = undefined
      try {
        const { public_key_b64 } = await getPublicKey(username)
        if (public_key_b64) {
          sealedEmergencyVaultKeyB64 = sealVaultKeyForRecipient(vaultKeyBytes, public_key_b64)
        }
      } catch {
        /* omit if admin has no keypair yet */
      }

      await createUserAdmin({
        username: name,
        auth_salt_b64: start.auth_salt_b64,
        auth_verifier_b64: verifier,
        wrapped_vault_key_b64: wrapped.wrapped_b64,
        wrapped_vault_key_nonce_b64: wrapped.nonce_b64,
        kdf_params: start.kdf_params,
        sealed_emergency_vault_key_b64: sealedEmergencyVaultKeyB64,
      })

      toast.dismiss(loadToast)
      toast.success(`Cuenta "${name}" creada correctamente`, {
        action: {
          label: 'Copiar contraseña',
          onClick: () => { void copySecret(pass).then(() => toast.success('Contraseña copiada (se limpiará en 30s)')); },
        },
        duration: 10000,
      })
      setNewAdminUsername('')
      setNewAdminPassword('')
      void loadAdminDashboard()
    } catch (err) {
      toast.dismiss(loadToast)
      toast.error(err instanceof Error ? err.message : "Error al crear cuenta")
    } finally {
      master?.fill(0)
      vaultKeyBytes?.fill(0)
      setCreatingUser(false)
    }
  }

  const handleAdminDeleteUserClick = (userId: number, name: string) => {
    setAdminUserToDeleteData({ id: userId, username: name })
    setAdminDeleteUserConfirmOpen(true)
  }

  const handleAdminDeleteUserConfirm = async () => {
    if (!adminUserToDeleteData) return
    try {
      await deleteUserAdmin(adminUserToDeleteData.id)
      toast.success(`Usuario "${adminUserToDeleteData.username}" eliminado correctamente`)
      void loadAdminDashboard()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al eliminar usuario")
    } finally {
      setAdminUserToDeleteData(null)
      setAdminDeleteUserConfirmOpen(false)
    }
  }

  const handleAdminLogoutUserClick = (userId: number, name: string) => {
    setAdminUserToLogoutData({ id: userId, username: name })
    setAdminLogoutUserConfirmOpen(true)
  }

  const handleAdminLogoutUserConfirm = async () => {
    if (!adminUserToLogoutData) return
    try {
      await logoutUserAdmin(adminUserToLogoutData.id)
      toast.success(`Sesiones del usuario "${adminUserToLogoutData.username}" revocadas`)
      void loadAdminDashboard()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al revocar sesiones")
    } finally {
      setAdminUserToLogoutData(null)
      setAdminLogoutUserConfirmOpen(false)
    }
  }

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const loadToast = toast.loading("Procesando archivo...")
    try {
      const text = await file.text()
      const trimmed = stripBom(text).trim()
      const formatMap: Record<string, DetectedImportFormat> = {
        auto: 'unknown',
        nordpass: 'nordpass',
        bitwarden: trimmed.startsWith('{') ? 'bitwarden-json' : 'bitwarden-csv',
        chrome: 'google',
        google: 'google',
        apple: 'apple',
        firefox: 'firefox',
        lastpass: 'lastpass',
        onepassword: 'onepassword',
        keepass: 'keepass',
        protonpass: 'protonpass',
        dashlane: 'dashlane',
      }
      const forced = formatMap[importSource] || 'unknown'
      const parsed = parseUniversal(text, forced)

      if (parsed.entries.length === 0) {
        toast.dismiss(loadToast)
        toast.error("No se encontraron credenciales válidas en el archivo.")
        return
      }

      toast.dismiss(loadToast)
      if (onImportParsedEntries) {
        await onImportParsedEntries(parsed, parsed.report.format)
      }
    } catch (err) {
      toast.dismiss(loadToast)
      toast.error(err instanceof Error ? err.message : "Error al importar el archivo")
      console.error(err)
    } finally {
      e.target.value = ""
    }
  }

  useEffect(() => {
    if (!open) return
    void isTrustedDeviceEnabled().then(setTrustedEnabled)
    void getTrustedDeviceInfo().then((info) => {
      setTrustedSavedAt(info?.savedAt ?? null)
      setLocalDeviceId(info?.deviceId ?? null)
      if (info?.ttlDays) setTrustedTtlDays(info.ttlDays)
    })
    void getSecurityStatus()
      .then((s) => setStatus({ active_sessions: s.active_sessions, vault_updated_at: s.vault_updated_at }))
      .catch(() => setStatus(null))
    void totpStatus()
      .then((s) => setTotpEnabled(s.totp_enabled))
      .catch(() => setTotpEnabled(false))
    void getRecoveryKitStatus()
      .then((rk) => {
        setRecoveryKitConfigured(rk.configured)
        setRecoveryKitCreatedAt(rk.created_at)
      })
      .catch(() => {})
    void fetchTrustedDevices()

    if (activeTab === 'admin' && isAdmin) {
      void loadAdminDashboard()
    }
    if (activeTab === 'vault_status') {
      setDiagnostics(vaultStore.getDiagnostics())
    }
  }, [open, activeTab, isAdmin])

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!currentPw) {
      toast.error('Introduce tu contraseña maestra actual')
      return
    }
    if (!isPasswordAcceptable(newPw, true)) {
      toast.error('La nueva contraseña maestra debe tener al menos 10 caracteres y ser robusta')
      return
    }
    if (newPw !== confirmNewPw) {
      toast.error('La confirmación de la nueva contraseña no coincide')
      return
    }
    setChanging(true)
    const loadToast = toast.loading('Modificando contraseña...')
    try {
      await onChangePassword(currentPw, newPw)
      await clearLocalTrustedDevice().catch(() => {})
      setTrustedEnabled(false)
      toast.dismiss(loadToast)
      toast.success('Contraseña maestra actualizada (otras sesiones y dispositivos de confianza revocados)')
      setCurrentPw('')
      setNewPw('')
      setConfirmNewPw('')
    } catch (err) {
      toast.dismiss(loadToast)
      toast.error(err instanceof Error ? err.message : 'Error al cambiar contraseña')
    } finally {
      setChanging(false)
    }
  }

  const handleLogoutAllConfirm = async () => {
    try {
      await logoutAll()
      toast.success("Sesiones revocadas")
      onLogoutAll()
    } catch {
      toast.error("Error al cerrar sesiones")
    } finally {
      setLogoutAllConfirmOpen(false)
    }
  }

  const handleWipeAllConfirm = async () => {
    try {
      await onWipeAllPasswords()
      setWipeConfirmOpen(false)
      toast.success("Todas las contraseñas han sido vaciadas con éxito")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al vaciar contraseñas")
    }
  }

  const handleDeleteSelfConfirm = async () => {
    try {
      await onDeleteSelfAccount()
      setDeleteSelfConfirmOpen(false)
      setDeleteSelfConfirmUsername('')
      toast.success("Tu cuenta ha sido eliminada permanentemente")
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al eliminar la cuenta")
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="h-[95dvh] md:h-[700px] w-[calc(100vw-1rem)] md:w-[calc(100vw-2rem)] sm:max-w-[1200px] bg-card dialog-glass rounded-lg flex flex-col p-0 overflow-hidden pt-safe pb-safe">
        
        {/* Header */}
        <div className="px-4 py-3 md:px-6 md:py-5 border-b border-border/40 shrink-0">
          <DialogTitle className="text-lg md:text-xl font-bold gradient-text">Ajustes del Vault</DialogTitle>
          <DialogDescription className="text-[10px] md:text-xs text-muted-foreground mt-0.5">
            Configuración general de seguridad, métodos de doble factor y panel administrativo.
          </DialogDescription>
        </div>

        {/* Outer Layout Split */}
        <div className="flex flex-col md:flex-row flex-1 overflow-hidden min-h-0">
          
          {/* Navigation left column (Desktop only) */}
          <div className="hidden md:flex md:flex-col w-56 shrink-0 border-r border-border/40 p-4 space-y-1 bg-card/25">
            {[
              { id: 'general', label: 'Seguridad General', icon: Clock },
              { id: '2fa', label: 'Doble Factor (2FA)', icon: Lock },
              { id: 'emergency', label: 'Acceso de Emergencia', icon: Shield },
              { id: 'import_export', label: 'Copias de Seguridad', icon: Download },
              { id: 'activity', label: 'Registro de Actividad', icon: Activity },
              { id: 'vault_status', label: 'Estado del Vault', icon: Shield },
              ...(isAdmin ? [{ id: 'admin', label: 'Administración', icon: Database }] : []),
            ].map((tab) => {
              const Icon = tab.icon
              const isActive = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  id={`tour-settings-tab-${tab.id}`}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold rounded-lg text-left transition-all ${
                    isActive
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground hover:bg-accent/40"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {tab.label}
                </button>
              )
            })}
          </div>

          {/* Right/Content area */}
          <div className="flex-1 flex flex-col min-h-0">
            {/* Mobile Tab Selector — Modern scrollable pill bar */}
            <div className="block md:hidden shrink-0 border-b border-border/40 bg-card/20">
              <div className="flex flex-row flex-nowrap overflow-x-auto scrollbar-none px-3 py-2.5 gap-1.5">
                {[
                  { id: 'general', label: 'General', icon: Clock },
                  { id: '2fa', label: '2FA', icon: Lock },
                  { id: 'emergency', label: 'Emergencia', icon: Shield },
                  { id: 'import_export', label: 'Copias', icon: Download },
                  { id: 'activity', label: 'Actividad', icon: Activity },
                  { id: 'vault_status', label: 'Estado', icon: Shield },
                  ...(isAdmin ? [{ id: 'admin', label: 'Admin', icon: Database }] : []),
                ].map((tab) => {
                  const Icon = tab.icon
                  const isActive = activeTab === tab.id
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id as any)}
                      className={`no-min-h cat-pill flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all shrink-0 ${
                        isActive
                          ? 'cat-pill-active'
                          : 'border-border/50 text-muted-foreground hover:border-primary/30 hover:text-foreground bg-card/30'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      {tab.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Viewport content based on activeTab (scrollable) */}
            <div className="flex-1 overflow-y-auto p-3 md:p-6 min-h-0 bg-background/10">
            
            {activeTab === 'general' && (
              <div className="space-y-6 max-w-xl animate-fade-in">
                

                {/* Session status info cards */}
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground/80 mb-3 flex items-center gap-1.5">
                    <Activity className="h-4 w-4" />
                    <span>Estado de la Sesión</span>
                    <HelpButton
                      title="Estado de la Sesión"
                      description="🔍 Información de actividad de la sesión.\n\nControla cuántos navegadores o dispositivos tienen una sesión iniciada con tu cuenta y verifica cuándo se sincronizó el almacén por última vez."
                    />
                  </h3>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="rounded-lg border border-border/50 bg-card/30 p-4">
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">Sesiones Activas</div>
                      <span className="text-xl font-bold font-mono text-foreground">{status?.active_sessions ?? '—'}</span>
                    </div>
                    <div className="rounded-lg border border-border/50 bg-card/30 p-4">
                      <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">Última Sincronización</div>
                      <span className="text-xs font-mono text-foreground leading-tight block pt-1">
                        {status?.vault_updated_at ? new Date(status.vault_updated_at).toLocaleString() : '—'}
                      </span>
                    </div>
                  </div>

                  {/* Gestión de Sesiones */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                    <Button
                      onClick={onLogout}
                      variant="outline"
                      className="h-10 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 w-full"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Cerrar sesión en este dispositivo
                    </Button>
                    <Button
                      onClick={() => setLogoutAllConfirmOpen(true)}
                      variant="destructive"
                      className="h-10 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 w-full"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Cerrar sesión en todos los dispositivos
                    </Button>
                  </div>
                </div>

                {/* Auto-lock Settings */}
                <div className="border-t border-border/40 pt-5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground/80 mb-3 flex items-center gap-1.5">
                    <Clock className="h-4 w-4" />
                    <span>Configuración de Auto-bloqueo</span>
                    <HelpButton
                      title="Configuración de Auto-bloqueo"
                      description="⏱️ Cierre de sesión automático por inactividad.\n\nSi no se detecta actividad del ratón o teclado durante el tiempo configurado, la aplicación bloqueará la pantalla y borrará las claves criptográficas de la memoria para proteger tus datos."
                    />
                  </h3>
                  <Label htmlFor="autolock" className="text-xs text-muted-foreground block mb-1">
                    Fijar minutos de inactividad antes de bloquear el panel
                  </Label>
                  <select
                    id="autolock"
                    value={autoLockMinutes}
                    onChange={(e) => onAutoLockChange(Number(e.target.value))}
                    className="select-premium"
                  >
                    <option value={5}>5 minutos</option>
                    <option value={10}>10 minutos</option>
                    <option value={15}>15 minutos</option>
                    <option value={30}>30 minutos</option>
                    <option value={60}>60 minutos</option>
                  </select>
                </div>

                {isNativeRuntime() && (
                  <div className="border-t border-border/40 pt-5 space-y-2.5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground/80 flex items-center gap-1.5">
                      <Database className="h-4 w-4" />
                      <span>Servidor Backend (App Nativa)</span>
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Dirección HTTPS del servidor Private Vault al que se conecta esta app de escritorio o móvil.
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <Input
                        value={nativeServerUrl}
                        onChange={(e) => setNativeServerUrl(e.target.value)}
                        placeholder={DEFAULT_NATIVE_SERVER_URL}
                        className="h-9 bg-input/40 font-mono text-xs flex-1"
                      />
                      <Button
                        type="button"
                        size="sm"
                        className="h-9 text-xs"
                        onClick={() => {
                          try {
                            const saved = setCustomApiBaseUrl(nativeServerUrl)
                            setNativeServerUrl(saved)
                            toast.success('URL del servidor guardada')
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : 'URL no válida')
                          }
                        }}
                      >
                        Guardar URL
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-9 text-xs"
                        onClick={() => {
                          const reset = setCustomApiBaseUrl(null)
                          setNativeServerUrl(reset)
                          toast.info('URL restaurada al servidor por defecto')
                        }}
                      >
                        Restablecer
                      </Button>
                    </div>
                  </div>
                )}

                {/* Master Password Form */}
                <div className="border-t border-border/40 pt-5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground/80 mb-3 flex items-center gap-1.5">
                    <KeyRound className="h-4 w-4" />
                    <span>Modificar Contraseña Maestra</span>
                    <HelpButton
                      title="Modificar Contraseña Maestra"
                      description="🔐 Modifica la contraseña maestra de acceso.\n\nAl cambiarla, el navegador volverá a cifrar tu almacén local con la nueva contraseña maestra.\n\n⚠️ Importante: Si olvidas esta contraseña no podrás recuperar tus datos."
                    />
                  </h3>
                  <form onSubmit={handleChangePassword} className="space-y-3">
                    <Input
                      type={showChangePw ? 'text' : 'password'}
                      placeholder="Contraseña maestra actual"
                      value={currentPw}
                      onChange={(e) => setCurrentPw(e.target.value)}
                      autoComplete="current-password"
                      className="rounded-lg h-10 bg-input/40"
                    />
                    <div className="relative">
                      <Input
                        type={showChangePw ? 'text' : 'password'}
                        placeholder="Nueva contraseña maestra (mín. 10 caracteres robustos)"
                        value={newPw}
                        onChange={(e) => setNewPw(e.target.value)}
                        autoComplete="new-password"
                        className="rounded-lg h-10 bg-input/40 font-mono tracking-widest pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowChangePw((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground no-min-h p-1"
                        title={showChangePw ? 'Ocultar' : 'Mostrar'}
                      >
                        {showChangePw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <Input
                      type={showChangePw ? 'text' : 'password'}
                      placeholder="Confirmar nueva contraseña maestra"
                      value={confirmNewPw}
                      onChange={(e) => setConfirmNewPw(e.target.value)}
                      autoComplete="new-password"
                      className="rounded-lg h-10 bg-input/40 font-mono tracking-widest"
                    />
                    {newPwStrength && (
                      <p className="text-[11px] text-muted-foreground">
                        Fortaleza:{" "}
                        <span className={newPwStrength.level === "strong" ? "text-primary" : newPwStrength.level === "good" ? "text-foreground" : "text-destructive"}>
                          {newPwStrength.label}
                        </span>
                      </p>
                    )}
                    <Button type="submit" className="w-full h-10 rounded-lg" disabled={changing}>
                      {changing ? 'Actualizando…' : 'Actualizar contraseña maestra'}
                    </Button>
                  </form>
                </div>

                {/* Personal 24-Char Recovery Kit (Zero-Knowledge Self-Service) */}
                <div className="border-t border-border/40 pt-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground/80 flex items-center gap-1.5">
                      <Shield className="h-4 w-4 text-primary" />
                      <span>Kit de Recuperación Personal (24 caracteres)</span>
                    </h3>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${recoveryKitConfigured ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'}`}>
                      {recoveryKitConfigured ? 'Configurado' : 'Sin configurar'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Genera un código de emergencia de 24 caracteres de un solo uso para recuperar tu bóveda sin perder tus contraseñas si alguna vez olvidas tu contraseña maestra. Guárdalo en papel o en un lugar seguro fuera del dispositivo.
                    {recoveryKitCreatedAt && (
                      <span className="block mt-1 text-[11px] text-muted-foreground/75">
                        Último kit creado el {new Date(recoveryKitCreatedAt).toLocaleString('es-ES')}.
                      </span>
                    )}
                  </p>
                  {personalRecoveryCode && (
                    <div className="rounded-xl border border-primary/40 bg-primary/10 p-3.5 space-y-2">
                      <p className="text-[11px] font-semibold text-primary">
                        Anota este código ahora (no volverá a mostrarse):
                      </p>
                      <div className="flex items-center justify-between gap-2 bg-background/70 rounded-lg px-3 py-2 border border-border/50">
                        <code className="font-mono text-xs sm:text-sm font-bold tracking-wider text-foreground break-all">
                          {personalRecoveryCode}
                        </code>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void copySecret(personalRecoveryCode).then(() => toast.success('Código copiado (se limpiará en 30s)'))}
                          className="shrink-0 h-8 text-xs"
                        >
                          <Copy className="h-3.5 w-3.5 mr-1" /> Copiar
                        </Button>
                      </div>
                    </div>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    disabled={generatingPersonalKit || !vaultKey}
                    onClick={() => void handleGeneratePersonalRecoveryKit()}
                    className="w-full h-10 rounded-lg"
                  >
                    {generatingPersonalKit
                      ? 'Generando kit…'
                      : recoveryKitConfigured
                      ? 'Regenerar código de recuperación (sustituye el anterior)'
                      : 'Generar mi código de recuperación de 24 caracteres'}
                  </Button>
                </div>

                {/* Inicio Rápido con Biometría (Face ID / Touch ID / Windows Hello) */}
                <div className="border-t border-border/40 pt-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground/80 flex items-center gap-1.5">
                      <Fingerprint className="h-4 w-4 text-primary" />
                      <span>Inicio Rápido con Biometría / Clave del Dispositivo</span>
                      <HelpButton
                        title="Inicio Rápido con Biometría / Clave del Dispositivo"
                        description="⚡ Accede a tu bóveda al instante mediante Face ID, Touch ID, huella dactilar de Android o Windows Hello.\n\n🛡️ ¿Cómo funciona de forma segura?\n- Utiliza la API WebAuthn de plataforma (autenticador local del dispositivo).\n- La clave de tu almacén se guarda cifrada localmente con AES-256-GCM y una clave no exportable que solo se libera cuando tu rostro, huella o PIN de pantalla es verificado por el sistema operativo.\n- Ni tu contraseña maestra ni tus claves se envían a ningún servidor.\n- Puedes desactivarlo en cualquier momento con un solo toque."
                      />
                    </h3>
                  </div>

                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Permite desbloquear tu bóveda al instante usando los sensores de seguridad de tu teléfono u ordenador (Face ID en iPhone/iPad, Touch ID en Mac, lector de huellas en Android o Windows Hello).
                  </p>

                  <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-3 shadow-sm">
                    <div className="flex items-center justify-between gap-4">
                      <div className="space-y-1 flex-1 min-w-0">
                        <div className="text-xs font-bold text-foreground flex items-center gap-2">
                          <span>{bioEnabled ? 'Desbloqueo biométrico activo' : 'Desbloqueo biométrico desactivado'}</span>
                          {bioEnabled && (
                            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-semibold">
                              Vinculado
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {bioEnabled
                            ? bioDeviceName
                              ? `Configurado para ${bioDeviceName}`
                              : 'Listo para usar al abrir la aplicación o desbloquear el almacén.'
                            : bioAvailable
                            ? 'Compatible con los sensores biométricos de este equipo.'
                            : 'No se detectó un sensor biométrico en este navegador (requiere HTTPS o localhost y un dispositivo con Face ID/Touch ID/Windows Hello).'}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={bioLoading || (!bioAvailable && !bioEnabled)}
                        onClick={handleToggleBiometrics}
                        className={`no-min-h w-12 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 disabled:opacity-50 ${bioEnabled ? 'bg-primary' : 'bg-zinc-700'}`}
                      >
                        <div className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${bioEnabled ? 'translate-x-6' : 'translate-x-0.5'}`} />
                      </button>
                    </div>

                    {bioLoading && (
                      <div className="flex items-center gap-2 pt-2 text-xs text-primary font-medium">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Esperando verificación biométrica en tu dispositivo...</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Confiar en este Dispositivo */}
                <div className="border-t border-border/40 pt-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground/80 flex items-center gap-1.5">
                      <LockKeyhole className="h-4 w-4 text-primary" />
                      <span>Confiar en este Dispositivo</span>
                      <HelpButton
                        title="Confiar en este Dispositivo"
                        description="🔓 Permite iniciar sesión en este dispositivo sin pedir la contraseña maestra.\n\n- Funcionamiento: La clave del almacén se guarda cifrada localmente en IndexedDB usando una clave de envoltura generada en el navegador con la bandera 'extractable: false'.\n- ⚠️ Seguridad: Actívalo solo en dispositivos de uso personal. Cualquier persona con acceso físico al dispositivo podría abrir la caja fuerte."
                      />
                    </h3>
                  </div>
                  
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Permite entrar en este dispositivo concreto sin escribir la contraseña maestra, durante los días que tú elijas.
                  </p>

                  {/* Tarjeta unificada de configuración de dispositivo de confianza */}
                  <div className="rounded-xl border border-border/50 bg-card/40 p-4 space-y-4 shadow-sm">
                    {/* Fila 1: Switch ON/OFF */}
                    <div className="flex items-center justify-between gap-4 pb-3 border-b border-border/30">
                      <div className="space-y-0.5 flex-1 min-w-0">
                        <div className="text-xs font-bold text-foreground">
                          {trustedEnabled ? `Activado en este dispositivo` : 'Acceso rápido desactivado'}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {trustedEnabled && trustedSavedAt
                            ? `Activado el ${new Date(trustedSavedAt).toLocaleString()}`
                            : 'Se solicitará la contraseña maestra al iniciar sesión.'}
                        </div>
                      </div>
                      <div
                        onClick={() => (trustedEnabled ? handleDisableTrusted() : setTrustedWarningOpen(true))}
                        className={`w-12 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 ${trustedEnabled ? 'bg-primary' : 'bg-zinc-700'}`}
                      >
                        <div className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${trustedEnabled ? 'translate-x-6' : 'translate-x-0.5'}`} />
                      </div>
                    </div>

                    {/* Fila 2: Duración / Días de acceso rápido */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <div className="space-y-0.5 flex-1 min-w-0 pr-2">
                        <label htmlFor="trusted-ttl-select" className="text-xs font-semibold text-foreground block">
                          Días de acceso rápido sin contraseña
                        </label>
                        <span className="text-[11px] text-muted-foreground block">
                          Transcurridos estos días, se volverá a solicitar la contraseña maestra.
                        </span>
                      </div>
                      <select
                        id="trusted-ttl-select"
                        value={trustedTtlDays}
                        onChange={(e) => void handleTtlDaysChange(Number(e.target.value))}
                        className="text-xs font-semibold px-3 py-2 rounded-lg border border-border/60 bg-zinc-900/90 text-foreground cursor-pointer shrink-0 w-full sm:w-56 focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        <option value={1}>1 día</option>
                        <option value={3}>3 días</option>
                        <option value={7}>7 días (1 semana)</option>
                        <option value={15}>15 días (Por defecto)</option>
                        <option value={30}>30 días (1 mes)</option>
                        <option value={60}>60 días (2 meses)</option>
                        <option value={90}>90 días (3 meses)</option>
                      </select>
                    </div>
                  </div>

                  {/* Lista de Dispositivos Autorizados */}
                  <div className="mt-4 space-y-2.5">
                    <div className="text-xs font-semibold text-muted-foreground/80 flex items-center gap-1.5">
                      <Database className="h-3.5 w-3.5" />
                      <span>Dispositivos Autorizados con Acceso Rápido</span>
                      <HelpButton
                        title="Dispositivos Autorizados"
                        description="💻 Lista de navegadores y sistemas operativos con auto-desbloqueo habilitado.\n\nPuedes revocar el acceso de cualquier dispositivo en cualquier momento. Al hacerlo, dicho dispositivo no podrá volver a auto-desbloquearse."
                      />
                    </div>
                    
                    {devicesLoading ? (
                      <div className="flex items-center justify-center py-4 text-xs text-muted-foreground gap-2">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        Cargando dispositivos...
                      </div>
                    ) : trustedDevices.length === 0 ? (
                      <div className="text-xs text-muted-foreground/50 italic p-3 text-center border border-dashed border-border/40 rounded-lg bg-card/10">
                        No hay ningún dispositivo autorizado actualmente.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {trustedDevices.map((d) => (
                          <div key={d.id} className="flex items-center justify-between rounded-lg border border-border/40 bg-card/20 p-3 text-xs">
                            <div className="space-y-0.5 text-left">
                              <div className="font-semibold text-foreground flex items-center gap-1.5">
                                <span>{d.os} ({d.browser})</span>
                                {localDeviceId && d.device_id === localDeviceId && (
                                  <span className="text-[9px] bg-primary/20 text-primary px-1.5 py-0.5 rounded font-mono font-normal">
                                    Este dispositivo
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-muted-foreground">
                                IP: {d.ip_address || "Desconocida"} · Acceso: {new Date(d.last_used_at).toLocaleString()}
                              </div>
                            </div>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-8 text-destructive hover:text-destructive hover:bg-destructive/10 rounded-md text-[11px]"
                              onClick={() => void handleRevokeDevice(d.device_id)}
                            >
                              Revocar
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <AlertDialog open={trustedWarningOpen} onOpenChange={setTrustedWarningOpen}>
                  <AlertDialogContent className="dialog-glass border border-amber-500/40 text-foreground max-h-[90dvh] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
                    <AlertDialogHeader>
                      <AlertDialogTitle className="text-amber-400 font-bold flex items-center gap-2">
                        🔓 ¿Confiar en este dispositivo?
                      </AlertDialogTitle>
                      <AlertDialogDescription asChild>
                        <div className="text-muted-foreground text-xs leading-relaxed space-y-3 text-left">
                          <div>
                            <strong className="text-foreground">🛡️ ¿Cómo funciona exactamente el Acceso Rápido?</strong>
                            <p className="mt-1">
                              Al activar la confianza en este dispositivo, la clave de descifrado de tu bóveda se guarda protegida localmente en el almacenamiento seguro de tu navegador (IndexedDB) cifrada con una clave de envoltura de 256 bits no exportable.
                              Esto te permite entrar y desbloquear Private Vault al instante sin necesidad de teclear tu contraseña maestra cada vez que abras la aplicación en este equipo.
                            </p>
                          </div>
                          <div>
                            <strong className="text-foreground">⏱️ Plazo de validez configurado ({trustedTtlDays} días):</strong>
                            <p className="mt-1">
                              Has seleccionado un periodo de <span className="text-primary font-bold">{trustedTtlDays} días</span> de validez. Durante este tiempo no se te solicitará la clave maestra. Transcurridos los {trustedTtlDays} días (o si tu sesión de usuario expira), volverá a pedirse la clave por seguridad.
                              Puedes ajustar este plazo (1, 3, 7, 15, 30, 60 o 90 días) en cualquier momento desde esta misma pantalla y el cambio se guardará de forma permanente.
                            </p>
                          </div>
                          <div>
                            <strong className="text-foreground">💻 Registro y revocación remota en tu servidor:</strong>
                            <p className="mt-1">
                              Este dispositivo quedará registrado en tu servidor NAS con un identificador único. Si pierdes el dispositivo o deseas cancelar su acceso, podrás revocar la autorización en cualquier momento desde la lista de "Dispositivos Autorizados".
                            </p>
                          </div>
                          <div>
                            <strong className="text-foreground">⚠️ Advertencias de seguridad:</strong>
                            <ul className="mt-1 space-y-1.5 list-disc pl-4">
                              <li>Cualquier persona con acceso físico a este dispositivo desbloqueado podrá abrir la aplicación durante los {trustedTtlDays} días configurados sin conocer tu contraseña maestra.</li>
                              <li>La protección de tus datos en este modo depende de la seguridad de tu sistema operativo (PIN, clave de Windows/macOS, TouchID/FaceID o biometría).</li>
                              <li>Puedes desactivar esta función al instante usando el interruptor superior.</li>
                            </ul>
                          </div>
                          <p className="text-amber-400/90 font-medium bg-amber-500/10 p-2.5 rounded-lg border border-amber-500/20">
                            💡 Recomendación: Activa este acceso rápido solo en tu equipo o móvil de uso personal protegido por bloqueo de pantalla. Nunca lo utilices en dispositivos compartidos o públicos.
                          </p>
                        </div>
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="rounded-lg">Cancelar</AlertDialogCancel>
                      <AlertDialogAction onClick={handleConfirmEnableTrusted} className="bg-amber-600 hover:bg-amber-500 text-white rounded-lg">
                        Entiendo los riesgos, activar
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                {/* Wipe all secrets button */}
                <div className="border-t border-border/40 pt-5 space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-red-400 mb-1 flex items-center gap-1.5">
                    <Trash2 className="h-4 w-4 text-red-400" /> Operaciones Destructivas
                  </h3>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Estas acciones borrarán credenciales o tu cuenta. Ten extrema precaución.
                  </p>
                  
                  <div className="flex flex-col gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="h-10 text-red-400 border-red-500/20 hover:bg-red-500/10 hover:text-red-400 rounded-lg justify-start"
                      onClick={() => setWipeConfirmOpen(true)}
                    >
                      Vaciar todas mis contraseñas ({entryCount})
                    </Button>

                    {!isAdmin && (
                      <Button
                        type="button"
                        variant="destructive"
                        className="h-10 rounded-lg justify-start"
                        onClick={() => {
                          setDeleteSelfConfirmUsername('')
                          setDeleteSelfConfirmOpen(true)
                        }}
                      >
                        Eliminar mi cuenta definitivamente
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === '2fa' && (
              <div className="space-y-6 max-w-xl animate-fade-in">
                <div>
                  <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground/80 mb-2 flex items-center gap-1.5">
                    <Lock className="h-4 w-4" />
                    <span>Doble Factor (TOTP)</span>
                    <HelpButton
                      title="Autenticación de Doble Factor"
                      description="🛡️ Añade un código temporal de un solo uso (TOTP) al iniciar sesión.\n\n- Activación: Escanea el código QR con una aplicación de autenticación (como Aegis, Google Authenticator o Bitwarden) e introduce el código de verificación de 6 dígitos.\n- Códigos de respaldo: Permiten acceder a tu cuenta si pierdes el dispositivo con la aplicación 2FA."
                    />
                  </h3>
                  <p className="text-xs text-muted-foreground mb-3">
                    Añade un nivel extra de protección a tu cuenta solicitando un token digital de autenticación para iniciar sesión.
                  </p>
                  
                  {/* Aviso obligatorio solicitado por el usuario */}
                  <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-3 text-[11px] text-sky-200 flex gap-2 items-start mb-4">
                    <Shield className="h-4 w-4 text-sky-400 shrink-0 mt-0.5" />
                    <p className="leading-relaxed font-medium">
                      ⚠️ <strong>Aviso importante:</strong> Antes de realizar la activación o modificación del Doble Factor (2FA), consulta previamente con el Administrador (<strong>Admin</strong>).
                    </p>
                  </div>
                </div>

                {backupCodes ? (
                  <div className="space-y-3 rounded-lg border border-primary/40 bg-primary/5 p-4">
                    <p className="text-xs font-semibold text-foreground">Códigos de recuperación de emergencia (Guárdalos en un lugar seguro)</p>
                    <ul className="grid grid-cols-2 gap-1.5 font-mono text-xs text-foreground bg-background/50 p-3 rounded-lg border border-border/30">
                      {backupCodes.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                    <p className="text-[10px] text-muted-foreground leading-relaxed">
                      Escribe o guarda estos códigos en formato físico. Te permitirán acceder en caso de perder el dispositivo 2FA. No se volverán a mostrar.
                    </p>
                    <Button size="sm" className="w-full rounded-lg" onClick={() => setBackupCodes(null)}>
                      Entendido, los he copiado
                    </Button>
                  </div>
                ) : totpSetupData ? (
                  <div className="space-y-3 p-4 border border-border/40 rounded-lg bg-card/10">
                    <img src={totpSetupData.qr_data_url} alt="QR 2FA" className="mx-auto w-44 rounded-lg border border-border/60 bg-white p-2" />
                    <p className="text-[10px] text-muted-foreground text-center">
                      Escanea el código QR con tu app de autenticación (Google Authenticator, Aegis, 1Password).
                      <br />
                      Clave secreta manual: <span className="font-mono text-foreground font-semibold">{totpSetupData.secret}</span>
                    </p>
                    <Input
                      placeholder="Código de verificación de 6 dígitos"
                      value={totpConfirmCode}
                      onChange={(e) => setTotpConfirmCode(e.target.value.replace(/\D/g, ''))}
                      inputMode="numeric"
                      maxLength={6}
                      className="rounded-lg h-10 text-center font-mono tracking-widest"
                    />
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        className="flex-1 rounded-lg"
                        onClick={() => {
                          setTotpSetupData(null)
                          setTotpConfirmCode('')
                        }}
                      >
                        Cancelar
                      </Button>
                      <Button
                        className="flex-1 rounded-lg"
                        disabled={totpLoading || totpConfirmCode.length < 6}
                        onClick={() => {
                          setTotpLoading(true)
                          void totpVerify(totpConfirmCode)
                            .then((r) => {
                              setBackupCodes(r.backup_codes)
                              setTotpEnabled(true)
                              setTotpSetupData(null)
                              setTotpConfirmCode('')
                              toast.success('Doble factor activado correctamente')
                            })
                            .catch((e) =>
                              toast.error(e instanceof Error ? e.message : 'Código incorrecto'),
                            )
                            .finally(() => setTotpLoading(false))
                        }}
                      >
                        Verificar y activar
                      </Button>
                    </div>
                  </div>
                ) : totpEnabled ? (
                  <div className="space-y-3 rounded-lg border border-border/40 p-4 bg-card/20">
                    <p className="text-xs text-primary font-bold flex items-center gap-1.5">✓ Autenticación 2FA Activada</p>
                    <p className="text-[11px] text-muted-foreground">Si deseas desactivarla introduce un código TOTP válido.</p>
                    <Input
                      placeholder="Introduce código TOTP de 6 dígitos"
                      value={totpDisableCode}
                      onChange={(e) => setTotpDisableCode(e.target.value.replace(/\D/g, ''))}
                      inputMode="numeric"
                      maxLength={6}
                      className="rounded-lg h-10 font-mono text-center tracking-widest"
                    />
                    <Button
                      variant="outline"
                      className="w-full text-destructive hover:bg-destructive/10 hover:text-destructive rounded-lg h-10"
                      disabled={totpLoading || totpDisableCode.length < 6}
                      onClick={() => {
                        setTotpLoading(true)
                        void totpDisable(totpDisableCode)
                          .then(() => {
                            setTotpEnabled(false)
                            setTotpDisableCode('')
                            toast.success('Autenticación de doble factor desactivada')
                          })
                          .catch((e) => toast.error(e instanceof Error ? e.message : 'Error'))
                          .finally(() => setTotpLoading(false))
                      }}
                    >
                      Desactivar autenticación de doble factor
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="outline"
                    className="w-full h-11 rounded-lg"
                    disabled={totpLoading}
                    onClick={() => {
                      setTotpLoading(true)
                      void totpSetup()
                        .then(setTotpSetupData)
                        .catch((e) => toast.error(e instanceof Error ? e.message : 'Error'))
                        .finally(() => setTotpLoading(false))
                    }}
                  >
                    Configurar doble factor (2FA)
                  </Button>
                )}
              </div>
            )}

                        {activeTab === 'emergency' && (
              <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6">
                <EmergencyAccessPanel
                  vaultKey={vaultKey}
                  isAdmin={isAdmin}
                  onViewEmergencyVault={onViewEmergencyVault || (() => {})}
                />
              </div>
            )}

{activeTab === 'import_export' && (
              <div className="space-y-6 max-w-xl animate-fade-in">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground/80 mb-2 flex items-center gap-1.5">
                    <Download className="h-4 w-4" />
                    <span>Backup Completo Cifrado</span>
                    <HelpButton
                      title="Copias de Seguridad Cifradas"
                      description="💾 Crea y restaura copias de seguridad locales.\n\n- Exportar: Descarga un archivo JSON cifrado con tu contraseña maestra actual, seguro para almacenar en cualquier sitio.\n- Restaurar: Carga una copia de seguridad JSON previa e introduce la contraseña maestra correspondiente para descifrarla."
                    />
                  </h3>
                  <p className="text-xs text-muted-foreground mb-4">
                    Permite descargar una base de datos local encriptada con tus claves maestras, para su posterior restauración.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="rounded-lg border border-border/50 bg-card/30 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <span>Exportar mi Almacén Personal Cifrado</span>
                        <HelpButton
                          title="Exportar Almacén Cifrado"
                          description="🔐 Exporta tu cofre personal en un archivo cifrado.\n\nGenera un archivo JSON protegido mediante tu contraseña maestra actual. Nadie podrá leer su contenido a menos que posea tu contraseña."
                        />
                      </h4>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-normal">
                      Descarga un archivo JSON encriptado de forma segura con tu clave maestra actual. Puedes importarlo en cualquier momento.
                    </p>
                    <Button onClick={onExportBackup} className="w-full rounded-lg">
                      <Download className="h-4 w-4 mr-2" /> Exportar almacén personal
                    </Button>
                  </div>

                  <div className="rounded-lg border border-border/50 bg-card/30 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <Download className="h-4 w-4 text-primary" />
                        <span>Exportar Credenciales a Otros Gestores (Sin pérdidas)</span>
                        <HelpButton
                          title="Exportación Universal de Credenciales"
                          description="📤 Exporta tus contraseñas, notas y tarjetas a formatos estándar:\n\n- Bitwarden JSON (Recomendado, sin pérdidas con notas, tarjetas, carpetas)\n- NordPass CSV (24 columnas nativas)\n- Apple Passwords CSV\n- Google Chrome CSV\n- Texto plano (.txt)"
                        />
                      </h4>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-normal">
                      Permite migrar tus datos a Bitwarden, NordPass, Apple Passwords o Google Chrome con previsualización en vivo e informe de compatibilidad.
                    </p>
                    <Button
                      variant="outline"
                      onClick={_onExportCsv}
                      className="w-full rounded-lg border-border/70 hover:bg-accent/40"
                    >
                      <Download className="h-4 w-4 mr-2" /> Exportar a Bitwarden, NordPass, Apple o Google
                    </Button>
                  </div>

                  {isAdmin && onExportAdminBackup && (
                    <div className="rounded-lg border border-border/50 bg-card/30 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-semibold text-primary flex items-center gap-1.5">
                          <span>Exportar Todos los Usuarios / Base de Datos Cifrada (Admin)</span>
                          <HelpButton
                            title="Exportación Global Administrativa"
                            description="👑 Copia de seguridad completa del servidor.\n\nDescarga un respaldo JSON que contiene todas las cuentas registradas y sus respectivas bóvedas cifradas."
                          />
                        </h4>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-normal">
                        Descarga un backup completo en formato JSON de todas las cuentas y vaults cifrados del servidor.
                      </p>
                      <Button onClick={onExportAdminBackup} className="w-full rounded-lg bg-primary/20 text-primary border border-primary/30 hover:bg-primary/30">
                        <Download className="h-4 w-4 mr-2" /> Exportar Base de Datos Administrativa
                      </Button>
                    </div>
                  )}

                  <div className="rounded-lg border border-border/50 bg-card/30 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <span>Restaurar Backup Cifrado</span>
                        <HelpButton
                          title="Restauración de Respaldo Cifrado"
                          description="🔑 Restablece un punto de restauración previo.\n\nDebes escribir la contraseña maestra exacta que tenías cuando creaste la copia para descifrar y cargar el archivo JSON."
                        />
                      </h4>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-normal">
                      Introduce la contraseña maestra exacta con la que se cifró el archivo backup para poder descifrarlo e importarlo.
                    </p>
                    <div className="space-y-3">
                      <input
                        ref={restoreInputRef}
                        type="file"
                        accept="application/json,.json"
                        className="hidden"
                        onChange={(e) => {
                          const inputEl = e.currentTarget
                          const f = inputEl.files?.[0]
                          if (!f) return

                          if (isAdmin) {
                            const reader = new FileReader()
                            reader.onload = () => {
                              try {
                                const parsed = JSON.parse(reader.result as string)
                                if (parsed && parsed.is_admin_backup) {
                                  setAdminRestorePending(parsed)
                                  inputEl.value = ""
                                  return
                                }
                              } catch {
                                /* no es un backup admin, sigue el flujo normal de backup personal */
                              }
                              if (!restorePw) {
                                toast.error("Introduce la contraseña maestra del backup antes de restaurar.")
                                inputEl.value = ""
                                return
                              }
                              void onRestoreBackup(f, restorePw).then(() => setRestorePw("")).catch((err) =>
                                toast.error(err instanceof Error ? err.message : "Error al restaurar"),
                              )
                              inputEl.value = ""
                            }
                            reader.readAsText(f)
                            return
                          }

                          if (!restorePw) {
                            toast.error("Introduce la contraseña maestra del backup antes de restaurar.")
                            inputEl.value = ""
                            return
                          }
                          void onRestoreBackup(f, restorePw).then(() => setRestorePw("")).catch((err) =>
                            toast.error(err instanceof Error ? err.message : "Error al restaurar"),
                          )
                          inputEl.value = ""
                        }}
                      />
                      <Input
                        type="password"
                        placeholder="Contraseña maestra del backup"
                        value={restorePw}
                        onChange={(e) => setRestorePw(e.target.value)}
                        autoComplete="current-password"
                        className="rounded-lg h-10 bg-input/40"
                      />
                      <Button
                        variant="outline"
                        className="w-full rounded-lg"
                        onClick={() => restoreInputRef.current?.click()}
                      >
                        <Upload className="h-4 w-4 mr-2" /> Seleccionar y restaurar backup
                      </Button>
                    </div>
                  </div>

                  {/* NUEVA SECCIÓN DE IMPORTACIÓN DE CREDENCIALES */}
                  <div className="rounded-lg border border-border/50 bg-card/30 p-4 space-y-4 pt-5 border-t border-border/40">
                    <h4 className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <Upload className="h-4 w-4 text-primary" />
                      <span>Importar Credenciales desde otros Gestores</span>
                      <HelpButton
                        title="Importación desde Gestores Externos"
                        description="📥 Trae tus credenciales desde Bitwarden, NordPass, Chrome, Safari o mediante análisis inteligente de texto libre."
                      />
                    </h4>

                    {/* Aviso de seguridad fijo */}
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-[11px] text-amber-300/90 flex gap-2 items-start">
                      <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">
                        Los archivos que vas a importar contienen tus contraseñas sin cifrar. Tras importarlas a Private Vault, elimina esos archivos de tu dispositivo (papelera + vaciar papelera) para no dejarlos expuestos.
                      </p>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <label htmlFor="import-source-select" className="text-[10px] uppercase font-bold text-muted-foreground block mb-1">
                          Importar desde:
                        </label>
                        <select
                          id="import-source-select"
                          value={importSource}
                          onChange={(e) => setImportSource(e.target.value as any)}
                          className="select-premium"
                        >
                          <option value="auto">Detección automática (.csv / Bitwarden .json)</option>
                          <option value="nordpass">NordPass (.csv)</option>
                          <option value="bitwarden">Bitwarden (.csv / .json)</option>
                          <option value="apple">Apple Passwords (iPhone/Mac .csv)</option>
                          <option value="google">Google Chrome / Edge / Android (.csv)</option>
                          <option value="firefox">Firefox (.csv)</option>
                          <option value="lastpass">LastPass (.csv)</option>
                          <option value="onepassword">1Password (.csv)</option>
                          <option value="keepass">KeePass / KeePassXC (.csv)</option>
                          <option value="protonpass">Proton Pass (.csv)</option>
                          <option value="dashlane">Dashlane (.csv)</option>
                          <option value="freetext">Texto libre / pegar manual</option>
                        </select>
                      </div>

                      {/* Texto de ayuda contextual */}
                      <p className="text-[10px] text-muted-foreground/80 leading-normal italic px-1">
                        {importSource === 'auto' && 'Detecta automáticamente el formato entre NordPass, Bitwarden, Apple, Google, Firefox, LastPass, 1Password, KeePassXC, Proton Pass y Dashlane.'}
                        {importSource === 'apple' && 'En tu iPhone: Ajustes → Apps → Contraseñas → ⋯ → Exportar contraseñas. En Mac: app Contraseñas → Archivo → Exportar.'}
                        {importSource === 'google' && 'En Chrome, Edge o Android: Ajustes → Contraseñas → Configuración → Exportar contraseñas.'}
                        {importSource === 'firefox' && 'En Firefox: about:logins → ⋯ → Exportar inicios de sesión.'}
                        {importSource === 'lastpass' && 'En LastPass: Vault → Configuración avanzada → Exportar → Archivo CSV.'}
                        {importSource === 'onepassword' && 'En 1Password: Archivo → Exportar → formato CSV.'}
                        {importSource === 'keepass' && 'En KeePassXC: Base de datos → Exportar → Archivo CSV.'}
                        {importSource === 'protonpass' && 'En Proton Pass: Ajustes → Exportar → Archivo CSV.'}
                        {importSource === 'dashlane' && 'En Dashlane: Mi cuenta → Exportar datos → CSV sin cifrar.'}
                        {importSource === 'chrome' && 'En Chrome: chrome://settings/passwords → ⋯ → Exportar contraseñas.'}
                        {importSource === 'bitwarden' && 'En Bitwarden: Herramientas → Exportar datos del cofre → formato .csv o .json (sin cifrar).'}
                        {importSource === 'nordpass' && 'En NordPass: Ajustes → Exportar → formato .csv.'}
                        {importSource === 'freetext' && 'Pega un texto desordenado (de notas o correos) y el analizador detectará usuarios, servicios y claves.'}
                      </p>

                      <input
                        ref={csvFileRef}
                        type="file"
                        accept=".csv,.json,text/csv,application/json"
                        className="hidden"
                        onChange={handleImportFileChange}
                      />

                      {importSource === 'freetext' ? (
                        <Button
                          type="button"
                          className="w-full rounded-lg h-10 mt-2 font-semibold text-xs"
                          onClick={() => setFreeTextOpen(true)}
                        >
                          <Smartphone className="h-4 w-4 mr-2" />
                          Abrir importador de texto libre
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="outline"
                          className="w-full rounded-lg h-10 mt-2 font-semibold text-xs"
                          onClick={() => csvFileRef.current?.click()}
                        >
                          <Upload className="h-4 w-4 mr-2" />
                          Seleccionar y cargar archivo CSV / JSON
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'activity' && (
              <div className="animate-fade-in">
                <ActivityPanel />
              </div>
            )}

            {activeTab === 'vault_status' && (
              <div className="space-y-6 animate-fade-in">
                <div className="flex items-center justify-between border-b border-border/30 pb-3">
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground/80 flex items-center gap-1.5">
                      <Shield className="h-4 w-4 text-emerald-400" />
                      <span>Estado e Integridad del Vault</span>
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">Diagnóstico y verificación criptográfica de registros v2.</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={verifyingVault}
                    onClick={handleVerifyVaultIntegrity}
                    className="gap-2 text-xs"
                  >
                    {verifyingVault ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                    Verificar descifrado ahora
                  </Button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-xl border border-border/40 bg-card/40 p-4">
                    <div className="text-xs text-muted-foreground">Registros totales</div>
                    <div className="text-2xl font-bold mt-1">{diagnostics.totalRecords}</div>
                  </div>
                  <div className="rounded-xl border border-border/40 bg-card/40 p-4">
                    <div className="text-xs text-muted-foreground">Entradas válidas</div>
                    <div className="text-2xl font-bold text-primary mt-1">{diagnostics.validEntries}</div>
                  </div>
                  <div className="rounded-xl border border-border/40 bg-card/40 p-4">
                    <div className="text-xs text-muted-foreground">Carpetas</div>
                    <div className="text-2xl font-bold text-blue-400 mt-1">{diagnostics.validFolders}</div>
                  </div>
                  <div className={`rounded-xl border p-4 ${diagnostics.unreadableCount > 0 ? 'border-amber-500/40 bg-amber-500/10' : 'border-emerald-500/30 bg-emerald-500/10'}`}>
                    <div className="text-xs text-muted-foreground">Registros ilegibles</div>
                    <div className={`text-2xl font-bold mt-1 ${diagnostics.unreadableCount > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                      {diagnostics.unreadableCount}
                    </div>
                  </div>
                </div>

                {diagnostics.unreadableCount > 0 ? (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
                    <div className="flex items-center gap-2 text-amber-400 font-semibold text-sm">
                      <AlertTriangle className="h-4 w-4" />
                      <span>Se detectaron registros que no se pueden descifrar</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Estos registros están aislados de forma segura para no bloquear el funcionamiento del resto del vault. Ningún dato ha sido eliminado ni sobrescrito. Puedes exportar los datos cifrados en bruto para que el soporte técnico los analice.
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={handleExportUnreadableRecords}
                      className="gap-2 text-xs border-amber-500/40 text-amber-300 hover:bg-amber-500/20"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Exportar registros ilegibles (JSON cifrado)
                    </Button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex items-center gap-3">
                    <Shield className="h-5 w-5 text-emerald-400 shrink-0" />
                    <div className="text-xs text-emerald-300/90 leading-relaxed">
                      Todos los registros en tu almacén han sido verificados criptográficamente y se descifran con éxito mediante AES-256-GCM y AAD por registro.
                    </div>
                  </div>
                )}

                <div className="text-xs text-muted-foreground flex flex-col gap-1 border-t border-border/20 pt-3">
                  <div>Revisión del almacén (servidor): <span className="font-mono text-foreground">{vaultStore.currentRevision}</span></div>
                  <div>Última comprobación completa: <span className="text-foreground">{diagnostics.lastVerificationTime ? new Date(diagnostics.lastVerificationTime).toLocaleString() : 'En el inicio de sesión'}</span></div>
                </div>
              </div>
            )}

            {activeTab === 'admin' && (
              <div className="space-y-6 animate-fade-in">
                
                {/* Title */}
                <div className="flex items-center justify-between border-b border-border/30 pb-3">
                  <div>
                    <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground/80 flex items-center gap-1.5">
                      <Database className="h-4 w-4" />
                      <span>Panel de Control Administrativo</span>
                      <HelpButton
                        title="Administración del Sistema"
                        description="👑 Panel de control para administradores de la aplicación.\n\n- Gestión de usuarios: Registrar nuevas cuentas y eliminar perfiles existentes.\n- Control de sesion: Ver la actividad y forzar el cierre de sesión remoto de otros usuarios."
                      />
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">Control global de cuentas del sistema y sesiones activas.</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={async () => {
                      try {
                        const events = await getAdminSecurityEvents()
                        const headers = ["ID", "Usuario", "Evento", "IP", "Resultado", "Fecha"]
                        const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`
                        const rows = events.map(e => [e.id, esc(e.username), esc(e.event_type), esc(e.ip_address || ''), e.success ? "Éxito" : "Fallo", esc(e.created_at)])
                        const csv = "\uFEFF" + [headers.join(","), ...rows.map(r => r.join(","))].join("\n")
                        await saveOrDownloadFile(
                          `registro_actividad_admin_${new Date().toISOString().slice(0,10)}.csv`,
                          csv,
                          'text/csv;charset=utf-8',
                        )
                        toast.success("Registro completo exportado a CSV")
                      } catch {
                        toast.error("Error al exportar eventos")
                      }
                    }} className="rounded-lg h-8 text-xs">
                      <Download className="h-3.5 w-3.5 mr-1.5" /> Exportar Registro CSV
                    </Button>
                    <Button size="sm" onClick={() => void loadAdminDashboard()} disabled={adminLoading} className="rounded-lg h-8">
                      {adminLoading ? 'Actualizando...' : 'Recargar'}
                    </Button>
                  </div>
                </div>

                {/* USERS STATS & SYNC BANNER */}
                <div className="flex items-center justify-between bg-primary/10 border border-primary/20 p-3 rounded-lg">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-primary" />
                    <span className="text-xs font-bold text-foreground">
                      Cuentas Registradas en el Servidor (Móviles / PC): <span className="text-primary text-sm font-extrabold">{adminUsers.length} usuarios</span>
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void loadAdminDashboard()}
                    disabled={adminLoading}
                    className="h-8 text-[11px] rounded-md flex items-center gap-1.5 border-primary/40 text-primary hover:bg-primary/20 font-bold"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${adminLoading ? 'animate-spin' : ''}`} />
                    Actualizar Lista
                  </Button>
                </div>

                {/* CREATE USER FORM SECTION */}
                <div className="rounded-lg border border-border/60 bg-card/30 p-4 space-y-4">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-primary">Crear Nueva Cuenta de Usuario</h4>
                  <form onSubmit={handleAdminCreateUser} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div className="space-y-1">
                      <Label htmlFor="admin-username" className="text-[10px] uppercase font-semibold text-muted-foreground">Nombre de Usuario</Label>
                      <Input
                        id="admin-username"
                        placeholder="ej. usuario"
                        value={newAdminUsername}
                        onChange={(e) => setNewAdminUsername(e.target.value)}
                        className="rounded-lg h-10 bg-input/40"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="admin-password" className="text-[10px] uppercase font-semibold text-muted-foreground">Contraseña Maestra</Label>
                      <div className="relative">
                        <Input
                          id="admin-password"
                          type={showAdminNewPw ? 'text' : 'password'}
                          placeholder="Contraseña maestra"
                          value={newAdminPassword}
                          onChange={(e) => setNewAdminPassword(e.target.value)}
                          className="rounded-lg h-10 bg-input/40 pr-10"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminNewPw((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground no-min-h p-1"
                        >
                          {showAdminNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      {newAdminPassword && (
                        <p className="text-[10px] text-muted-foreground mt-1">
                          Fortaleza:{" "}
                          <span className={evaluateMasterPassword(newAdminPassword).score >= 2 ? "text-emerald-400 font-bold" : "text-destructive font-bold"}>
                            {evaluateMasterPassword(newAdminPassword).label}
                          </span>
                        </p>
                      )}
                    </div>
                    <Button type="submit" disabled={creatingUser} className="h-10 rounded-lg">
                      {creatingUser ? "Creando..." : "Crear Cuenta"}
                    </Button>
                  </form>
                </div>

                {/* INVITE CODES SECTION (FAMILY & FRIENDS) */}
                <div className="rounded-lg border border-border/60 bg-card/30 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                      <Ticket className="h-4 w-4" />
                      <span>Códigos de Invitación (Familia y Amigos)</span>
                    </h4>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Si configuras <code className="font-mono">PV_REGISTRATION_MODE=invite</code> en tu servidor, tus familiares y amigos pueden crear su propia cuenta Zero-Knowledge con uno de estos códigos de un solo uso (caducan en 72 h).
                  </p>
                  <form onSubmit={handleCreateInvite} className="flex flex-col sm:flex-row gap-2">
                    <Input
                      placeholder="Etiqueta opcional (ej. Hermano, Mamá, Juan...)"
                      value={inviteLabel}
                      onChange={(e) => setInviteLabel(e.target.value)}
                      className="rounded-lg h-9 bg-input/40 text-xs flex-1"
                    />
                    <Button type="submit" size="sm" disabled={creatingInvite} className="h-9 rounded-lg text-xs shrink-0">
                      {creatingInvite ? 'Generando…' : 'Generar invitación'}
                    </Button>
                  </form>
                  {latestCreatedInviteCode && (
                    <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 flex items-center justify-between gap-2">
                      <div className="text-xs">
                        <span className="text-emerald-300 font-semibold block">Nuevo código (compártelo de forma privada):</span>
                        <code className="font-mono font-bold text-foreground tracking-wider">{latestCreatedInviteCode}</code>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void copySecret(latestCreatedInviteCode).then(() => toast.success('Código copiado'))}
                        className="h-8 text-xs shrink-0"
                      >
                        <Copy className="h-3.5 w-3.5 mr-1" /> Copiar
                      </Button>
                    </div>
                  )}
                  {adminInvites.length > 0 && (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {adminInvites.slice(0, 10).map((inv) => (
                        <div key={inv.id} className="flex items-center justify-between gap-2 text-[11px] rounded border border-border/40 bg-background/30 px-2.5 py-1.5">
                          <div className="truncate">
                            <span className="font-mono font-semibold text-foreground">{inv.code_prefix}</span>
                            {inv.label && <span className="ml-2 text-muted-foreground">({inv.label})</span>}
                            {inv.used_by_username ? (
                              <span className="ml-2 text-emerald-400">Usado por {inv.used_by_username}</span>
                            ) : (
                              <span className="ml-2 text-amber-400">Pendiente</span>
                            )}
                          </div>
                          {!inv.used_by_username && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={async () => {
                                try {
                                  await revokeInviteAdmin(inv.id)
                                  setAdminInvites((prev) => prev.filter((x) => x.id !== inv.id))
                                  toast.success('Invitación revocada')
                                } catch {
                                  toast.error('Error al revocar invitación')
                                }
                              }}
                              className="h-6 px-2 text-[10px] text-destructive hover:text-destructive no-min-h"
                            >
                              Revocar
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* USERS LIST TABLE */}
                {adminLoading && adminUsers.length === 0 ? (
                  <div className="flex items-center justify-center p-12">
                    <Loader2 className="h-6 w-6 animate-spin text-primary" />
                  </div>
                ) : adminUsers.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border/50 p-8 text-center text-muted-foreground text-xs bg-card/10">
                    No se encontraron usuarios en la base de datos.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border/40 bg-card/20">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-card border-b border-border/40 font-semibold text-muted-foreground">
                          <th className="p-3 w-12">ID</th>
                          <th className="p-3">Usuario</th>
                          <th className="p-3">Estado</th>
                          <th className="p-3">Fecha Registro</th>
                          <th className="p-3 text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {adminUsers.map((u: any) => (
                          <tr key={u.id} className="border-b border-border/30 last:border-b-0 hover:bg-card/40 transition-colors">
                            <td className="p-3 font-mono text-muted-foreground">#{u.id}</td>
                            <td className="p-3">
                              <div className="font-bold text-foreground flex items-center gap-1.5">
                                <span>{u.username}</span>
                                {u.is_admin && (
                                  <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-primary/20 text-primary">
                                    ADMIN
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-muted-foreground">
                                {u.records_count ?? 0} registros · {u.active_sessions ?? 0} sesiones
                              </div>
                            </td>
                            <td className="p-3">
                              <div className="flex flex-wrap gap-1">
                                <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${u.totp_enabled ? 'bg-emerald-500/15 text-emerald-400' : 'bg-muted text-muted-foreground'}`}>
                                  {u.totp_enabled ? '2FA ON' : '2FA OFF'}
                                </span>
                                {u.recovery_kit_configured && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-primary/15 text-primary">
                                    Kit OK
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="p-3 text-[11px] text-muted-foreground">
                              {u.created_at ? new Date(u.created_at).toLocaleString('es-ES') : 'Desconocida'}
                            </td>
                            <td className="p-3 text-right">
                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                {u.totp_enabled && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    type="button"
                                    onClick={() => void handleAdminResetTotp(u.id, u.username)}
                                    className="h-8 text-[11px] rounded-md"
                                  >
                                    Reset 2FA
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="outline"
                                  type="button"
                                  onClick={() => handleAdminLogoutUserClick(u.id, u.username)}
                                  className="h-8 text-[11px] rounded-md"
                                >
                                  Cerrar Sesión
                                </Button>
                                {u.username !== username && (
                                  <Button
                                    size="sm"
                                    variant="destructive"
                                    type="button"
                                    onClick={() => handleAdminDeleteUserClick(u.id, u.username)}
                                    className="h-8 text-[11px] rounded-md"
                                  >
                                    Eliminar
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                
                {/* SOLICITUDES DE ASISTENCIA Y OLVIDO DE CONTRASEÑA */}
                <div className="mt-8 pt-8 border-t border-border/40 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-extrabold uppercase tracking-wider text-primary flex items-center gap-2">
                      <LockKeyhole className="h-4 w-4 shrink-0 text-primary" />
                      <span>Solicitudes de Asistencia y Olvido de Contraseña</span>
                      {supportRequests.length > 0 && (
                        <span className="bg-primary/20 text-primary border border-primary/40 text-[10px] px-2 py-0.5 rounded-full font-bold">
                          {supportRequests.length} pendientes
                        </span>
                      )}
                    </h4>
                    <Button
                      size="sm"
                      variant="outline"
                      type="button"
                      onClick={() => void loadAdminDashboard()}
                      disabled={supportRequestsLoading}
                      className="h-8 text-[11px] rounded-md flex items-center gap-1"
                    >
                      <RefreshCw className={`h-3 w-3 ${supportRequestsLoading ? 'animate-spin' : ''}`} />
                      Actualizar
                    </Button>
                  </div>

                  {supportRequestsLoading && supportRequests.length === 0 ? (
                    <div className="flex items-center justify-center p-8">
                      <Loader2 className="h-6 w-6 animate-spin text-primary" />
                    </div>
                  ) : supportRequests.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border/50 p-6 text-center text-muted-foreground text-xs bg-card/10">
                      No hay ninguna solicitud de asistencia pendiente.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-border/40 bg-card/20">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-card border-b border-border/40 font-semibold text-muted-foreground text-left">
                            <th className="p-3 w-16">ID</th>
                            <th className="p-3 w-32">Usuario</th>
                            <th className="p-3 w-40">Tipo</th>
                            <th className="p-3">Mensaje / Detalle</th>
                            <th className="p-3 w-36">Fecha</th>
                            <th className="p-3 w-28 text-right">Acción</th>
                          </tr>
                        </thead>
                        <tbody>
                          {supportRequests.map((req) => (
                            <tr key={req.id} className="border-b border-border/30 last:border-b-0 hover:bg-card/40 transition-colors align-top">
                              <td className="p-3 font-mono text-[10px] text-muted-foreground">#{req.id}</td>
                              <td className="p-3 font-bold text-foreground">{req.username}</td>
                              <td className="p-3 font-semibold text-primary">{req.request_type}</td>
                              <td className="p-3 text-muted-foreground max-w-md whitespace-pre-wrap">{req.message}</td>
                              <td className="p-3 text-muted-foreground/80 text-[11px]">{new Date(req.created_at).toLocaleString('es-ES')}</td>
                              <td className="p-3 text-right">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  type="button"
                                  onClick={() => void handleResolveSupportRequest(req.id)}
                                  className="h-7 text-[10px] rounded hover:bg-primary/20 hover:text-primary"
                                >
                                  Marcar Atendido
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                {/* REPORTES DE ERROR (ADMIN) */}
                <div className="mt-8 pt-8 border-t border-border/40 space-y-4">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-extrabold uppercase tracking-wider text-amber-500 flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                      <span>Reportes de Error de los Usuarios</span>
                    </h4>
                    <Button
                      size="sm"
                      variant="outline"
                      type="button"
                      onClick={() => void loadAdminDashboard()}
                      disabled={adminLoading || bugReportsLoading}
                      className="h-8 text-[11px] rounded-md flex items-center gap-1"
                    >
                      <RefreshCw className={`h-3 w-3 ${adminLoading || bugReportsLoading ? 'animate-spin' : ''}`} />
                      Actualizar
                    </Button>
                  </div>

                  {bugReportsLoading && bugReports.length === 0 ? (
                    <div className="flex items-center justify-center p-12">
                      <Loader2 className="h-6 w-6 animate-spin text-primary" />
                    </div>
                  ) : bugReports.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border/50 p-8 text-center text-muted-foreground text-xs bg-card/10">
                      No hay ningún reporte de error registrado.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-border/40 bg-card/20">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead>
                          <tr className="bg-card border-b border-border/40 font-semibold text-muted-foreground text-left">
                            <th className="p-3 w-16">ID</th>
                            <th className="p-3 w-28">Usuario</th>
                            <th className="p-3 w-48">Título</th>
                            <th className="p-3">Descripción</th>
                            <th className="p-3 w-36">Fecha</th>
                            <th className="p-3 w-24 text-right">Acciones</th>
                          </tr>
                        </thead>
                        <tbody>
                          {bugReports.map((report) => (
                            <tr key={report.id} className="border-b border-border/30 last:border-b-0 hover:bg-card/40 transition-colors align-top">
                              <td className="p-3 font-mono text-[10px] text-muted-foreground">#{report.id}</td>
                              <td className="p-3 font-semibold text-foreground/80">{report.username}</td>
                              <td className="p-3 font-bold text-amber-400/90">{report.title}</td>
                              <td className="p-3 text-muted-foreground max-w-md">
                                <div className="whitespace-pre-wrap leading-relaxed break-words">{report.description}</div>
                                {report.attachments && report.attachments.length > 0 && (
                                  <div className="mt-2 flex flex-wrap gap-1.5">
                                    {report.attachments.map((att, i) => (
                                      <button
                                        key={i}
                                        type="button"
                                        onClick={() => { setLightboxImages(report.attachments!); setLightboxIdx(i); }}
                                        className="relative group w-12 h-12 rounded overflow-hidden border border-border/60 hover:border-primary/50 transition-all"
                                        title={att.filename}
                                      >
                                        <img src={att.data_b64} alt={att.filename} className="w-full h-full object-cover" />
                                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                                          <ZoomIn className="h-4 w-4 text-white" />
                                        </div>
                                      </button>
                                    ))}
                                    <span className="text-[10px] text-muted-foreground/60 self-center ml-1">{report.attachments.length} adjunto{report.attachments.length > 1 ? 's' : ''}</span>
                                  </div>
                                )}
                              </td>
                              <td className="p-3 font-mono text-[10px] text-muted-foreground/75">
                                {new Date(report.created_at).toLocaleDateString([], { day: '2-digit', month: '2-digit', year: 'numeric' })}{' '}
                                {new Date(report.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                              </td>
                              <td className="p-3 text-right">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  type="button"
                                  onClick={() => void handleResolveBugReport(report.id)}
                                  className="h-8 text-[11px] rounded-md border-emerald-500/20 text-emerald-400 hover:bg-emerald-500/10 hover:text-emerald-300 font-semibold"
                                >
                                  Resolver
                                </Button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

          </div>
        </div>
      </div>

      {/* Footer controls */}
      <div className="flex items-center justify-end gap-3 px-4 py-3 md:px-6 md:py-4 border-t border-border/40 bg-card/30 shrink-0">
        <Button onClick={() => onOpenChange(false)} className="rounded-lg px-6 h-10">
          Cerrar panel
        </Button>
      </div>

      {/* Lightbox for bug report attachments */}
      {lightboxImages && lightboxImages.length > 0 && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm animate-fade-in"
          onClick={() => setLightboxImages(null)}
        >
          <div className="relative max-w-5xl w-full flex flex-col items-center gap-4 px-4" onClick={(e) => e.stopPropagation()}>
            {/* Close */}
            <button
              type="button"
              onClick={() => setLightboxImages(null)}
              className="absolute top-0 right-4 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors z-10"
            >
              <X className="h-5 w-5" />
            </button>
            {/* Main image */}
            <img
              src={lightboxImages[lightboxIdx].data_b64}
              alt={lightboxImages[lightboxIdx].filename}
              className="max-h-[70vh] max-w-full rounded-xl shadow-2xl object-contain border border-border/40"
            />
            <div className="text-xs text-white/70 font-mono">{lightboxImages[lightboxIdx].filename}</div>
            {/* Thumbnails nav */}
            {lightboxImages.length > 1 && (
              <div className="flex gap-2 mt-2">
                {lightboxImages.map((att, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setLightboxIdx(i)}
                    className={`w-14 h-14 rounded-lg overflow-hidden border-2 transition-all ${i === lightboxIdx ? 'border-primary' : 'border-border/40 opacity-60 hover:opacity-100'}`}
                  >
                    <img src={att.data_b64} alt={att.filename} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </DialogContent>

      {/* ── ALERT DIALOGS & OVERLAYS ── */}

      {/* 1. Wipe All Passwords Confirmation */}
      <AlertDialog open={wipeConfirmOpen} onOpenChange={setWipeConfirmOpen}>
        <AlertDialogContent className="dialog-glass border border-border/40 text-foreground max-h-[90dvh] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-red-400 font-bold flex items-center gap-2">
              <Trash2 className="h-5 w-5" />
              <span>¿Vaciar tu caja fuerte por completo?</span>
            </AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground text-xs leading-relaxed">
              Esta operación eliminará <strong>permanentemente</strong> todas tus contraseñas, notas, tarjetas, identidades e imágenes guardadas de la cuenta de <strong>{username}</strong>. Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-4">
            <AlertDialogCancel className="rounded-lg">Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleWipeAllConfirm} className="bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-lg">
              Sí, vaciar todo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 2. Delete Self Account Confirmation with Username Verification */}
      <AlertDialog open={deleteSelfConfirmOpen} onOpenChange={setDeleteSelfConfirmOpen}>
        <AlertDialogContent className="dialog-glass border border-border/40 text-foreground max-h-[90dvh] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-red-400 font-bold">
              ¿Eliminar tu cuenta definitivamente?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground text-xs leading-relaxed">
              ¡ADVERTENCIA! Esta acción es irreversible. Se eliminará tu cuenta de usuario <strong>{username}</strong>, así como todos tus secretos y archivos adjuntos del servidor de forma permanente.
              <br /><br />
              Para continuar, escribe tu nombre de usuario exacto (<strong>{username}</strong>) a continuación:
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="my-3 px-1">
            <Input
              value={deleteSelfConfirmUsername}
              onChange={(e) => setDeleteSelfConfirmUsername(e.target.value)}
              placeholder={username}
              className="rounded-lg bg-input/40 h-10 font-bold text-center"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-lg" onClick={() => setDeleteSelfConfirmUsername('')}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteSelfConfirmUsername !== username}
              onClick={handleDeleteSelfConfirm}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-lg disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Eliminar cuenta permanentemente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 3. Admin Delete User Confirmation */}
      <AlertDialog open={adminDeleteUserConfirmOpen} onOpenChange={setAdminDeleteUserConfirmOpen}>
        <AlertDialogContent className="dialog-glass border border-border/40 text-foreground max-h-[90dvh] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-red-400 font-bold">
              ¿Eliminar usuario "{adminUserToDeleteData?.username}"?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground text-xs leading-relaxed">
              ¿Seguro que deseas eliminar permanentemente la cuenta del usuario <strong>{adminUserToDeleteData?.username}</strong>? Se borrarán todos sus secretos y archivos adjuntos de la base de datos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-4">
            <AlertDialogCancel className="rounded-lg" onClick={() => setAdminUserToDeleteData(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleAdminDeleteUserConfirm} className="bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-lg">
              Confirmar Eliminación
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 4. Admin Logout User Confirmation */}
      <AlertDialog open={adminLogoutUserConfirmOpen} onOpenChange={setAdminLogoutUserConfirmOpen}>
        <AlertDialogContent className="dialog-glass border border-border/40 text-foreground max-h-[90dvh] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground font-bold">
              ¿Cerrar todas las sesiones de "{adminUserToLogoutData?.username}"?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground text-xs leading-relaxed">
              Esto revocará inmediatamente todas las cookies de sesión del usuario <strong>{adminUserToLogoutData?.username}</strong> en todos sus dispositivos, forzándolo a iniciar sesión de nuevo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-4">
            <AlertDialogCancel className="rounded-lg" onClick={() => setAdminUserToLogoutData(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleAdminLogoutUserConfirm} className="rounded-lg">
              Cerrar Sesiones
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 5. Logout All Own Sessions Confirmation */}
      <AlertDialog open={logoutAllConfirmOpen} onOpenChange={setLogoutAllConfirmOpen}>
        <AlertDialogContent className="dialog-glass border border-border/40 text-foreground max-h-[90dvh] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground font-bold">
              ¿Cerrar todas tus sesiones en otros dispositivos?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground text-xs leading-relaxed">
              Esta acción cerrará de forma inmediata todas tus otras sesiones activas de Private Vault. Tu sesión actual también podría ser invalidada y tendrás que volver a loguearte.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-4">
            <AlertDialogCancel className="rounded-lg">Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleLogoutAllConfirm} className="rounded-lg">
              Cerrar Sesiones
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 5.5. Admin Backup Restore Confirmation */}
      <AlertDialog open={!!adminRestorePending} onOpenChange={(o) => { if (!o) { setAdminRestorePending(null); setAdminRestoreConfirmText('') } }}>
        <AlertDialogContent className="dialog-glass border border-destructive/40 text-foreground max-h-[90dvh] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-red-400 font-bold flex items-center gap-2">
              <Trash2 className="h-5 w-5" />
              ¿Restaurar TODA la base de datos?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground text-xs leading-relaxed">
              Esto <strong>borrará permanentemente</strong> todas las cuentas, vaults y archivos adjuntos actuales
              de TODOS los usuarios ({adminUsers.length} cuentas detectadas ahora mismo) y los sustituirá por el
              contenido de este archivo. Esta acción no se puede deshacer.
              <br /><br />
              Para confirmar, escribe <strong>RESTAURAR TODO</strong> a continuación:
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="my-3 px-1">
            <Input
              value={adminRestoreConfirmText}
              onChange={(e) => setAdminRestoreConfirmText(e.target.value)}
              placeholder="RESTAURAR TODO"
              className="rounded-lg bg-input/40 h-10 font-bold text-center"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-lg" onClick={() => { setAdminRestorePending(null); setAdminRestoreConfirmText('') }}>
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={adminRestoreConfirmText !== 'RESTAURAR TODO'}
              onClick={async () => {
                try {
                  await importAdminBackup(adminRestorePending)
                  toast.success('Base de datos restaurada correctamente')
                  window.location.reload()
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Error al restaurar')
                } finally {
                  setAdminRestorePending(null)
                  setAdminRestoreConfirmText('')
                }
              }}
              className="bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-lg disabled:opacity-50"
            >
              Restaurar y borrar todo lo actual
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      
      <TextImportDialog
        open={freeTextOpen}
        onOpenChange={setFreeTextOpen}
        onImport={(candidates) => {
          if (onImportParsedEntries) {
            onImportParsedEntries(candidates, "Texto Libre")
          }
        }}
      />
    </Dialog>
  )
}

function RevealableValue({ value, colorClass = "text-foreground" }: { value: string; colorClass?: string }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <span
      onClick={() => setRevealed(!revealed)}
      className={`cursor-pointer select-all font-mono hover:underline ${colorClass}`}
      title={revealed ? "Clic para ocultar" : "Clic para revelar"}
    >
      {revealed ? value : '•'.repeat(Math.min(value.length, 16))}
    </span>
  );
}
