import { useState, useMemo } from 'react'
import type { VaultEntry, VaultFolder } from '../../lib/types'
import {
  type ExportFormatId,
  exportVault,
  triggerFileDownload,
} from '../../lib/export'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '../ui/dialog'
import { Button } from '../ui/button'
import {
  Download,
  AlertTriangle,
  CheckCircle2,
  FileJson,
  FileSpreadsheet,
  FileText,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import { toast } from 'sonner'

interface ExportModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  entries: VaultEntry[]
  folders?: VaultFolder[]
  username?: string
  onExportEncryptedBackup?: () => Promise<boolean> | void
}

interface FormatOption {
  id: ExportFormatId
  title: string
  badge?: string
  description: string
  icon: typeof FileJson
}

const FORMAT_OPTIONS: FormatOption[] = [
  {
    id: 'bitwarden-json',
    title: 'Bitwarden JSON',
    badge: 'Recomendado (Sin pérdidas)',
    description: 'Incluye logins, notas seguras, tarjetas, identidades, carpetas y campos personalizados.',
    icon: FileJson,
  },
  {
    id: 'nordpass-csv',
    title: 'NordPass CSV',
    badge: '24 Columnas',
    description: 'Formato CSV nativo de NordPass con tipo de entrada, carpetas y campos personalizados.',
    icon: FileSpreadsheet,
  },
  {
    id: 'apple-csv',
    title: 'Apple Passwords CSV',
    description: 'Compatible con la app Contraseñas de Apple (iPhone, iPad, Mac). Solo admite credenciales.',
    icon: FileSpreadsheet,
  },
  {
    id: 'google-csv',
    title: 'Google Chrome CSV',
    description: 'Formato estándar de Google Passwords. Se divide automáticamente si supera 3.000 entradas.',
    icon: FileSpreadsheet,
  },
  {
    id: 'bitwarden-csv',
    title: 'Bitwarden CSV',
    description: 'Formato CSV para Bitwarden (exclusivamente logins y notas seguras).',
    icon: FileSpreadsheet,
  },
  {
    id: 'generic-csv',
    title: 'CSV Universal',
    badge: 'KeePass / 1Password / Proton',
    description: 'CSV estándar con columna de tipo para migrar a 1Password, KeePassXC, Proton Pass, Dashlane o LastPass sin mezclar notas y claves.',
    icon: FileSpreadsheet,
  },
  {
    id: 'plain-text',
    title: 'Texto Plano Estructurado (.txt)',
    description: 'Informe completo legible con todas las entradas desglosadas por campos para lectura o impresión.',
    icon: FileText,
  },
]

export function ExportModal({
  open,
  onOpenChange,
  entries,
  folders = [],
  username = 'user',
  onExportEncryptedBackup,
}: ExportModalProps) {
  const [selectedFormat, setSelectedFormat] = useState<ExportFormatId>('bitwarden-json')
  const [showOmissions, setShowOmissions] = useState(false)
  const [isExporting, setIsExporting] = useState(false)

  const activeEntries = useMemo(
    () => (open ? entries.filter((e) => !e.deletedAt) : []),
    [open, entries],
  )

  // Compute live report for selected format
  const report = useMemo(() => {
    if (!open) return null
    try {
      return exportVault(selectedFormat, {
        entries: activeEntries,
        folders,
        username,
      })
    } catch {
      return null
    }
  }, [open, selectedFormat, activeEntries, folders, username])

  const handleExecuteExport = async () => {
    if (!report) {
      toast.error('Error al generar la exportación.')
      return
    }

    setIsExporting(true)
    try {
      for (let i = 0; i < report.files.length; i++) {
        await triggerFileDownload(report.files[i])
        if (i + 1 < report.files.length) {
          await new Promise((r) => setTimeout(r, 350))
        }
      }
      toast.success(
        report.files.length === 1
          ? `Archivo exportado: ${report.files[0].filename}`
          : `${report.files.length} archivos exportados con éxito`
      )
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Error al descargar archivo')
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-0 overflow-hidden bg-card border-border/80 text-foreground">
        <DialogHeader className="p-6 pb-4 border-b border-border/60">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
              <Download className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold">Exportación de Credenciales</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Exporta tus entradas a formatos estándar compatibles con otros gestores de contraseñas.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {onExportEncryptedBackup && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs">
                <span className="font-semibold text-emerald-300 block">
                  ¿Solo necesitas una copia de seguridad para restaurar en Private Vault?
                </span>
                <span className="text-[11px] text-emerald-200/80">
                  Descarga una copia cifrada E2EE sin exponer contraseñas en texto plano.
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isExporting}
                onClick={async () => {
                  setIsExporting(true)
                  try {
                    await onExportEncryptedBackup()
                  } finally {
                    setIsExporting(false)
                  }
                }}
                className="shrink-0 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/20"
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Copia Cifrada (.json)
              </Button>
            </div>
          )}

          {/* Selector de formato */}
          <div className="space-y-3">
            <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Selecciona el formato de exportación:
            </label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {FORMAT_OPTIONS.map((opt) => {
                const Icon = opt.icon
                const isSelected = selectedFormat === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedFormat(opt.id)}
                    className={`text-left p-3.5 rounded-xl border transition-all flex flex-col justify-between ${
                      isSelected
                        ? 'border-primary bg-primary/10 ring-1 ring-primary shadow-sm'
                        : 'border-border/60 bg-card/60 hover:border-border hover:bg-accent/30'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Icon className={`h-4 w-4 shrink-0 ${isSelected ? 'text-primary' : 'text-muted-foreground'}`} />
                        <span className="font-semibold text-sm">{opt.title}</span>
                      </div>
                      {opt.badge && (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 whitespace-nowrap">
                          {opt.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-2 leading-relaxed">
                      {opt.description}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Resumen del informe de compatibilidad */}
          {report && (
            <div className="rounded-xl border border-border/60 bg-muted/30 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  Se exportarán {report.exportedCount} de {report.totalEntries} elementos
                </span>
                {report.files.length > 1 && (
                  <span className="text-amber-400 font-medium text-[11px]">
                    Dividido en {report.files.length} partes (&lt; 3.000 por archivo)
                  </span>
                )}
              </div>

              {report.omittedCount > 0 && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
                      {report.omittedCount} elementos no compatibles con este formato
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowOmissions(!showOmissions)}
                      className="text-[11px] text-amber-300 hover:underline flex items-center gap-1 font-medium"
                    >
                      {showOmissions ? 'Ocultar detalles' : 'Ver qué se omite'}
                      {showOmissions ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                    </button>
                  </div>

                  {showOmissions && (
                    <div className="max-h-36 overflow-y-auto divide-y divide-amber-500/20 text-[11px] text-amber-200/90 pt-1">
                      {report.omissions.map((om, idx) => (
                        <div key={idx} className="py-1.5 flex flex-col">
                          <span className="font-medium text-foreground">
                            {om.title} <span className="text-[10px] text-muted-foreground font-mono">({om.entryType})</span>
                          </span>
                          <span className="text-amber-300/80 text-[10px]">{om.reason}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Alerta de seguridad importante */}
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex gap-3 items-start">
            <ShieldAlert className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="space-y-1.5 text-xs">
              <span className="font-semibold text-rose-300 block">
                Aviso de seguridad crítico
              </span>
              <p className="text-rose-200/90 leading-relaxed text-[11px]">
                Este archivo contendrá tus contraseñas y datos en texto plano sin cifrar. No aplicamos escapes que alteren tus claves legítimas.
              </p>
              <ul className="list-disc list-inside text-rose-200/80 space-y-0.5 text-[11px] pt-1">
                <li><strong>No abras el CSV con Microsoft Excel</strong> (puede alterar números largos, ceros a la izquierda o símbolos de fórmulas).</li>
                <li>Mantenlo seguro en tu disco o en un pendrive cifrado mientras dura la migración.</li>
                <li><strong>Elimínalo permanentemente</strong> (papelera + vaciar papelera) tan pronto como hayas importado los datos en tu nuevo destino.</li>
              </ul>
            </div>
          </div>
        </div>

        <DialogFooter className="p-4 border-t border-border/60 bg-muted/20 flex items-center justify-between sm:justify-between">
          <Button variant="ghost" onClick={() => onOpenChange(false)} className="rounded-lg">
            Cancelar
          </Button>
          <Button
            onClick={() => void handleExecuteExport()}
            disabled={isExporting || !report || report.exportedCount === 0}
            className="rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 gap-2 shadow-sm"
          >
            <Download className="h-4 w-4" />
            {isExporting ? 'Exportando…' : `Descargar archivo${report && report.files.length > 1 ? 's' : ''}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
