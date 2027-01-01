import { useState } from 'react'
import { loginTotp } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

interface Props {
  preAuthToken: string
  onSuccess: (csrfToken: string) => void
  onBack: () => void
}

export function TotpStep({ preAuthToken, onSuccess, onBack }: Props) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function handleSubmit() {
    if (code.length < 6) return
    setLoading(true)
    setError('')
    try {
      const r = await loginTotp(preAuthToken, code)
      onSuccess(r.csrf_token ?? '')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Código incorrecto')
      setCode('')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="w-full max-w-md rounded-2xl border border-border bg-card/60 p-6 backdrop-blur-sm sm:p-8">
      <h2 className="text-lg font-medium text-foreground">Verificación en dos pasos</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Abre tu <strong className="text-foreground">app de autenticación 2FA</strong> (Google Authenticator, Aegis, Ente Auth, Apple Contraseñas…) e introduce el código de 6
        dígitos de <strong className="text-foreground">Private Vault</strong>.
      </p>
      <Input
        type="text"
        maxLength={11}
        placeholder="000000"
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/[^a-zA-Z0-9-]/g, '').toLowerCase())}
        onKeyDown={(e) => e.key === 'Enter' && void handleSubmit()}
        autoFocus
        className="totp-input mt-4 h-14 text-center font-mono text-2xl tracking-[0.5rem] uppercase"
      />
      <p className="mt-2 text-xs text-muted-foreground">
        ¿Sin acceso a tu autenticador? Introduce uno de tus códigos de respaldo (formato: xxxxx-xxxxx)
      </p>
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
      <div className="mt-6 flex gap-2">
        <Button variant="outline" className="flex-1" onClick={onBack}>
          ← Volver
        </Button>
        <Button className="flex-1" onClick={() => void handleSubmit()} disabled={loading || code.length < 6}>
          {loading ? 'Verificando…' : 'Verificar'}
        </Button>
      </div>
    </div>
  )
}
