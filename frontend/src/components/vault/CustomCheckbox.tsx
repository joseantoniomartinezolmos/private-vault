import React from 'react'
import { Check } from 'lucide-react'

export function CustomCheckbox({
  checked,
  onChange,
  className = '',
}: {
  checked: boolean
  onChange: () => void
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation()
        onChange()
      }}
      className={`no-min-h icon-btn h-[18px] w-[18px] rounded-md border flex items-center justify-center transition-all duration-200 ${
        checked
          ? 'bg-primary border-primary text-primary-foreground shadow-sm shadow-primary/20 scale-105'
          : 'border-border/60 bg-background/50 hover:border-primary/50 hover:bg-background/80'
      } ${className}`}
      aria-label="Seleccionar"
    >
      {checked && <Check className="h-3 w-3 stroke-[3]" />}
    </button>
  )
}
