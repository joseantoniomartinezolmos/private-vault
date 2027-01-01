import { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type { ImportPreviewReport, ParseResult } from '@/lib/csv'
import { Shield, Folder, AlertTriangle, CheckCircle, FileText, Download } from 'lucide-react'

interface ImportPreviewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  parseResult: ParseResult | null
  existingFolderNames?: string[]
  potentialDuplicatesCount?: number
  onConfirm: (downloadBackupBefore: boolean) => Promise<void>
}

const TYPE_LABELS: Record<string, string> = {
  login: '🔑 Logins',
  note: '📝 Notas seguras',
  card: '💳 Tarjetas',
  identity: '👤 Identidades',
  wifi: '📶 Wi-Fi',
  contact: '👥 Contactos',
}

export function ImportPreviewDialog({
  open,
  onOpenChange,
  parseResult,
  existingFolderNames = [],
  potentialDuplicatesCount,
  onConfirm,
}: ImportPreviewDialogProps) {
  const [downloadBackup, setDownloadBackup] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)

  if (!parseResult) return null
  const { report, entries } = parseResult
  const existingSet = new Set(existingFolderNames.map((n) => n.trim().toLowerCase()))
  const newFolders = report.foldersToCreate.filter((n) => !existingSet.has(n.trim().toLowerCase()))
  const duplicateCount = potentialDuplicatesCount ?? report.potentialDuplicatesCount ?? 0

  const handleConfirmClick = async () => {
    setIsSubmitting(true)
    try {
      await onConfirm(downloadBackup)
      onOpenChange(false)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => { if (!isSubmitting) onOpenChange(nextOpen) }}>
      <DialogContent className="max-w-xl max-h-[88vh] overflow-y-auto bg-zinc-950 border border-zinc-800 text-zinc-100 rounded-xl p-6 space-y-5 custom-scrollbar">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <Shield className="h-5 w-5 text-primary shrink-0" />
            <DialogTitle className="text-lg font-bold text-foreground">
              Vista previa de importación ({report.format})
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground pt-1">
            Revisa el resumen de elementos y carpetas antes de incorporarlos a tu caja fuerte.
          </DialogDescription>
        </DialogHeader>

        {/* Metric summary pills */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          <div className="bg-zinc-900/80 border border-zinc-800/80 rounded-xl p-2.5">
            <div className="text-xl font-bold text-foreground">{report.validEntries}</div>
            <div className="text-[11px] text-muted-foreground font-medium">Entradas válidas</div>
          </div>
          <div className="bg-zinc-900/80 border border-zinc-800/80 rounded-xl p-2.5">
            <div className="text-xl font-bold text-primary">{report.foldersToCreate.length}</div>
            <div className="text-[11px] text-muted-foreground font-medium">Carpetas</div>
          </div>
          <div className="bg-zinc-900/80 border border-zinc-800/80 rounded-xl p-2.5">
            <div className="text-xl font-bold text-zinc-400">{report.totalRows}</div>
            <div className="text-[11px] text-muted-foreground font-medium">Filas totales</div>
          </div>
          <div className="bg-zinc-900/80 border border-zinc-800/80 rounded-xl p-2.5">
            <div className={`text-xl font-bold ${report.skippedRows.length > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
              {report.skippedRows.length}
            </div>
            <div className="text-[11px] text-muted-foreground font-medium">Omitidas/Avisos</div>
          </div>
        </div>

        {/* Breakdown by Type */}
        <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-xl p-3.5 space-y-2">
          <div className="flex items-center justify-between text-xs font-semibold text-zinc-300">
            <span>Desglose por tipo de entrada (separación estricta):</span>
            {duplicateCount > 0 && (
              <span className="text-[11px] font-normal text-amber-400">
                {duplicateCount} posibles duplicados detectados
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {Object.entries(report.byType)
              .filter(([, count]) => count > 0)
              .map(([type, count]) => (
                <Badge key={type} variant="secondary" className="text-xs font-medium px-2.5 py-1 bg-zinc-800 text-zinc-200">
                  {TYPE_LABELS[type] || type}: <strong className="ml-1 text-primary">{count}</strong>
                </Badge>
              ))}
          </div>
        </div>

        {/* Sample entries preview so user can verify notes vs passwords before importing */}
        {entries.length > 0 && (
          <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-xl p-3.5 space-y-2">
            <div className="text-xs font-semibold text-zinc-300">
              Muestra de entradas detectadas (primeras {Math.min(entries.length, 4)}):
            </div>
            <div className="space-y-1.5 text-[11px]">
              {entries.slice(0, 4).map((e, i) => (
                <div key={i} className="flex items-center justify-between gap-2 rounded-lg bg-zinc-950/60 border border-zinc-800/60 px-2.5 py-1.5">
                  <div className="min-w-0 flex items-center gap-2">
                    <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                      {TYPE_LABELS[e.entryType || 'login'] || e.entryType}
                    </span>
                    <span className="truncate font-medium text-zinc-200">{e.title || 'Sin título'}</span>
                  </div>
                  <span className="truncate text-zinc-400 font-mono text-[10px] max-w-[180px]">
                    {e.entryType === 'note'
                      ? (e.notes ? `${e.notes.slice(0, 32)}${e.notes.length > 32 ? '…' : ''}` : 'Nota')
                      : e.entryType === 'card'
                      ? (e.cardNumber ? `•••• ${e.cardNumber.replace(/\D/g, '').slice(-4)}` : 'Tarjeta')
                      : e.username || e.url || '—'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Folders to create */}
        {newFolders.length > 0 && (
          <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
              <Folder className="h-4 w-4 text-primary" />
              <span>Carpetas nuevas que se crearán ({newFolders.length}):</span>
            </div>
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto custom-scrollbar">
              {newFolders.map((fName) => (
                <span
                  key={fName}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs bg-zinc-800/90 text-zinc-300 border border-zinc-700/50"
                >
                  <Folder className="h-3 w-3 text-primary/70" />
                  {fName}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Manual Warnings & Limitations */}
        {report.manualWarnings && report.manualWarnings.length > 0 && (
          <div className="bg-amber-950/30 border border-amber-500/30 rounded-xl p-3 space-y-1.5 text-xs text-amber-200">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
              <span>Avisos del formato de origen</span>
            </div>
            {report.manualWarnings.map((warn, i) => (
              <p key={i} className="text-[11px] text-amber-300/80 leading-relaxed pl-6">
                {warn}
              </p>
            ))}
          </div>
        )}

        {/* Skipped rows / warnings */}
        {report.skippedRows.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-zinc-400">Detalle de filas omitidas ({report.skippedRows.length}):</div>
            <div className="max-h-28 overflow-y-auto space-y-1 bg-zinc-900/60 border border-zinc-800 rounded-lg p-2 custom-scrollbar text-[11px] text-zinc-400">
              {report.skippedRows.map((s, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <span className="font-mono text-zinc-500 shrink-0">Fila {s.row}:</span>
                  <span className="truncate">{s.reason}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Safety Backup Checkbox */}
        <div className="pt-2 border-t border-zinc-800/80">
          <label className="flex items-center gap-3 p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 hover:border-zinc-700 cursor-pointer transition-colors">
            <input
              type="checkbox"
              checked={downloadBackup}
              onChange={(e) => setDownloadBackup(e.target.checked)}
              className="h-4 w-4 rounded accent-primary bg-zinc-800 border-zinc-700 cursor-pointer"
            />
            <div className="text-xs">
              <div className="font-semibold text-zinc-200 flex items-center gap-1.5">
                <Download className="h-3.5 w-3.5 text-primary" />
                Descargar copia cifrada de seguridad previa (Recomendado)
              </div>
              <div className="text-[11px] text-zinc-400">
                Guarda un respaldo del estado actual de tu caja fuerte antes de aplicar los cambios.
              </div>
            </div>
          </label>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            disabled={isSubmitting}
            onClick={() => onOpenChange(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={isSubmitting}
            onClick={handleConfirmClick}
            className="bg-primary text-primary-foreground font-semibold px-5"
          >
            {isSubmitting ? 'Importando...' : `Confirmar e importar (${report.validEntries})`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
