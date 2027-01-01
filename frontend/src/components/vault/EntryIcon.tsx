import React from 'react'
import type { VaultEntry } from './types'
import {
  CustomPasswordIcon,
  CustomNoteIcon,
  CustomCardIcon,
  CustomContactIcon,
  CustomIdentityIcon,
} from './icons'
import { Wifi } from 'lucide-react'

export function EntryIcon({ entry, size = 'sm' }: { entry: VaultEntry; size?: 'sm' | 'lg' }) {
  const type = entry.entryType ?? 'login'

  let Icon: any = CustomPasswordIcon
  let bg = 'bg-[#00C4A7]' // Logins: color original
  let fg = 'text-zinc-950'

  if (type === 'note') {
    Icon = CustomNoteIcon
    bg = 'bg-[#C0D838]' // Notas: color original
  } else if (type === 'card') {
    Icon = CustomCardIcon
    bg = 'bg-[#f97316]' // Tarjetas: naranja
  } else if (type === 'identity') {
    Icon = CustomIdentityIcon
    bg = 'bg-[#a855f7]' // Identidades: morado
  } else if (type === 'contact') {
    Icon = CustomContactIcon
    bg = 'bg-[#10b981]' // Contactos: esmeralda
  } else if (type === 'wifi') {
    Icon = Wifi
    bg = 'bg-[#3b82f6]' // Wifi: azul
    fg = 'text-white'
  }

  if (size === 'lg') {
    return (
      <div className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl ${bg} ${fg} shadow-lg`}>
        <Icon className="h-9 w-9" />
      </div>
    )
  }

  return (
    <div
      className={`cat-icon flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${bg} ${fg}`}
      title={type}
    >
      <Icon className="h-5 w-5" />
    </div>
  )
}
