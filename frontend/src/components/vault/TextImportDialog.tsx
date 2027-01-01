import { useState } from 'react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { parseFreeTextEntries, type ParsedCandidate } from '@/lib/textImportParser'
import { AlertCircle, CheckCircle, Smartphone, ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'

interface TextImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onImport: (candidates: ParsedCandidate[]) => void
}

export function TextImportDialog({ open, onOpenChange, onImport }: TextImportDialogProps) {
  const [step, setStep] = useState<1 | 2>(1)
  const [rawText, setRawText] = useState('')
  const [candidates, setCandidates] = useState<ParsedCandidate[]>([])
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  const handleAnalyze = () => {
    const text = rawText.trim()
    if (!text) {
      toast.error('Por favor, pega algún texto para analizar.')
      return
    }
    const parsed = parseFreeTextEntries(text)
    if (parsed.length === 0) {
      toast.error('No se detectó ninguna credencial en el texto. Revisa el formato.')
      return
    }
    setCandidates(parsed)
    setSelectedIds(new Set(parsed.map((c) => c.id)))
    setStep(2)
    toast.success(`Se detectaron ${parsed.length} posibles credenciales`)
  }

  const handleToggleSelect = (id: string) => {
    const next = new Set(selectedIds)
    if (next.has(id)) {
      next.delete(id)
    } else {
      next.add(id)
    }
    setSelectedIds(next)
  }

  const handleToggleSelectAll = () => {
    if (selectedIds.size === candidates.length) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(candidates.map((c) => c.id)))
    }
  }

  const handleFieldChange = (id: string, field: keyof ParsedCandidate, value: string) => {
    setCandidates((prev) =>
      prev.map((c) => (c.id === id ? { ...c, [field]: value } : c))
    )
  }

  const handleConfirmImport = () => {
    const toImport = candidates.filter((c) => selectedIds.has(c.id))
    if (toImport.length === 0) {
      toast.error('No has seleccionado ninguna credencial para importar.')
      return
    }
    onImport(toImport)
    setRawText('')
    setCandidates([])
    setSelectedIds(new Set())
    setStep(1)
    onOpenChange(false)
  }

  const handleBack = () => {
    setStep(1)
  }

  const getConfidenceBadge = (confidence: 'high' | 'medium' | 'low') => {
    switch (confidence) {
      case 'high':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
            🟢 Alta
          </span>
        )
      case 'medium':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">
            🟡 Media
          </span>
        )
      case 'low':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-rose-500/20 text-rose-400 border border-rose-500/30">
            🔴 Baja
          </span>
        )
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[95dvh] md:max-h-[800px] w-[calc(100vw-1rem)] md:w-[calc(100vw-2rem)] sm:max-w-4xl bg-card dialog-glass rounded-lg flex flex-col p-0 overflow-hidden">
        
        {/* Header */}
        <div className="px-4 py-3 md:px-6 md:py-5 border-b border-border/40 shrink-0">
          <DialogTitle className="text-lg md:text-xl font-bold gradient-text">
            Importador Inteligente de Texto Libre
          </DialogTitle>
          <DialogDescription className="text-[10px] md:text-xs text-muted-foreground mt-0.5">
            Pega texto plano de tu bloc de notas o correos para detectar y estructurar logins de forma automática.
          </DialogDescription>
        </div>

        {/* Content area */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6 min-h-0 bg-background/10 space-y-4">
          {step === 1 ? (
            <div className="space-y-4">
              <textarea
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="Pega aquí tu lista de contraseñas o notas, en el formato que tengas...&#10;&#10;Ejemplo:&#10;GitHub correo usuario@ejemplo.com contraseña MiClaveSegura2026!&#10;Código alarma casa: 4829"
                className="flex min-h-[300px] w-full rounded-lg border border-border/50 bg-input/40 px-3 py-2 text-xs md:text-sm text-foreground placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary/50 focus-visible:ring-offset-0 font-mono leading-relaxed"
              />
              <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 flex gap-2.5 items-start">
                <AlertCircle className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <p className="text-[11px] text-muted-foreground leading-normal">
                  Esto se analiza completamente en tu navegador. Nada de este texto sale de tu dispositivo ni se envía a ningún servidor externo, ni siquiera a un asistente de IA, protegiendo tus claves bajo un diseño de conocimiento cero.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-border/20 pb-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleBack}
                  className="h-8 text-xs font-semibold text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="h-4 w-4 mr-1.5" />
                  Volver a editar texto
                </Button>
                <span className="text-xs text-muted-foreground font-mono">
                  {selectedIds.size} de {candidates.length} seleccionadas
                </span>
              </div>

              <div className="overflow-x-auto rounded-lg border border-border/40 bg-card/20 max-h-[400px] overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-card border-b border-border/40 font-semibold text-muted-foreground select-none">
                      <th className="p-3 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={selectedIds.size === candidates.length && candidates.length > 0}
                          onChange={handleToggleSelectAll}
                          className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900/40 text-primary focus:ring-primary/50 cursor-pointer"
                        />
                      </th>
                      <th className="p-3 w-28">Tipo</th>
                      <th className="p-3 w-1/4">Título</th>
                      <th className="p-3 w-1/5">Usuario/Email</th>
                      <th className="p-3 w-1/5">Contraseña / Dato</th>
                      <th className="p-3 w-1/5">URL / Notas</th>
                      <th className="p-3 text-center">Confianza</th>
                    </tr>
                  </thead>
                  <tbody>
                    {candidates.map((c) => {
                      const isSelected = selectedIds.has(c.id)
                      return (
                        <tr
                          key={c.id}
                          className={`border-b border-border/30 last:border-b-0 transition-colors ${
                            isSelected ? 'bg-card/10' : 'opacity-60 bg-transparent'
                          }`}
                        >
                          <td className="p-3 text-center">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelect(c.id)}
                              className="h-3.5 w-3.5 rounded border-zinc-700 bg-zinc-900/40 text-primary focus:ring-primary/50 cursor-pointer"
                            />
                          </td>
                          <td className="p-2">
                            <select
                              value={c.entryType}
                              onChange={(e) => handleFieldChange(c.id, 'entryType', e.target.value)}
                              className="h-8 rounded border border-border/50 bg-input/40 text-xs px-1.5 text-foreground"
                            >
                              <option value="login">🔑 Login</option>
                              <option value="note">📝 Nota</option>
                              <option value="card">💳 Tarjeta</option>
                              <option value="identity">👤 Identidad</option>
                              <option value="contact">👥 Contacto</option>
                            </select>
                          </td>
                          <td className="p-2">
                            <div className="space-y-1">
                              <Input
                                value={c.title}
                                onChange={(e) => handleFieldChange(c.id, 'title', e.target.value)}
                                className="h-8 rounded bg-input/40 text-xs px-2"
                              />
                              <div className="text-[9px] text-muted-foreground/60 truncate font-mono max-w-[200px]" title={c.rawSource}>
                                Fuente: {c.rawSource}
                              </div>
                            </div>
                          </td>
                          <td className="p-2">
                            <Input
                              value={c.entryType === 'identity' ? c.idDocumentNumber || '' : c.entryType === 'contact' ? c.phone || c.username : c.username}
                              onChange={(e) =>
                                handleFieldChange(
                                  c.id,
                                  c.entryType === 'identity' ? 'idDocumentNumber' : c.entryType === 'contact' ? 'phone' : 'username',
                                  e.target.value
                                )
                              }
                              disabled={c.entryType === 'note'}
                              placeholder={c.entryType === 'note' ? '—' : ''}
                              className="h-8 rounded bg-input/40 text-xs font-mono px-2"
                            />
                          </td>
                          <td className="p-2">
                            <Input
                              type="text"
                              value={c.entryType === 'card' ? c.cardNumber || '' : c.entryType === 'note' ? '' : c.password}
                              onChange={(e) =>
                                handleFieldChange(c.id, c.entryType === 'card' ? 'cardNumber' : 'password', e.target.value)
                              }
                              disabled={c.entryType === 'note' || c.entryType === 'identity' || c.entryType === 'contact'}
                              placeholder={c.entryType === 'note' ? '(Solo nota)' : ''}
                              className="h-8 rounded bg-input/40 text-xs font-mono px-2"
                            />
                          </td>
                          <td className="p-2">
                            <Input
                              value={c.entryType === 'note' ? c.notes : c.url}
                              onChange={(e) => handleFieldChange(c.id, c.entryType === 'note' ? 'notes' : 'url', e.target.value)}
                              className="h-8 rounded bg-input/40 text-xs px-2"
                            />
                          </td>
                          <td className="p-3 text-center shrink-0">
                            {getConfidenceBadge(c.confidence)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 flex gap-2.5 items-start">
                <AlertCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <p className="text-[11px] text-amber-300/80 leading-normal">
                  Revisión obligatoria: el analizador automático es un asistente heurístico. Por favor, verifica y corrige las celdas directamente en la tabla antes de pulsar importar para guardar los elementos en tu almacén.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-4 py-3 md:px-6 md:py-4 border-t border-border/40 bg-card/30 shrink-0">
          <Button
            variant="ghost"
            onClick={() => onOpenChange(false)}
            className="rounded-lg px-4 h-10 text-xs font-semibold"
          >
            Cancelar
          </Button>
          {step === 1 ? (
            <Button onClick={handleAnalyze} className="rounded-lg px-6 h-10 text-xs font-semibold">
              <Smartphone className="h-4 w-4 mr-1.5" />
              Analizar texto
            </Button>
          ) : (
            <Button onClick={handleConfirmImport} className="rounded-lg px-6 h-10 text-xs font-semibold">
              <CheckCircle className="h-4 w-4 mr-1.5" />
              Importar {selectedIds.size} seleccionadas
            </Button>
          )}
        </div>

      </DialogContent>
    </Dialog>
  )
}
