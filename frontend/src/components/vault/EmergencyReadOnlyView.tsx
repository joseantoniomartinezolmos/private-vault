import { useState, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Search, Copy, Globe, KeyRound, ArrowLeft, FileText, Briefcase, Landmark, Users, ShoppingCart, Server } from 'lucide-react'
import { copySecret } from '@/lib/clipboard'
import { toast } from 'sonner'
import type { VaultEntry } from './types'

interface EmergencyReadOnlyViewProps {
  grantorUsername: string
  entries: VaultEntry[]
  onBack: () => void
}

const ALL_CATEGORIES = 'Todas'

export function EmergencyReadOnlyView({ grantorUsername, entries, onBack }: EmergencyReadOnlyViewProps) {
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState(ALL_CATEGORIES)

  const categories = useMemo(() => {
    const set = new Set(entries.map((e) => e.category || 'General'))
    return [ALL_CATEGORIES, ...Array.from(set).sort()]
  }, [entries])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return entries.filter((e) => {
      const catOk = categoryFilter === ALL_CATEGORIES || (e.category || 'General') === categoryFilter
      if (!catOk) return false
      if (!q) return true
      return (
        e.title.toLowerCase().includes(q) ||
        e.username.toLowerCase().includes(q) ||
        (e.url || '').toLowerCase().includes(q) ||
        (e.category || '').toLowerCase().includes(q)
      )
    })
  }, [entries, query, categoryFilter])

  const handleCopy = async (field: string, value: string) => {
    if (!value) {
      toast.error(`Sin ${field}.`)
      return
    }
    const result = await copySecret(value)
    if (result.ok) {
      toast.success(`${field.charAt(0).toUpperCase() + field.slice(1)} copiado`, {
        description: 'Se borrará del portapapeles en 30 segundos',
        duration: 3000,
      })
    }
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur-xl pt-safe">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" onClick={onBack} title="Volver a mi vault">
              <ArrowLeft className="h-4 w-4 mr-1" />
              <span>Volver</span>
            </Button>
            <span className="text-border">|</span>
            <div className="leading-tight">
              <div className="text-sm font-semibold tracking-tight text-foreground flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-orange-500" />
                VAULT DE {grantorUsername.toUpperCase()}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                Acceso de Emergencia · Solo Lectura
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {/* Toolbar */}
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar en vault de emergencia…"
              className="h-10 bg-card pl-9"
            />
          </div>
        </div>

        {/* Categories */}
        {categories.length > 2 && (
          <div className="mb-4 flex flex-wrap gap-2">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                  categoryFilter === cat
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-border text-muted-foreground hover:border-primary/40'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}

        {/* Entries Count */}
        <div className="mb-4 flex items-center justify-between text-xs text-muted-foreground">
          <span>
            {filtered.length} {filtered.length === 1 ? 'entrada' : 'entradas'} encontradas
          </span>
        </div>

        {/* Entries List */}
        {entries.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card/30 px-6 py-20 text-center">
            <p className="text-sm text-muted-foreground">Este vault está vacío.</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card/40 p-10 text-center">
            <p className="text-sm text-muted-foreground">Sin coincidencias para "{query}".</p>
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map((entry) => (
              <div
                key={entry.id}
                className="flex items-center gap-4 rounded-xl border border-border bg-card/60 px-4 py-3.5 transition-all hover:border-orange-500/40 hover:bg-card"
              >
                <CategoryIcon category={entry.category} />

                <div className="min-w-0 flex-1 text-left">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground">{entry.title}</span>
                    {entry.category && entry.category !== 'General' && (
                      <Badge variant="secondary" className="h-5 px-1.5 text-[10px] font-normal">
                        {entry.category}
                      </Badge>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3 text-xs text-muted-foreground">
                    {entry.username && <span className="truncate font-mono">{entry.username}</span>}
                    {entry.url && (
                      <span className="inline-flex items-center gap-1 truncate">
                        <Globe className="h-3 w-3" />
                        {entry.url.replace(/^https?:\/\//, '')}
                      </span>
                    )}
                    {entry.urls && entry.urls.slice(1).map((u, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1 truncate">
                        <Globe className="h-3 w-3" />
                        {u.replace(/^https?:\/\//, '')}
                      </span>
                    ))}
                  </div>
                  {(entry.entryType === 'card' || entry.cardNumber || entry.cardholderName) && (
                    <div className="mt-2 rounded bg-accent/20 p-2 text-xs font-mono space-y-0.5 max-w-lg">
                      {entry.cardholderName && <div>Titular: {entry.cardholderName}</div>}
                      {entry.cardNumber && (
                        <div className="flex items-center gap-2">
                          <span>Número: •••• {entry.cardNumber.slice(-4)}</span>
                          <button type="button" onClick={() => void handleCopy('número de tarjeta', entry.cardNumber || '')} className="text-primary hover:underline text-[11px]">
                            Copiar
                          </button>
                        </div>
                      )}
                      {(entry.cardExpiryMonth || entry.cardExpiryYear || entry.cardExpiry) && (
                        <div>Caducidad: {entry.cardExpiry || `${entry.cardExpiryMonth}/${entry.cardExpiryYear}`}</div>
                      )}
                      {entry.cardBrand && <div>Marca: {entry.cardBrand}</div>}
                      {entry.cardCvv && (
                        <div className="flex items-center gap-2">
                          <span>CVV: •••</span>
                          <button type="button" onClick={() => void handleCopy('CVV', entry.cardCvv || '')} className="text-primary hover:underline text-[11px] no-min-h">
                            Copiar
                          </button>
                        </div>
                      )}
                      {entry.cardPin && (
                        <div className="flex items-center gap-2">
                          <span>PIN: ••••</span>
                          <button type="button" onClick={() => void handleCopy('PIN', entry.cardPin || '')} className="text-primary hover:underline text-[11px] no-min-h">
                            Copiar
                          </button>
                        </div>
                      )}
                      {entry.cardZipCode && <div>Código Postal: {entry.cardZipCode}</div>}
                    </div>
                  )}
                  {entry.totpSecret && (
                    <div className="mt-2 rounded bg-accent/20 p-2 text-xs font-mono flex items-center justify-between gap-2 max-w-lg">
                      <span className="truncate">2FA / TOTP configurado</span>
                      <button
                        type="button"
                        onClick={() => void handleCopy('secreto 2FA', entry.totpSecret || '')}
                        className="text-primary hover:underline text-[11px] shrink-0 no-min-h"
                      >
                        Copiar secreto
                      </button>
                    </div>
                  )}
                  {(entry.entryType === 'identity' || entry.idDocumentNumber || entry.fullName) && (
                    <div className="mt-2 rounded bg-accent/20 p-2 text-xs space-y-0.5 max-w-lg">
                      {entry.fullName && <div>Nombre: {entry.fullName}</div>}
                      {entry.idDocumentNumber && (
                        <div>{entry.idDocumentType || 'Documento'}: <span className="font-mono">{entry.idDocumentNumber}</span></div>
                      )}
                      {entry.dateOfBirth && <div>Nacimiento: {entry.dateOfBirth}</div>}
                      {entry.nationality && <div>Nacionalidad: {entry.nationality}</div>}
                      {entry.phone && <div>Teléfono: {entry.phone}</div>}
                      {entry.address && <div>Dirección: {entry.address}</div>}
                    </div>
                  )}
                  {entry.entryType === 'contact' && (
                    <div className="mt-2 rounded bg-accent/20 p-2 text-xs space-y-0.5 max-w-lg">
                      {entry.fullName && <div>Nombre: {entry.fullName}</div>}
                      {entry.username && <div>Email: {entry.username}</div>}
                      {entry.phone && <div>Teléfono: {entry.phone}</div>}
                      {(entry.address1 || entry.city || entry.zipCode || entry.countryRegion) && (
                        <div>
                          {[entry.address1, entry.address2, entry.city, entry.stateProvince, entry.zipCode, entry.countryRegion]
                            .filter(Boolean)
                            .join(', ')}
                        </div>
                      )}
                    </div>
                  )}
                  {entry.customFields && entry.customFields.length > 0 && (
                    <div className="mt-2 rounded bg-accent/20 p-2 text-xs space-y-1 max-w-lg">
                      {entry.customFields.map((cf, idx) => (
                        <div key={idx} className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">{cf.name}:</span>
                          <span className="font-mono truncate">
                            {cf.hidden ? '••••••••' : cf.value}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleCopy(cf.name || 'campo', cf.value)}
                            className="text-primary hover:underline text-[11px] shrink-0"
                          >
                            Copiar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {entry.notes && (
                    <p className="mt-1.5 text-xs text-muted-foreground/80 bg-accent/20 rounded p-2 whitespace-pre-wrap max-w-lg font-mono">
                      {entry.notes}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  {entry.username && (
                    <button
                      type="button"
                      onClick={() => void handleCopy('usuario', entry.username)}
                      aria-label="Copiar usuario"
                      title="Copiar usuario"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <KeyRound className="h-4 w-4" />
                    </button>
                  )}
                  {entry.password && (
                    <button
                      type="button"
                      onClick={() => void handleCopy('contraseña', entry.password)}
                      aria-label="Copiar contraseña"
                      title="Copiar contraseña"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  )
}

function CategoryIcon({ category }: { category?: string }) {
  const c = category || 'General'
  let Icon = FileText
  if (c === 'Trabajo') Icon = Briefcase
  else if (c === 'Banca') Icon = Landmark
  else if (c === 'Social') Icon = Users
  else if (c === 'Compras') Icon = ShoppingCart
  else if (c === 'Servidores') Icon = Server

  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-orange-500">
      <Icon className="h-5 w-5" strokeWidth={1.5} />
    </div>
  )
}
