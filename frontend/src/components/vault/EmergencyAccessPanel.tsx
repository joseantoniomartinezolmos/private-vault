import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  uploadKeypair,
  getOwnKeypair,
  getPublicKey,
  createEmergencyGrant,
  listGivenGrants,
  listReceivedGrants,
  requestEmergencyAccess,
  approveEmergencyAccess,
  denyEmergencyAccess,
  revokeEmergencyAccess,
  getEmergencyVaultKey,
  adminSetRecoveryKit,
  getAdminUsers,
  type EmergencyGrantOut,
  type EmergencyReceivedOut,
} from '@/lib/api'
import { generateAndWrapKeypair, sealVaultKeyForRecipient, unwrapPrivateKey, openSealedVaultKey } from '@/lib/emergencyCrypto'
import { generateRecoveryKit } from '@/lib/recoveryKit'
import { ShieldCheck, KeyRound, Clock, UserCheck, UserX, ExternalLink, Trash2, Copy, Check } from 'lucide-react'
import { toast } from 'sonner'
import { HelpButton } from './HelpButton'

interface EmergencyAccessPanelProps {
  vaultKey: Uint8Array | null
  isAdmin?: boolean
  onViewEmergencyVault: (grantId: number) => void
}

export function EmergencyAccessPanel({ vaultKey, isAdmin = false, onViewEmergencyVault }: EmergencyAccessPanelProps) {
  const [activeTab, setActiveTab] = useState<'given' | 'received'>('given')
  const [hasKeypair, setHasKeypair] = useState(false)
  const [loadingKeypair, setLoadingKeypair] = useState(true)
  const [generating, setGenerating] = useState(false)

  // Given grants state
  const [givenGrants, setGivenGrants] = useState<EmergencyGrantOut[]>([])
  const [givenUsername, setGivenUsername] = useState('')
  const [waitDays, setWaitDays] = useState(7)
  const [submittingGrant, setSubmittingGrant] = useState(false)

  // Received grants state
  const [receivedGrants, setReceivedGrants] = useState<EmergencyReceivedOut[]>([])
  const [loadingLists, setLoadingLists] = useState(false)

  // Revoke state
  const [revokeConfirmOpen, setRevokeConfirmOpen] = useState(false)
  const [revokeGrantId, setRevokeGrantId] = useState<number | null>(null)

  // Recovery kit generation state
  const [generatedKit, setGeneratedKit] = useState<{ username: string; code: string } | null>(null)
  const [generatingCode, setGeneratingCode] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)

  const handleGenerateRecoveryCodeForGrant = async (
    grantId: number,
    grantorUsername: string,
    grantorUserId?: number,
  ) => {
    if (!isAdmin) {
      toast.error('Solo el administrador puede emitir códigos de recuperación para otros usuarios')
      return
    }
    if (!vaultKey) {
      toast.error('Bóveda bloqueada')
      return
    }
    const vkCopy = new Uint8Array(vaultKey)
    let ownPrivKey: Uint8Array | null = null
    let grantorVk: Uint8Array | null = null
    setGeneratingCode(true)
    const toastId = toast.loading('Abriendo acceso de emergencia y generando kit de recuperación...')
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

      const kit = await generateRecoveryKit(grantorVk)
      grantorVk.fill(0)

      let targetId = grantorUserId || grantKeyInfo.grantor_user_id
      if (!targetId) {
        const users = await getAdminUsers()
        const target = users.find((u) => u.username.toLowerCase() === grantorUsername.toLowerCase())
        if (target) targetId = target.id
      }
      if (!targetId) {
        throw new Error('No se pudo identificar el ID del usuario para registrar el kit')
      }

      await adminSetRecoveryKit(targetId, {
        recovery_wrapped_vault_key_b64: kit.recoveryWrappedVaultKeyB64,
        recovery_wrapped_nonce_b64: kit.recoveryWrappedNonceB64,
        recovery_verifier_b64: kit.recoveryVerifierB64,
      })

      toast.dismiss(toastId)
      toast.success('Kit de recuperación generado y registrado en el servidor')
      setGeneratedKit({ username: grantorUsername, code: kit.displayCode })
      setCopiedCode(false)
    } catch (err) {
      toast.dismiss(toastId)
      toast.error(err instanceof Error ? err.message : 'Error al generar código')
    } finally {
      vkCopy.fill(0)
      ownPrivKey?.fill(0)
      grantorVk?.fill(0)
      setGeneratingCode(false)
    }
  }

  const checkKeypairStatus = async () => {
    if (!vaultKey) return
    setLoadingKeypair(true)
    try {
      await getOwnKeypair()
      setHasKeypair(true)
    } catch (err) {
      const msg = err instanceof Error ? err.message : ''
      // Solo marcar como no configurado si el servidor confirmó 404 (evita sobrescribir claves por error de red/502)
      if (msg.includes('No has generado') || msg.includes('404')) {
        setHasKeypair(false)
      } else {
        toast.error('No se pudo comprobar tu par de claves de emergencia. Reintenta cuando vuelva la conexión.')
      }
    } finally {
      setLoadingKeypair(false)
    }
  }

  const fetchGrants = async () => {
    if (!vaultKey) return
    setLoadingLists(true)
    try {
      const [given, received] = await Promise.all([listGivenGrants(), listReceivedGrants()])
      setGivenGrants(given)
      setReceivedGrants(received)
    } catch (err) {
      console.error('Error fetching grants lists:', err)
    } finally {
      setLoadingLists(false)
    }
  }

  useEffect(() => {
    void checkKeypairStatus()
    void fetchGrants()
  }, [vaultKey])

  const handleActivate = async () => {
    if (!vaultKey) return
    setGenerating(true)
    const toastId = toast.loading('Generando par de claves criptográficas...')
    try {
      const bundle = await generateAndWrapKeypair(vaultKey)
      await uploadKeypair({
        public_key_b64: bundle.publicKeyB64,
        encrypted_private_key_b64: bundle.encryptedPrivateKeyB64,
        encrypted_private_key_nonce_b64: bundle.encryptedPrivateKeyNonceB64,
      })
      setHasKeypair(true)
      toast.dismiss(toastId)
      toast.success('Acceso de Emergencia activado. Ya puedes añadir contactos de confianza.')
    } catch (err) {
      toast.dismiss(toastId)
      toast.error(err instanceof Error ? err.message : 'Error al generar claves')
    } finally {
      setGenerating(false)
    }
  }

  const handleGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!vaultKey || !givenUsername.trim()) return
    setSubmittingGrant(true)
    const toastId = toast.loading('Buscando usuario y sellando vault key...')
    try {
      const { public_key_b64 } = await getPublicKey(givenUsername.trim())
      const sealedVaultKeyB64 = sealVaultKeyForRecipient(vaultKey, public_key_b64)
      await createEmergencyGrant({
        grantee_username: givenUsername.trim(),
        sealed_vault_key_b64: sealedVaultKeyB64,
        wait_days: waitDays,
      })
      toast.dismiss(toastId)
      toast.success(`Acceso de emergencia concedido a ${givenUsername}`)
      setGivenUsername('')
      void fetchGrants()
    } catch (err) {
      toast.dismiss(toastId)
      toast.error(err instanceof Error ? err.message : 'Error al conceder acceso')
    } finally {
      setSubmittingGrant(false)
    }
  }

  const handleApprove = async (id: number) => {
    const toastId = toast.loading('Aprobando acceso...')
    try {
      await approveEmergencyAccess(id)
      toast.dismiss(toastId)
      toast.success('Acceso aprobado inmediatamente.')
      void fetchGrants()
    } catch (err) {
      toast.dismiss(toastId)
      toast.error(err instanceof Error ? err.message : 'Error')
    }
  }

  const handleDeny = async (id: number) => {
    const toastId = toast.loading('Denegando solicitud...')
    try {
      await denyEmergencyAccess(id)
      toast.dismiss(toastId)
      toast.success('Solicitud denegada correctamente.')
      void fetchGrants()
    } catch (err) {
      toast.dismiss(toastId)
      toast.error(err instanceof Error ? err.message : 'Error')
    }
  }

  const handleRevokeClick = (id: number) => {
    setRevokeGrantId(id)
    setRevokeConfirmOpen(true)
  }

  const handleRevokeConfirm = async () => {
    if (revokeGrantId === null) return
    const toastId = toast.loading('Revocando acceso...')
    try {
      await revokeEmergencyAccess(revokeGrantId)
      toast.dismiss(toastId)
      toast.success('Acceso revocado.')
      void fetchGrants()
    } catch (err) {
      toast.dismiss(toastId)
      toast.error(err instanceof Error ? err.message : 'Error')
    } finally {
      setRevokeGrantId(null)
      setRevokeConfirmOpen(false)
    }
  }

  const handleRequest = async (id: number) => {
    const toastId = toast.loading('Solicitando acceso...')
    try {
      await requestEmergencyAccess(id)
      toast.dismiss(toastId)
      toast.success('Acceso solicitado. Espera al periodo de aprobación.')
      void fetchGrants()
    } catch (err) {
      toast.dismiss(toastId)
      toast.error(err instanceof Error ? err.message : 'Error')
    }
  }

  const getStatusText = (status: string) => {
    switch (status) {
      case 'active':
        return 'Activo'
      case 'request_pending':
        return 'Petición pendiente'
      case 'granted':
        return 'Concedido'
      case 'denied':
        return 'Denegado'
      default:
        return status
    }
  }

  if (loadingKeypair) {
    return <p className="text-xs text-muted-foreground py-4 text-center">Cargando estado de emergencia...</p>
  }

  if (!hasKeypair) {
    return (
      <div className="rounded-xl border border-border/80 bg-background/40 p-4 space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Acceso de emergencia</h4>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Permite que tus contactos de confianza soliciten acceso a tu vault en caso de emergencia. Las claves se generan localmente de forma segura.
        </p>
        <Button variant="outline" className="w-full flex items-center justify-center gap-2" onClick={handleActivate} disabled={generating}>
          <KeyRound className="h-4 w-4" />
          Activar Acceso de Emergencia
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between border-b border-border/60 pb-2">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
          <ShieldCheck className="h-4 w-4 text-primary" />
          <span>Acceso de emergencia</span>
          <HelpButton
            title="Acceso de Emergencia"
            description="🚑 Permite designar un contacto de confianza para que acceda a tus datos en caso de emergencia.\n\n- Cifrado asimétrico: El acceso se configura usando la clave pública del contacto, por lo que solo esa persona podrá abrir la bóveda con su clave privada.\n- Plazo de espera: Si el contacto solicita el acceso, recibirás un aviso inmediato y dispondrás del plazo configurado para denegar la solicitud. Si no respondes dentro del límite, se le concederá acceso de solo lectura."
          />
        </h4>
        <div className="flex border border-border rounded-md overflow-hidden p-0.5 bg-background/50">
          <button
            type="button"
            onClick={() => setActiveTab('given')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-sm transition-colors ${
              activeTab === 'given' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Dado
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('received')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-sm transition-colors ${
              activeTab === 'received' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Recibido
          </button>
        </div>
      </div>

      {activeTab === 'given' ? (
        <div className="space-y-4">
          {/* Grant Form */}
          <form onSubmit={handleGrantSubmit} className="space-y-3 p-3 rounded-lg border border-border/60 bg-background/20">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Designar contacto de confianza</p>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="grantee" className="text-[10px]">Usuario destinatario</Label>
                <Input
                  id="grantee"
                  placeholder="Usuario"
                  value={givenUsername}
                  onChange={(e) => setGivenUsername(e.target.value)}
                  className="h-8 bg-input/40 text-xs"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="waitDays" className="text-[10px]">Días de espera</Label>
                <select
                  id="waitDays"
                  value={waitDays}
                  onChange={(e) => setWaitDays(Number(e.target.value))}
                  className="select-premium !h-8 !text-xs"
                >
                  <option value={1}>1 día</option>
                  <option value={3}>3 días</option>
                  <option value={7}>7 días</option>
                  <option value={14}>14 días</option>
                  <option value={30}>30 días</option>
                </select>
              </div>
            </div>
            <Button type="submit" size="sm" className="w-full h-8" disabled={submittingGrant || !givenUsername}>
              Conceder acceso
            </Button>
          </form>

          {/* Given List */}
          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Contactos designados</p>
            {loadingLists && givenGrants.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2 text-center">Cargando...</p>
            ) : givenGrants.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2 text-center">No has designado contactos de emergencia.</p>
            ) : (
              <div className="space-y-2">
                {givenGrants.map((g) => (
                  <div key={g.id} className="border border-border rounded-lg bg-background/40 p-3 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <div>
                        <span className="font-semibold text-foreground">{g.grantee_username}</span>
                        <span className="text-muted-foreground"> · espera: {g.wait_days}d</span>
                      </div>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                        g.status === 'request_pending' ? 'bg-destructive/15 text-destructive animate-pulse' :
                        g.status === 'granted' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                      }`}>
                        {getStatusText(g.status)}
                      </span>
                    </div>

                    {g.status === 'request_pending' && (
                      <div className="flex gap-2 pt-1 border-t border-border/40">
                        <Button size="sm" className="flex-1 bg-primary text-primary-foreground h-7 text-[10px]" onClick={() => handleApprove(g.id)}>
                          <UserCheck className="h-3.5 w-3.5 mr-1" />
                          Aprobar ahora
                        </Button>
                        <Button size="sm" variant="outline" className="flex-1 h-7 text-destructive hover:bg-destructive/10 hover:text-destructive text-[10px]" onClick={() => handleDeny(g.id)}>
                          <UserX className="h-3.5 w-3.5 mr-1" />
                          Denegar
                        </Button>
                      </div>
                    )}

                    <div className="flex justify-end pt-1 border-t border-border/20">
                      <button
                        type="button"
                        onClick={() => handleRevokeClick(g.id)}
                        className="text-[10px] text-muted-foreground hover:text-destructive flex items-center gap-1"
                      >
                        <Trash2 className="h-3 w-3" />
                        Revocar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Received List */}
          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Compartido contigo</p>
            {loadingLists && receivedGrants.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2 text-center">Cargando...</p>
            ) : receivedGrants.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2 text-center">Nadie te ha designado como contacto de emergencia.</p>
            ) : (
              <div className="space-y-2">
                {receivedGrants.map((g) => (
                  <div key={g.id} className="border border-border rounded-lg bg-background/40 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <div>
                        <span className="font-semibold text-foreground">{g.grantor_username}</span>
                        <span className="text-muted-foreground"> · espera: {g.wait_days}d</span>
                      </div>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                        g.status === 'request_pending' ? 'bg-orange-500/10 text-orange-500 animate-pulse' :
                        g.status === 'granted' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                      }`}>
                        {getStatusText(g.status)}
                      </span>
                    </div>

                    {g.status === 'active' && (
                      <Button size="sm" variant="outline" className="w-full h-8" onClick={() => handleRequest(g.id)}>
                        <Clock className="h-3.5 w-3.5 mr-1.5" />
                        Solicitar acceso
                      </Button>
                    )}

                    {g.status === 'request_pending' && g.available_at && (
                      <div className="text-[10px] text-muted-foreground bg-accent/20 p-2 rounded flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-orange-500 shrink-0" />
                        <span>Disponible el: {new Date(g.available_at).toLocaleString()}</span>
                      </div>
                    )}

                    {g.status === 'granted' && (
                      <div className="space-y-2">
                        <Button size="sm" className="w-full h-8 flex items-center justify-center gap-1.5" onClick={() => onViewEmergencyVault(g.id)}>
                          <ExternalLink className="h-3.5 w-3.5" />
                          Ver vault (solo lectura)
                        </Button>
                        {isAdmin && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-full h-8 flex items-center justify-center gap-1.5 border-primary/40 text-primary hover:bg-primary/10"
                            onClick={() => handleGenerateRecoveryCodeForGrant(g.id, g.grantor_username, g.grantor_user_id)}
                            disabled={generatingCode}
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            Generar código de recuperación
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Revoke Access Confirmation Dialog */}
      <AlertDialog open={revokeConfirmOpen} onOpenChange={setRevokeConfirmOpen}>
        <AlertDialogContent className="dialog-glass border border-border/40 text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-red-400 font-bold">¿Revocar contacto de emergencia?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground text-xs leading-relaxed">
              ¿Deseas revocar y eliminar este contacto de emergencia por completo? Esta persona ya no podrá solicitar acceso a tus secretos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-lg">Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleRevokeConfirm} className="bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-lg">
              Revocar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* One-Time Recovery Code Display Dialog */}
      <AlertDialog open={!!generatedKit} onOpenChange={(o) => !o && setGeneratedKit(null)}>
        <AlertDialogContent className="dialog-glass border border-primary/40 text-foreground sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-primary font-bold flex items-center gap-2">
              <KeyRound className="h-5 w-5" />
              <span>Código de Recuperación de un Solo Uso</span>
            </AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground text-xs leading-relaxed space-y-2">
              <p>
                Se ha generado e instalado un kit de recuperación para el usuario <strong className="text-foreground">{generatedKit?.username}</strong>.
              </p>
              <div className="my-3 p-3 bg-card/80 border border-primary/30 rounded-lg text-center font-mono text-base font-bold tracking-widest text-primary select-all break-all">
                {generatedKit?.code}
              </div>
              <p className="text-[11px] text-amber-300/90 font-medium">
                ⚠️ Este código solo se muestra ESTA VEZ. Entrégaselo al usuario en persona o por llamada telefónica segura.
              </p>
              <p className="text-[11px] text-muted-foreground">
                El usuario podrá entrar a la aplicación, pulsar en <em>"¿Olvidaste tu contraseña?"</em>, ingresar este código y establecer su nueva contraseña maestra de manera 100% privada.
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => {
                if (generatedKit?.code) {
                  navigator.clipboard.writeText(generatedKit.code)
                  setCopiedCode(true)
                  toast.success('Código copiado al portapapeles')
                  setTimeout(() => setCopiedCode(false), 3000)
                }
              }}
            >
              {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedCode ? '¡Copiado!' : 'Copiar Código'}
            </Button>
            <AlertDialogAction onClick={() => setGeneratedKit(null)} className="rounded-lg">
              He guardado o entregado el código
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
