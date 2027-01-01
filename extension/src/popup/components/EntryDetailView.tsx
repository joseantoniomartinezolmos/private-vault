import React, { useEffect, useState } from 'react'
import {
  ChevronLeft,
  Copy,
  Check,
  Eye,
  EyeOff,
  ExternalLink,
  Trash2,
  Pencil,
  RotateCcw,
  KeyRound,
  FileText,
  CreditCard,
  User,
  Phone,
  ShieldCheck,
  ShieldAlert,
  Wifi,
  MoreHorizontal,
  Folder,
  Sparkles,
} from 'lucide-react'
import { toast } from 'sonner'
import { VaultEntry } from '../../lib/types'
import { evaluateMasterPassword } from '../../lib/passwordStrength'
import { copySecretWithClear } from '../../lib/clipboard'
import { generateTotp, type TotpResult } from '../../lib/totp'

type EntryDetailViewProps = {
  entry: VaultEntry
  folderName?: string | null
  backendUrl: string
  onBack: () => void
  onDelete: (id: string) => Promise<void>
  onRestore?: (id: string) => Promise<void>
  onFillPage?: (entry: VaultEntry) => void
}

function DetailField({
  label,
  value,
  isSensitive = false,
  isLink = false,
  mono = false,
}: {
  label: string
  value: string
  isSensitive?: boolean
  isLink?: boolean
  mono?: boolean
}) {
  const [copied, setCopied] = useState(false)
  const [revealed, setRevealed] = useState(false)

  if (!value) return null

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation()
    void copySecretWithClear(value)
    setCopied(true)
    toast.success(`${label} copiado (auto-borrado en 30s)`)
    setTimeout(() => setCopied(false), 1800)
  }

  const handleOpenLink = (e: React.MouseEvent) => {
    e.stopPropagation()
    let url = value.trim()
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const displayValue = isSensitive && !revealed ? '•'.repeat(Math.min(18, Math.max(8, value.length))) : value

  return (
    <div
      onClick={handleCopy}
      className="group relative rounded-xl bg-[#161616] hover:bg-[#1e1e1e] border border-[#242424] px-3.5 py-2.5 transition-colors cursor-pointer"
      title="Clic para copiar"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[#9a9a9a]">{label}</span>
        <div className="flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
          {isSensitive && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                setRevealed((r) => !r)
              }}
              className="p-1 rounded-md text-[#a1a1aa] hover:text-white hover:bg-[#2a2a2a] transition-colors"
              title={revealed ? 'Ocultar' : 'Mostrar'}
            >
              {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          )}
          {isLink && (
            <button
              type="button"
              onClick={handleOpenLink}
              className="p-1 rounded-md text-[#a1a1aa] hover:text-white hover:bg-[#2a2a2a] transition-colors"
              title="Abrir sitio web"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="p-1 rounded-md text-[#a1a1aa] hover:text-white hover:bg-[#2a2a2a] transition-colors"
            title="Copiar"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
      <div
        className={`mt-1 text-[13px] text-[#f5f5f5] break-all select-text ${
          mono || (isSensitive && !revealed) ? 'font-mono tracking-wider' : ''
        }`}
      >
        {displayValue}
      </div>
    </div>
  )
}

function LiveTotpCard({ secret }: { secret: string }) {
  const [totp, setTotp] = useState<TotpResult | null>(null)
  const [error, setError] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let active = true
    const tick = async () => {
      try {
        const res = await generateTotp(secret)
        if (active) {
          setTotp(res)
          setError(false)
        }
      } catch {
        if (active) setError(true)
      }
    }
    void tick()
    const id = window.setInterval(() => {
      void tick()
    }, 1000)
    return () => {
      active = false
      window.clearInterval(id)
    }
  }, [secret])

  if (error || !totp) {
    return (
      <DetailField label="Clave TOTP (2FA)" value={secret} isSensitive mono />
    )
  }

  const formattedCode =
    totp.code.length === 6 ? `${totp.code.slice(0, 3)} ${totp.code.slice(3)}` : totp.code
  const pct = Math.max(0, Math.min(100, (totp.remainingSeconds / totp.period) * 100))

  const handleCopyCode = () => {
    void copySecretWithClear(totp.code)
    setCopied(true)
    toast.success('Código 2FA copiado (auto-borrado en 30s)')
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div
      onClick={handleCopyCode}
      className="rounded-xl bg-[#161616] hover:bg-[#1e1e1e] border border-[#242424] px-3.5 py-2.5 transition-colors cursor-pointer"
      title="Clic para copiar código 2FA"
    >
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-[#9a9a9a]">Código 2FA (TOTP)</span>
        <span className={`text-[11px] font-mono ${totp.remainingSeconds <= 5 ? 'text-rose-400' : 'text-[#9a9a9a]'}`}>
          {totp.remainingSeconds}s
        </span>
      </div>
      <div className="mt-1 flex items-center justify-between">
        <span className="font-mono text-xl font-bold tracking-[0.18em] text-[#f5f5f5]">
          {formattedCode}
        </span>
        {copied ? (
          <Check className="w-4 h-4 text-emerald-400" />
        ) : (
          <Copy className="w-4 h-4 text-[#a1a1aa]" />
        )}
      </div>
      <div className="mt-2 h-1 w-full rounded-full bg-[#2a2a2a] overflow-hidden">
        <div
          className={`h-full transition-all duration-500 ${totp.remainingSeconds <= 5 ? 'bg-rose-500' : 'bg-[#da5893]'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

export function EntryDetailView({
  entry,
  folderName,
  backendUrl,
  onBack,
  onDelete,
  onRestore,
  onFillPage,
}: EntryDetailViewProps) {
  const [moreOpen, setMoreOpen] = useState(false)
  const type = entry.entryType || 'login'
  const isDeleted = Boolean(entry.deletedAt)

  const passwordStrength =
    (type === 'login' || type === 'wifi') && entry.password
      ? evaluateMasterPassword(entry.password)
      : null

  const handleModify = () => {
    window.open(`${backendUrl}/?edit=${encodeURIComponent(entry.id)}`, '_blank', 'noopener,noreferrer')
  }

  const handleOpenPrimaryUrl = () => {
    const raw = (entry.urls?.[0] || entry.url || '').trim()
    if (!raw) return
    const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const formatCardNumber = (num: string) => num.replace(/\s?/g, '').replace(/(\d{4})/g, '$1 ').trim()

  const getHeroTile = () => {
    switch (type) {
      case 'note':
        return { bg: 'bg-[#f5b7e0]/15 border-[#f5b7e0]/30', icon: <FileText className="w-7 h-7 text-[#f5b7e0]" /> }
      case 'card':
        return { bg: 'bg-emerald-500/15 border-emerald-500/30', icon: <CreditCard className="w-7 h-7 text-emerald-400" /> }
      case 'identity':
        return { bg: 'bg-sky-500/15 border-sky-500/30', icon: <User className="w-7 h-7 text-sky-400" /> }
      case 'contact':
        return { bg: 'bg-amber-500/15 border-amber-500/30', icon: <Phone className="w-7 h-7 text-amber-400" /> }
      case 'wifi':
        return { bg: 'bg-indigo-500/15 border-indigo-500/30', icon: <Wifi className="w-7 h-7 text-indigo-400" /> }
      default:
        return { bg: 'bg-cyan-400/90 border-cyan-300/40', icon: <KeyRound className="w-7 h-7 text-[#0e0e0e]" /> }
    }
  }

  const heroTile = getHeroTile()

  const handleQuickCopy = (label: string, val: string) => {
    if (!val) return
    void copySecretWithClear(val)
    toast.success(`${label} copiado (auto-borrado en 30s)`)
  }

  return (
    <div className="flex flex-col h-full bg-[#0e0e0e] text-[#f5f5f5]">
      {/* Cabecera estilo NordPass */}
      <div className="flex items-center justify-between px-3 py-2.5 shrink-0">
        <button
          type="button"
          onClick={onBack}
          className="p-1.5 -ml-1 rounded-lg text-[#d4d4d8] hover:text-white hover:bg-[#1f1f1f] transition-colors cursor-pointer"
          title="Volver"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        {!isDeleted ? (
          <button
            type="button"
            onClick={handleModify}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#f5f5f5] hover:bg-[#1f1f1f] transition-colors cursor-pointer"
            title="Modificar en la aplicación web"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>Modificar</span>
          </button>
        ) : (
          onRestore && (
            <button
              type="button"
              onClick={() => void onRestore(entry.id)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restaurar</span>
            </button>
          )
        )}
      </div>

      {/* Aviso de Papelera */}
      {isDeleted && (
        <div className="mx-3 mb-2 rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 flex items-center gap-2 text-rose-300">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span className="text-[11px] leading-tight">
            Este elemento está en la papelera.
          </span>
        </div>
      )}

      {/* Contenido scrollable */}
      <div className="flex-1 overflow-y-auto px-3.5 pb-4 space-y-3">
        {/* Bloque central: Icono + Título + Carpeta */}
        <div className="flex flex-col items-center text-center pt-1 pb-2">
          <div className={`w-14 h-14 rounded-2xl border flex items-center justify-center shadow-lg ${heroTile.bg}`}>
            {heroTile.icon}
          </div>
          <h2 className="mt-3 text-lg font-bold text-white leading-tight break-words max-w-full">
            {entry.title}
          </h2>
          {folderName && (
            <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-[#1a1a1a] border border-[#2a2a2a] px-2.5 py-0.5 text-[10px] font-medium text-[#a1a1aa]">
              <Folder className="w-3 h-3 text-sky-400" />
              {folderName}
            </span>
          )}
        </div>

        {/* 3 Botones de acción rápida estilo NordPass */}
        <div className="grid grid-cols-3 gap-2 relative">
          {type === 'login' && !isDeleted && onFillPage ? (
            <button
              type="button"
              onClick={() => onFillPage(entry)}
              className="flex flex-col items-center justify-center gap-1 rounded-xl bg-[#1a1a1a] hover:bg-[#252525] border border-[#2a2a2a] py-2.5 px-1 text-[11px] font-medium text-[#f5f5f5] transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#da5893]" />
              <span>Rellenar</span>
            </button>
          ) : type === 'note' ? (
            <button
              type="button"
              onClick={() => handleQuickCopy('Nota', entry.notes || '')}
              className="flex flex-col items-center justify-center gap-1 rounded-xl bg-[#1a1a1a] hover:bg-[#252525] border border-[#2a2a2a] py-2.5 px-1 text-[11px] font-medium text-[#f5f5f5] transition-colors cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              <span>Copiar nota</span>
            </button>
          ) : type === 'card' ? (
            <button
              type="button"
              onClick={() => handleQuickCopy('Tarjeta', entry.cardNumber || '')}
              className="flex flex-col items-center justify-center gap-1 rounded-xl bg-[#1a1a1a] hover:bg-[#252525] border border-[#2a2a2a] py-2.5 px-1 text-[11px] font-medium text-[#f5f5f5] transition-colors cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              <span>Copiar nº</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleQuickCopy('Clave', entry.password || entry.phone || '')}
              className="flex flex-col items-center justify-center gap-1 rounded-xl bg-[#1a1a1a] hover:bg-[#252525] border border-[#2a2a2a] py-2.5 px-1 text-[11px] font-medium text-[#f5f5f5] transition-colors cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              <span>Copiar</span>
            </button>
          )}

          {type === 'login' ? (
            <button
              type="button"
              onClick={() => handleQuickCopy('Contraseña', entry.password || '')}
              className="flex flex-col items-center justify-center gap-1 rounded-xl bg-[#1a1a1a] hover:bg-[#252525] border border-[#2a2a2a] py-2.5 px-1 text-[11px] font-medium text-[#f5f5f5] transition-colors cursor-pointer"
            >
              <Copy className="w-4 h-4" />
              <span>Copiar clave</span>
            </button>
          ) : entry.url || entry.urls?.[0] ? (
            <button
              type="button"
              onClick={handleOpenPrimaryUrl}
              className="flex flex-col items-center justify-center gap-1 rounded-xl bg-[#1a1a1a] hover:bg-[#252525] border border-[#2a2a2a] py-2.5 px-1 text-[11px] font-medium text-[#f5f5f5] transition-colors cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Abrir web</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleModify}
              className="flex flex-col items-center justify-center gap-1 rounded-xl bg-[#1a1a1a] hover:bg-[#252525] border border-[#2a2a2a] py-2.5 px-1 text-[11px] font-medium text-[#f5f5f5] transition-colors cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
              <span>Editar web</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMoreOpen((o) => !o)}
            className="flex flex-col items-center justify-center gap-1 rounded-xl bg-[#1a1a1a] hover:bg-[#252525] border border-[#2a2a2a] py-2.5 px-1 text-[11px] font-medium text-[#f5f5f5] transition-colors cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4" />
            <span>Más</span>
          </button>

          {moreOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setMoreOpen(false)} />
              <div className="absolute right-0 top-[62px] z-30 w-48 rounded-xl bg-[#1d1d1d] border border-[#303030] shadow-2xl p-1.5 space-y-0.5">
                {(entry.url || entry.urls?.[0]) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false)
                      handleOpenPrimaryUrl()
                    }}
                    className="flex w-full items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[#f5f5f5] hover:bg-[#2a2a2a] cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#a1a1aa]" />
                    <span>Abrir sitio web</span>
                  </button>
                )}
                {!isDeleted && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false)
                      handleModify()
                    }}
                    className="flex w-full items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[#f5f5f5] hover:bg-[#2a2a2a] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#a1a1aa]" />
                    <span>Modificar en web</span>
                  </button>
                )}
                {isDeleted && onRestore ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false)
                      void onRestore(entry.id)
                    }}
                    className="flex w-full items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-emerald-400 hover:bg-emerald-500/10 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restaurar entrada</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false)
                      void onDelete(entry.id)
                    }}
                    className="flex w-full items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Mover a la papelera</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>

        {/* Campos específicos por tipo */}
        <div className="space-y-2.5 pt-1">
          {type === 'login' && (
            <>
              <DetailField label="Correo electrónico o nombre de usuario" value={entry.username} />
              <DetailField label="Contraseña" value={entry.password} isSensitive mono />

              {passwordStrength && (
                <div className="px-1 py-1">
                  <div className="text-[11px] font-medium text-[#9a9a9a] mb-1">
                    Seguridad de la Contraseña
                  </div>
                  <div className="flex items-center gap-1.5">
                    {passwordStrength.level === 'strong' || passwordStrength.level === 'good' ? (
                      <ShieldCheck className={`w-4 h-4 ${passwordStrength.level === 'strong' ? 'text-emerald-400' : 'text-lime-400'}`} />
                    ) : (
                      <ShieldAlert className={`w-4 h-4 ${passwordStrength.level === 'fair' ? 'text-amber-400' : 'text-rose-400'}`} />
                    )}
                    <span
                      className={`text-xs font-semibold ${
                        passwordStrength.level === 'strong'
                          ? 'text-emerald-400'
                          : passwordStrength.level === 'good'
                          ? 'text-lime-400'
                          : passwordStrength.level === 'fair'
                          ? 'text-amber-400'
                          : 'text-rose-400'
                      }`}
                    >
                      Contraseña {passwordStrength.label.toLowerCase()}
                    </span>
                  </div>
                </div>
              )}

              {entry.totpSecret && <LiveTotpCard secret={entry.totpSecret} />}

              {entry.urls && entry.urls.length > 0 ? (
                entry.urls.map((u, i) => (
                  <DetailField
                    key={i}
                    label={entry.urls!.length > 1 ? `Dirección del sitio web (${i + 1})` : 'Dirección del sitio web'}
                    value={u}
                    isLink
                  />
                ))
              ) : (
                <DetailField label="Dirección del sitio web" value={entry.url || ''} isLink />
              )}
            </>
          )}

          {type === 'note' && (
            <div className="rounded-xl bg-[#161616] border border-[#242424] p-3.5">
              <span className="text-[11px] font-medium text-[#9a9a9a] block mb-1.5">
                Contenido de la nota
              </span>
              <pre className="font-sans text-[13px] text-[#f5f5f5] whitespace-pre-wrap break-words leading-relaxed select-text m-0">
                {entry.notes || <span className="text-[#71717a] italic">Nota vacía</span>}
              </pre>
            </div>
          )}

          {type === 'card' && (
            <>
              <DetailField label="Titular de la tarjeta" value={entry.cardholderName || ''} />
              <DetailField
                label="Número de tarjeta"
                value={entry.cardNumber ? formatCardNumber(entry.cardNumber) : ''}
                isSensitive
                mono
              />
              <div className="grid grid-cols-2 gap-2">
                <DetailField
                  label="Vencimiento"
                  value={
                    entry.cardExpiry ||
                    (entry.cardExpiryMonth || entry.cardExpiryYear
                      ? `${entry.cardExpiryMonth || ''}/${entry.cardExpiryYear || ''}`
                      : '')
                  }
                  mono
                />
                <DetailField label="CVV" value={entry.cardCvv || ''} isSensitive mono />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <DetailField label="PIN" value={entry.cardPin || ''} isSensitive mono />
                <DetailField label="Marca" value={entry.cardBrand || ''} />
              </div>
              <DetailField label="Código postal" value={entry.cardZipCode || ''} />
            </>
          )}

          {type === 'identity' && (
            <>
              <DetailField label="Nombre completo" value={entry.fullName || ''} />
              <div className="grid grid-cols-2 gap-2">
                <DetailField label="Tipo documento" value={entry.idDocumentType || ''} />
                <DetailField label="Nº documento" value={entry.idDocumentNumber || ''} mono />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <DetailField label="Fecha nacimiento" value={entry.dateOfBirth || ''} />
                <DetailField label="Nacionalidad" value={entry.nationality || ''} />
              </div>
              <DetailField label="Dirección" value={entry.address || ''} />
            </>
          )}

          {type === 'contact' && (
            <>
              <DetailField label="Teléfono" value={entry.phone || ''} mono />
              <DetailField label="Correo electrónico" value={entry.username || ''} />
              <DetailField label="Dirección línea 1" value={entry.address1 || ''} />
              <DetailField label="Dirección línea 2" value={entry.address2 || ''} />
              <div className="grid grid-cols-2 gap-2">
                <DetailField label="Ciudad" value={entry.city || ''} />
                <DetailField label="Provincia" value={entry.stateProvince || ''} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <DetailField label="Código postal" value={entry.zipCode || ''} />
                <DetailField label="País" value={entry.countryRegion || ''} />
              </div>
            </>
          )}

          {type === 'wifi' && (
            <>
              <DetailField label="Nombre de la red (SSID)" value={entry.title} />
              <DetailField label="Contraseña Wi-Fi" value={entry.password} isSensitive mono />
              {passwordStrength && (
                <div className="px-1 py-0.5 flex items-center gap-1.5 text-xs">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span className="text-[#a1a1aa]">Fortaleza: {passwordStrength.label}</span>
                </div>
              )}
            </>
          )}

          {entry.customFields && entry.customFields.length > 0 &&
            entry.customFields.map((cf, i) => (
              <DetailField key={i} label={cf.name || `Campo ${i + 1}`} value={cf.value} isSensitive={cf.hidden} />
            ))}

          {type !== 'note' && entry.notes && (
            <div className="rounded-xl bg-[#161616] border border-[#242424] px-3.5 py-2.5">
              <span className="text-[11px] font-medium text-[#9a9a9a] block mb-1">Notas</span>
              <pre className="font-sans text-[13px] text-[#e4e4e7] whitespace-pre-wrap break-words leading-relaxed select-text m-0">
                {entry.notes}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
