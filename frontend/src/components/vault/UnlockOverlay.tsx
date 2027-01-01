import { useState, useEffect } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Eye, EyeOff, Loader2, LockKeyhole, LogOut, Fingerprint } from 'lucide-react'
import logoImg from '@/assets/logo.png'
import { HelpButton } from './HelpButton'
import { isBiometricsEnabled, authenticateBiometrics, getBiometricsInfo } from '@/lib/biometrics'

interface UnlockOverlayProps {
  username: string
  onUnlock: (password: string) => Promise<void>
  onUnlockWithVaultKey?: (vaultKey: Uint8Array) => Promise<void>
  onLogout: () => void
}

export function UnlockOverlay({ username, onUnlock, onUnlockWithVaultKey, onLogout }: UnlockOverlayProps) {
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [bioLoading, setBioLoading] = useState(false)
  const [hasBiometrics, setHasBiometrics] = useState(false)
  const [bioDeviceName, setBioDeviceName] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    void (async () => {
      const enabled = await isBiometricsEnabled(username)
      setHasBiometrics(enabled)
      if (enabled) {
        const info = await getBiometricsInfo(username)
        if (info) setBioDeviceName(info.deviceName)
      }
    })()
  }, [username])

  const handleBiometricUnlock = async () => {
    if (!onUnlockWithVaultKey) return
    setBioLoading(true)
    setError('')
    try {
      const res = await authenticateBiometrics(username)
      if (res.success && res.vaultKey) {
        await onUnlockWithVaultKey(res.vaultKey)
      } else {
        setError(res.error || 'No se pudo verificar la biometría')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al verificar biometría')
    } finally {
      setBioLoading(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await onUnlock(password)
      setPassword('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al desbloquear')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden">
      {/* Blurred background */}
      <div className="absolute inset-0 bg-background/80 backdrop-blur-xl" />

      {/* Glow effect */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 50% 40% at 50% 50%, oklch(0.72 0.22 308 / 0.08), transparent 70%)',
        }}
        aria-hidden="true"
      />

      {/* Card */}
      <div className="auth-card relative w-full max-w-sm mx-4 sm:mx-0 rounded-2xl sm:rounded-3xl p-6 sm:p-8 animate-scale-in">
        {/* Header */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="relative mb-3">
            <img
              src={logoImg}
              alt="Private Vault"
              className="h-16 w-16 sm:h-20 sm:w-20 object-contain drop-shadow-[0_0_15px_rgba(203,121,158,0.3)]"
              draggable={false}
            />
            <div className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-primary/20 border border-primary/30">
              <LockKeyhole className="h-3 w-3 text-primary" />
            </div>
          </div>
          <h2 className="text-lg font-bold text-foreground">Vault bloqueado</h2>
          <p className="mt-1 text-xs text-muted-foreground/70">
            Sesión activa · <span className="font-mono text-foreground/80">{username}</span>
          </p>
        </div>

        {/* Biometrics Quick Unlock Action */}
        {hasBiometrics && onUnlockWithVaultKey && (
          <div className="space-y-3 mb-4">
            <button
              type="button"
              disabled={bioLoading || loading}
              onClick={handleBiometricUnlock}
              className="btn-primary-gradient flex w-full items-center justify-center gap-2.5 h-12 rounded-xl text-sm font-semibold shadow-md active:scale-[0.99] transition-transform"
            >
              {bioLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                  <span>Verificando biometría…</span>
                </>
              ) : (
                <>
                  <Fingerprint className="h-5 w-5 text-white" />
                  <span>Desbloquear con Face ID / Huella</span>
                </>
              )}
            </button>
            {bioDeviceName && (
              <p className="text-[10px] text-center text-muted-foreground/70">
                Vinculado a {bioDeviceName}
              </p>
            )}

            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-border/40"></div>
              <span className="flex-shrink mx-2 text-[10px] uppercase font-bold tracking-wider text-muted-foreground/60">
                o usa tu contraseña
              </span>
              <div className="flex-grow border-t border-border/40"></div>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label
                htmlFor="unlock-pw"
                className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70"
              >
                Contraseña maestra
              </Label>
              <HelpButton
                title="🔒 Bloqueo Automático y Desbloqueo Biométrico"
                description="🛡️ ¿Por qué se bloquea la aplicación?\nTu bóveda se bloquea automáticamente por inactividad para evitar que personas no autorizadas vean tus contraseñas si dejas tu dispositivo desatendido.\n\n⚡ Inicio Rápido con Biometría:\nPuedes activar el desbloqueo mediante Face ID, Touch ID o Windows Hello desde Ajustes → Inicio Rápido con Biometría para entrar con solo poner el dedo o mirar a la pantalla."
              />
            </div>
            <div className="relative">
              <Input
                id="unlock-pw"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input-premium h-11 rounded-xl font-mono tracking-widest pr-12 text-sm"
                autoFocus={!hasBiometrics}
                required
              />
              <button
                type="button"
                className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-all hover:text-foreground hover:bg-white/5 focus-visible:outline-none"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                title={showPassword ? "Ocultar" : "Mostrar"}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <p className="rounded-lg bg-destructive/10 border border-destructive/20 px-3 py-2 text-center text-xs text-destructive font-medium animate-scale-in">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading || bioLoading}
            className={`${hasBiometrics ? 'bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border/60' : 'btn-primary-gradient'} flex w-full items-center justify-center gap-2 h-11 rounded-xl text-sm font-semibold disabled:opacity-60 transition-colors`}
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Verificando…</span>
              </>
            ) : (
              <>
                <LockKeyhole className="h-4 w-4" />
                <span>Desbloquear con contraseña</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center justify-center gap-1.5 text-xs text-muted-foreground/60 transition-colors hover:text-muted-foreground pt-1"
          >
            <LogOut className="h-3.5 w-3.5" />
            Cerrar sesión completamente
          </button>
        </form>
      </div>
    </div>
  )
}
