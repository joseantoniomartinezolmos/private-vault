import { useEffect, useState } from 'react'
import { getSecurityEvents, type SecurityEvent } from '@/lib/api'
import { CheckCircle, XCircle, Activity, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { HelpButton } from './HelpButton'

const EVENT_TRANSLATIONS: Record<string, string> = {
  login: 'Inicio de sesión',
  login_pre_auth: 'Login (pendiente 2FA)',
  totp_failed: 'Código 2FA incorrecto',
  password_change: 'Cambio de contraseña',
  logout: 'Cierre de sesión',
  logout_all: 'Cierre de todas las sesiones',
  sessions_purged: 'Limpieza automática de sesiones',
  totp_enabled: 'MFA 2FA Activado',
  totp_disabled: 'MFA 2FA Desactivado',
  register: 'Registro de cuenta',
  emergency_grant_created: 'Acceso de emergencia configurado',
  emergency_access_requested: 'Acceso de emergencia solicitado',
  emergency_access_approved: 'Acceso de emergencia aprobado',
  emergency_access_denied: 'Acceso de emergencia denegado',
  emergency_access_revoked: 'Acceso de emergencia revocado',
  emergency_access_auto_granted: 'Acceso de emergencia auto-concedido',
}

export function ActivityPanel() {
  const [events, setEvents] = useState<SecurityEvent[]>([])
  const [loading, setLoading] = useState(true)

  const fetchEvents = () => {
    setLoading(true)
    getSecurityEvents()
      .then(setEvents)
      .catch((err) => {
        toast.error(err instanceof Error ? err.message : 'Error al cargar el historial')
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchEvents()
  }, [])

  const translateEvent = (type: string) => {
    return EVENT_TRANSLATIONS[type] || `Evento: ${type}`
  }

  const formatRelativeTime = (isoString: string) => {
    try {
      const date = new Date(isoString)
      const now = new Date()
      const diffMs = now.getTime() - date.getTime()
      const diffMins = Math.floor(diffMs / 60_000)
      const diffHours = Math.floor(diffMs / 3_600_000)
      const diffDays = Math.floor(diffMs / 86_400_000)

      if (diffMins < 1) return 'Ahora'
      if (diffMins < 60) return `${diffMins}m`
      if (diffHours < 24) return `${diffHours}h`
      if (diffDays === 1) return 'Ayer'
      if (diffDays < 7) return `${diffDays}d`
      return date.toLocaleDateString()
    } catch {
      return '—'
    }
  }

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h4 className="settings-section-title flex-1 flex items-center gap-1.5">
          <Activity className="h-3 w-3" />
          <span>Historial de actividad</span>
          <HelpButton
            title="Historial de Actividad"
            description="🕵️‍♂️ Muestra un registro con los eventos de seguridad de tu cuenta:\n\n- Inicios de sesión: Muestra los accesos exitosos y los intentos fallidos con su respectiva marca de tiempo.\n- Cambios de configuración: Muestra modificaciones de la contraseña maestra, cambios de 2FA y solicitudes de acceso de emergencia.\n- Auditoría: Permite verificar si ha habido alguna actividad inusual o no autorizada en tu cuenta."
          />
        </h4>
        <button
          type="button"
          onClick={fetchEvents}
          disabled={loading}
          className="ml-3 flex items-center gap-1 text-[11px] font-medium text-primary/70 hover:text-primary transition-colors focus:outline-none disabled:opacity-50"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Cargando…' : 'Actualizar'}
        </button>
      </div>

      {loading && events.length === 0 ? (
        <div className="py-6 text-center">
          <RefreshCw className="mx-auto h-5 w-5 animate-spin text-muted-foreground/40" />
        </div>
      ) : events.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground/60 italic">
          No hay eventos registrados.
        </p>
      ) : (
        <div className="rounded-xl border border-border/40 bg-background/20 overflow-hidden">
          <div className="max-h-72 overflow-y-auto space-y-0.5 p-1.5">
            {events.map((e, idx) => (
              <div
                key={idx}
                className="activity-item flex items-center justify-between px-3 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {e.success ? (
                    <CheckCircle className="h-3.5 w-3.5 text-primary shrink-0" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 text-destructive shrink-0" />
                  )}
                  <div className="truncate">
                    <p className="font-medium text-foreground/90 truncate">
                      {translateEvent(e.event_type)}
                    </p>
                    <p className="text-[10px] text-muted-foreground/60 truncate font-mono">
                      {e.ip_address || 'IP desconocida'}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0 ml-2">
                  <p className="text-muted-foreground/70 font-semibold tabular-nums">
                    {formatRelativeTime(e.created_at)}
                  </p>
                  <p className="text-[9px] text-muted-foreground/40 font-mono">
                    {new Date(e.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
