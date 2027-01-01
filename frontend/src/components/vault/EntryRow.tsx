import React from 'react'
import type { VaultEntry } from './types'
import { EntryIcon } from './EntryIcon'
import {
  Globe,
  CreditCard,
  User,
  Users,
  Wifi,
  RefreshCw,
  Trash2,
  MoreVertical,
} from 'lucide-react'

export interface EntryRowProps {
  entry: VaultEntry
  username: string
  inTrash: boolean
  isSelected?: boolean
  onEdit: () => void
  onDelete: (permanent: boolean) => void
  onRestore: () => void
  onCopyPassword?: (value: string, label: string) => void
  onCopyUsername?: (value: string, label: string) => void
  onOpenMenu: (e: React.MouseEvent<HTMLButtonElement>, entry: VaultEntry) => void
}

export function RowAction({
  label,
  onClick,
  children,
  danger = false,
}: {
  label: string
  onClick: () => void
  children: React.ReactNode
  danger?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`entry-action icon-btn no-min-h inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-all hover:bg-accent hover:text-foreground active:scale-95 focus-visible:outline-none ${
        danger ? 'entry-action-danger hover:text-destructive' : ''
      }`}
    >
      {children}
    </button>
  )
}

export const EntryRow = React.memo(function EntryRow({
  entry,
  username,
  inTrash,
  isSelected = false,
  onEdit,
  onDelete,
  onRestore,
  onOpenMenu,
}: EntryRowProps) {
  const formatTimeAgo = (dateStr?: string) => {
    if (!dateStr) return 'hace tiempo'
    try {
      const diffMs = Date.now() - new Date(dateStr).getTime()
      const diffMins = Math.floor(diffMs / 60_000)
      if (diffMins < 1) return 'ahora mismo'
      if (diffMins < 60) return `hace ${diffMins} min`
      const diffHours = Math.floor(diffMins / 60)
      if (diffHours < 24) return `hace ${diffHours} h`
      const diffDays = Math.floor(diffHours / 24)
      if (diffDays < 30) return `hace ${diffDays} días`
      const diffMonths = Math.floor(diffDays / 30)
      return `hace ${diffMonths} ${diffMonths === 1 ? 'mes' : 'meses'}`
    } catch {
      return 'hace tiempo'
    }
  }

  const renderSubtitle = () => {
    const type = entry.entryType ?? 'login'
    if (type === 'login') {
      return (
        <>
          {entry.username && <span className="truncate font-mono">{entry.username}</span>}
          {entry.url && (
            <span className="hidden items-center gap-1 truncate sm:inline-flex text-muted-foreground/50">
              <Globe className="h-3 w-3" />
              {entry.url.replace(/^https?:\/\//, '')}
            </span>
          )}
        </>
      )
    } else if (type === 'note') {
      const snippet = entry.notes
        ? entry.notes.length > 40
          ? entry.notes.substring(0, 40) + '...'
          : entry.notes
        : 'Sin notas'
      return <span className="truncate italic text-muted-foreground/60">{snippet}</span>
    } else if (type === 'card') {
      const cleanNum = (entry.cardNumber ?? '').replace(/\s+/g, '')
      const last4 = cleanNum.length >= 4 ? cleanNum.slice(-4) : ''
      const displayNum = last4 ? `•••• ${last4}` : 'Tarjeta'
      return (
        <span className="truncate font-mono flex items-center gap-1.5">
          <CreditCard className="h-3 w-3 opacity-60" />
          {displayNum}
          {entry.cardBrand && (
            <span className="text-[10px] opacity-60 px-1 py-0.2 bg-card rounded-md border border-border/40">
              ({entry.cardBrand})
            </span>
          )}
        </span>
      )
    } else if (type === 'identity') {
      const docInfo = entry.idDocumentNumber
        ? `(${entry.idDocumentType ?? 'DNI'}: ${entry.idDocumentNumber})`
        : ''
      return (
        <span className="truncate flex items-center gap-1.5">
          <User className="h-3 w-3 opacity-60" />
          {entry.fullName || 'Identidad sin nombre'} {docInfo}
        </span>
      )
    } else if (type === 'contact') {
      return (
        <span className="truncate flex items-center gap-1.5 font-mono">
          <Users className="h-3 w-3 opacity-60" />
          {entry.fullName || entry.phone || entry.username || 'Contacto sin nombre'}
        </span>
      )
    } else if (type === 'wifi') {
      return (
        <span className="truncate flex items-center gap-1.5 font-mono">
          <Wifi className="h-3.5 w-3.5 opacity-60 text-blue-400" />
          Clave: ••••••••
        </span>
      )
    }
    return null
  }

  return (
    <div
      onClick={onEdit}
      className={`entry group flex items-center gap-2 sm:gap-4 rounded-md border px-2 sm:px-4 py-3 transition-all cursor-pointer ${
        inTrash
          ? isSelected
            ? 'border-red-500 bg-red-950/90 shadow-md ring-1 ring-red-500/50 border-l-4 border-l-red-500 text-red-100'
            : 'border-red-500/30 bg-red-950/45 hover:bg-red-900/30 hover:border-red-500/50 text-red-200/90 shadow-sm'
          : isSelected
          ? 'border-primary bg-primary/10 shadow-md ring-1 ring-primary/40 border-l-4 border-l-primary'
          : 'border-border/50 bg-card/50 hover:border-primary/30'
      }`}
    >
      <div className="flex flex-1 items-center gap-2 sm:gap-4 min-w-0">
        <div className="w-8 flex justify-center shrink-0">
          <EntryIcon entry={entry} />
        </div>

        <div className="min-w-0 flex-1 text-left">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <span
              className={`truncate text-[13px] sm:text-sm font-semibold transition-colors ${
                inTrash ? 'text-red-100 group-hover:text-white' : 'text-foreground'
              }`}
            >
              {entry.title}
            </span>
          </div>
          <div
            className={`mt-0.5 flex items-center gap-3 text-[11px] sm:text-xs ${
              inTrash ? 'text-red-300/70' : 'text-muted-foreground/70'
            }`}
          >
            {renderSubtitle()}
          </div>
        </div>
      </div>

      {/* Middle block: Last updated */}
      <div
        className={`w-20 sm:w-40 text-left pl-2 text-[10px] sm:text-xs truncate shrink-0 ${
          inTrash ? 'text-red-300/60' : 'text-muted-foreground/60'
        }`}
      >
        {formatTimeAgo(entry.updatedAt || entry.createdAt)}
      </div>

      {/* Right block: Usuario */}
      <div
        className={`w-16 sm:w-32 text-left pl-2 text-[10px] sm:text-xs font-semibold truncate font-mono shrink-0 ${
          inTrash ? 'text-red-200/70' : 'text-muted-foreground/50'
        }`}
      >
        {entry.entryType === 'login' || !entry.entryType ? entry.username || '—' : '—'}
      </div>

      {/* Row Actions */}
      <div
        className="actions flex items-center gap-0.5 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {inTrash ? (
          <div className="opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity flex items-center gap-0.5">
            <RowAction label="Restaurar entrada" onClick={onRestore}>
              <RefreshCw className="h-4 w-4 text-emerald-400" />
            </RowAction>
            <RowAction label="Eliminar permanentemente" onClick={() => onDelete(true)} danger>
              <Trash2 className="h-4 w-4 text-red-400" />
            </RowAction>
          </div>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onOpenMenu(e, entry)
            }}
            className="icon-btn no-min-h inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-zinc-800 hover:text-foreground transition-colors active:scale-95"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  )
})
