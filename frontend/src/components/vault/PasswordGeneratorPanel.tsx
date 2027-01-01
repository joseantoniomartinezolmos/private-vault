import { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { generatePassword, type GeneratorOptions } from '@/lib/passwordGenerator'
import { copySecret } from '@/lib/clipboard'
import { toast } from 'sonner'
import { RefreshCw, Copy, ShieldCheck, Zap, Lock, Hash } from 'lucide-react'
import { evaluateMasterPassword } from '@/lib/passwordStrength'
import { HelpButton } from './HelpButton'

const PRESETS: { label: string; icon: React.ReactNode; opts: GeneratorOptions }[] = [
  {
    label: 'Segura',
    icon: <ShieldCheck className="h-3.5 w-3.5" />,
    opts: { length: 16, uppercase: true, lowercase: true, numbers: true, symbols: true },
  },
  {
    label: 'Máxima',
    icon: <Lock className="h-3.5 w-3.5" />,
    opts: { length: 32, uppercase: true, lowercase: true, numbers: true, symbols: true },
  },
  {
    label: 'PIN',
    icon: <Hash className="h-3.5 w-3.5" />,
    opts: { length: 6, uppercase: false, lowercase: false, numbers: true, symbols: false },
  },
  {
    label: 'Simple',
    icon: <Zap className="h-3.5 w-3.5" />,
    opts: { length: 12, uppercase: true, lowercase: true, numbers: true, symbols: false },
  },
]

const strengthColorMap = {
  strong: 'text-primary',
  good: 'text-emerald-400',
  fair: 'text-amber-400',
  weak: 'text-destructive',
}

const strengthBarMap = {
  strong: 'linear-gradient(90deg, #CB799E, #DA5893)',
  good: 'linear-gradient(90deg, #10B981, #CB799E)',
  fair: 'linear-gradient(90deg, #F59E0B, #F59E0B)',
  weak: '#E55353',
}

export function PasswordGeneratorPanel({ open, onOpenChange }: { open: boolean, onOpenChange: (open: boolean) => void }) {
  const [opts, setOpts] = useState<GeneratorOptions>(PRESETS[0].opts)
  const [password, setPassword] = useState('')
  const [justCopied, setJustCopied] = useState(false)

  useEffect(() => {
    if (open) {
      setPassword(generatePassword(opts))
    }
  }, [open, opts])

  const handleCopy = async () => {
    const res = await copySecret(password)
    if (res.ok) {
      toast.success("Contraseña copiada al portapapeles", {
        description: "Se borrará en 30 segundos",
        duration: 3000
      })
      setJustCopied(true)
      setTimeout(() => setJustCopied(false), 2000)
    }
  }

  const strength = evaluateMasterPassword(password)
  const strengthColor = strengthColorMap[strength.level as keyof typeof strengthColorMap] ?? 'text-destructive'
  const strengthBar = strengthBarMap[strength.level as keyof typeof strengthBarMap] ?? 'oklch(0.60 0.24 25)'
  const strengthPercent = Math.min(100, (strength.score / 4) * 100)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-card border border-border/40 text-foreground dialog-glass">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <span>Generador de Contraseñas</span>
            <HelpButton
              title="Generador de Contraseñas"
              description="⚡ Genera contraseñas aleatorias seguras al instante.\n\n- Copiar: Guarda la clave en el portapapeles. Se borrará automáticamente tras 30 segundos por seguridad.\n- Regenerar: Pulsa las flechas para generar una nueva clave con la misma configuración."
            />
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Crea contraseñas seguras y aleatorias cifradas localmente.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 pt-2">
          {/* Password display */}
          <div className="rounded-lg border border-border/50 bg-background/50 p-3 space-y-2">
            <div className="flex items-center gap-2">
              <code className="flex-1 font-mono text-sm font-semibold text-foreground break-all select-all leading-relaxed min-h-[2rem] flex items-center">
                {password || '—'}
              </code>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setPassword(generatePassword(opts))}
                  className="no-min-h h-9 w-9 flex items-center justify-center rounded-lg border border-border/50 text-muted-foreground hover:text-foreground hover:bg-accent/40 transition-colors"
                  title="Regenerar"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className={`no-min-h h-9 w-9 flex items-center justify-center rounded-lg transition-all ${
                    justCopied
                      ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-400'
                      : 'bg-primary/10 border border-primary/30 text-primary hover:bg-primary/20'
                  }`}
                  title="Copiar"
                >
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>
            {/* Strength bar */}
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded-full bg-background/80 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${strengthPercent}%`, background: strengthBar }}
                />
              </div>
              <div className="flex justify-between items-center">
                <span className={`text-[10px] font-bold uppercase tracking-widest ${strengthColor}`}>
                  {strength.label}
                </span>
                <span className="text-[10px] text-muted-foreground/60 font-mono">
                  {password.length} caracteres
                </span>
              </div>
            </div>
          </div>

          {/* Presets */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
                Perfil rápido
              </Label>
              <HelpButton
                title="Perfiles rápidos"
                description="🚀 Selecciona una configuración rápida según tus necesidades:\n\n- Segura: 16 caracteres mezclando letras, números y símbolos.\n- Máxima: 32 caracteres para obtener la mayor robustez criptográfica.\n- PIN: 6 números, ideal para tarjetas o códigos numéricos.\n- Simple: 12 caracteres sin símbolos especiales para escribirla más fácilmente."
              />
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {PRESETS.map((preset) => {
                const isActive = JSON.stringify(opts) === JSON.stringify(preset.opts)
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setOpts(preset.opts)}
                    className={`no-min-h flex flex-col items-center gap-1 rounded-lg border py-2 px-1 text-[10px] font-semibold transition-all ${
                      isActive
                        ? 'border-primary/50 bg-primary/10 text-primary'
                        : 'border-border/40 text-muted-foreground hover:border-primary/30 hover:text-foreground bg-card/30'
                    }`}
                  >
                    {preset.icon}
                    {preset.label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Length slider */}
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <div className="flex items-center gap-1.5">
                <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
                  Longitud
                </Label>
                <HelpButton
                  title="Longitud de Contraseña"
                  description="📏 Ajusta el número de caracteres de la contraseña.\n\nRecomendamos usar al menos entre 12 y 16 caracteres para una protección estándar, o 32 o más si necesitas la máxima seguridad."
                />
              </div>
              <span className="font-mono text-xs bg-background/50 px-2 py-0.5 rounded border border-border/30 text-foreground">
                {opts.length}
              </span>
            </div>
            <input
              type="range"
              min="4"
              max="64"
              value={opts.length}
              onChange={(e) => setOpts({ ...opts, length: Number(e.target.value) })}
              className="no-min-h w-full accent-primary cursor-pointer"
              style={{ height: '4px' }}
            />
          </div>

          {/* Character options */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
                Tipo de caracteres
              </Label>
              <HelpButton
                title="Tipos de Caracteres"
                description="🔠 Elige qué tipos de caracteres incluir en tu contraseña:\n\n- Mayúsculas (A-Z) y minúsculas (a-z)\n- Números (0-9)\n- Símbolos (!@#...)\n\nCombinar más tipos de caracteres aumenta significativamente la complejidad y dificulta que sea descifrada."
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { key: 'uppercase', label: 'Mayúsculas (A-Z)' },
                { key: 'lowercase', label: 'Minúsculas (a-z)' },
                { key: 'numbers', label: 'Números (0-9)' },
                { key: 'symbols', label: 'Símbolos (!@#)' },
              ].map(({ key, label }) => (
                <label
                  key={key}
                  className="flex items-center gap-2 text-xs cursor-pointer hover:bg-accent/30 p-2 rounded-lg border border-border/20 transition-colors select-none"
                >
                  <input
                    type="checkbox"
                    checked={opts[key as keyof GeneratorOptions] as boolean}
                    onChange={(e) => setOpts({ ...opts, [key]: e.target.checked })}
                    className="no-min-h h-4 w-4 rounded border-zinc-700 bg-zinc-900/40 text-primary focus:ring-primary/50 cursor-pointer shrink-0"
                  />
                  <span className="text-muted-foreground">{label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Main copy button */}
          <Button
            onClick={handleCopy}
            className="w-full h-10 btn-primary-gradient font-semibold text-sm flex items-center gap-2"
          >
            <Copy className="h-4 w-4" />
            Copiar al portapapeles
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
