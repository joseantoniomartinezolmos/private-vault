import { useState } from 'react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { HelpCircle } from 'lucide-react'

interface HelpButtonProps {
  title: string
  description: string
  label?: string
  className?: string
}

export function HelpButton({ title, description, label, className = "" }: HelpButtonProps) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
        title={`Ayuda: ${title}`}
        className={`no-min-h inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:text-accent transition-colors focus-visible:outline-none p-1 rounded hover:bg-primary/10 ${className}`}
      >
        <HelpCircle className="h-3.5 w-3.5 shrink-0" />
        {label && <span>{label}</span>}
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[600px] w-[calc(100vw-2rem)] bg-card dialog-glass border border-border/60 rounded-xl p-6 shadow-2xl animate-scale-in text-left">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-primary font-bold text-base">
              <HelpCircle className="h-5 w-5" />
              <DialogTitle className="text-base text-foreground font-bold">{title}</DialogTitle>
            </div>
            
            <DialogDescription className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
              {description.replace(/\\n/g, '\n')}
            </DialogDescription>
            
            <div className="pt-3 flex justify-end">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="btn-primary-gradient px-4 py-1.5 rounded-lg text-xs font-semibold"
              >
                Entendido
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
