import { useState } from 'react'
import { getApiBaseUrl, setCustomApiBaseUrl } from '@/lib/apiBase'

interface Props {
  onSave: (url: string) => void
  onCancel?: () => void
}

export function TauriSetupScreen({ onSave, onCancel }: Props) {
  const [url, setUrl] = useState(() => getApiBaseUrl() || '')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleConnect = async () => {
    setError('')
    let normalized: string
    try {
      normalized = setCustomApiBaseUrl(url.trim())
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'URL de servidor no válida')
      return
    }
    if (!normalized) {
      setError('Introduce la URL HTTPS de tu servidor Private Vault.')
      return
    }

    setLoading(true)
    try {
      const r = await fetch(`${normalized}/api/health`, {
        signal: AbortSignal.timeout(8000),
      })
      if (!r.ok && r.status !== 401 && r.status !== 422) {
        throw new Error(`HTTP ${r.status}`)
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      if (msg.includes('timeout') || msg.includes('abort')) {
        setError('Tiempo de espera agotado. Verifica que tu servidor esté activo y accesible por HTTPS.')
      } else {
        setError('No se puede conectar con ese servidor. Verifica la URL HTTPS y la configuración CORS.')
      }
      setLoading(false)
      return
    }
    onSave(normalized)
  }

  return (
    <div
      style={{
        minHeight: '100dvh',
        background: '#181716',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1.5rem',
        fontFamily: 'system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif',
      }}
    >
      <div style={{ width: '100%', maxWidth: '400px' }}>
        <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <div
            style={{
              width: '72px',
              height: '72px',
              borderRadius: '20px',
              background: 'linear-gradient(135deg, #CB799E, #DA5893)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 1.25rem',
              boxShadow: '0 0 40px rgba(218,88,147,0.35)',
            }}
          >
            <svg viewBox="0 0 24 24" fill="white" width="36" height="36">
              <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z" />
            </svg>
          </div>
          <h1 style={{ color: '#f1f5f9', fontSize: '1.4rem', fontWeight: 700, margin: '0 0 .4rem' }}>
            Private Vault
          </h1>
          <p style={{ color: '#94a3b8', fontSize: '.9rem', margin: 0 }}>
            Introduce la URL HTTPS de tu servidor para conectarte
          </p>
        </div>

        <div style={{ marginBottom: '1rem' }}>
          <label
            style={{
              display: 'block',
              color: '#94a3b8',
              fontSize: '.8rem',
              marginBottom: '.5rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '.05em',
            }}
          >
            URL del servidor
          </label>
          <input
            type="url"
            value={url}
            onChange={(e) => {
              setUrl(e.target.value)
              setError('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleConnect()
            }}
            placeholder="https://vault.tu-dominio.com"
            style={{
              width: '100%',
              background: '#22211F',
              border: `1px solid ${error ? '#ef4444' : 'rgba(255,255,255,.12)'}`,
              borderRadius: '10px',
              padding: '.85rem 1rem',
              color: '#f1f5f9',
              fontSize: '.95rem',
              outline: 'none',
              boxSizing: 'border-box',
              transition: 'border-color .2s',
            }}
          />
          {error && (
            <p style={{ color: '#f87171', fontSize: '.8rem', marginTop: '.45rem', lineHeight: 1.4 }}>
              {error}
            </p>
          )}
        </div>

        <button
          onClick={() => void handleConnect()}
          disabled={loading || !url.trim()}
          style={{
            width: '100%',
            background: loading ? '#8C3B61' : 'linear-gradient(135deg, #CB799E, #DA5893)',
            border: 'none',
            borderRadius: '10px',
            padding: '.9rem',
            color: '#fff',
            fontSize: '.95rem',
            fontWeight: 700,
            cursor: loading ? 'not-allowed' : 'pointer',
            opacity: !url.trim() ? 0.5 : 1,
            transition: 'all .2s',
          }}
        >
          {loading ? 'Comprobando conexión…' : 'Conectar al servidor'}
        </button>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            style={{
              width: '100%',
              marginTop: '.6rem',
              background: 'transparent',
              border: '1px solid rgba(255,255,255,.12)',
              borderRadius: '10px',
              padding: '.7rem',
              color: '#cbd5e1',
              fontSize: '.85rem',
              cursor: 'pointer',
            }}
          >
            Cancelar
          </button>
        )}

        <p style={{ color: '#64748b', fontSize: '.78rem', textAlign: 'center', marginTop: '1.2rem', lineHeight: 1.5 }}>
          Solo se permiten conexiones cifradas HTTPS (o localhost en desarrollo). Podrás cambiar el servidor en cualquier momento.
        </p>
      </div>
    </div>
  )
}
