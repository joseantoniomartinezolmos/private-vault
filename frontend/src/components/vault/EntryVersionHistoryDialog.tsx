import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { History, RotateCcw, Eye, EyeOff, Loader2, AlertTriangle } from 'lucide-react'
import { toast } from 'sonner'
import { importAesGcmKey } from '@/lib/crypto'
import { vaultStore } from '@/lib/store'
import type { VaultEntry } from './types'

interface EntryVersionHistoryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  entry: VaultEntry | null
  vaultKey: Uint8Array | null
  onRestored: (restored: VaultEntry) => void
}

type DecryptedVersionRow = {
  version: number
  created_at: string
  payload: Record<string, unknown> | null
  error?: string
}

export function EntryVersionHistoryDialog({
  open,
  onOpenChange,
  entry,
  vaultKey,
  onRestored,
}: EntryVersionHistoryDialogProps) {
  const [versions, setVersions] = useState<DecryptedVersionRow[]>([])
  const [loading, setLoading] = useState(false)
  const [restoringVersion, setRestoringVersion] = useState<number | null>(null)
  const [revealedVersion, setRevealedVersion] = useState<number | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !entry || !vaultKey) return
    let active = true
    setLoading(true)
    setErrorMsg(null)
    setRevealedVersion(null)

    void (async () => {
      try {
        const cryptoKey = await importAesGcmKey(vaultKey)
        const list = await vaultStore.getRecordVersions(cryptoKey, entry.id)
        if (!active) return
        setVersions(list)
      } catch (err) {
        if (!active) return
        setErrorMsg(err instanceof Error ? err.message : 'No se pudo cargar el historial de versiones')
      } finally {
        if (active) setLoading(false)
      }
    })()

    return () => {
      active = false
    }
  }, [open, entry?.id, vaultKey])

  const handleRestore = async (version: number) => {
    if (!entry || !vaultKey) return
    setRestoringVersion(version)
    try {
      const cryptoKey = await importAesGcmKey(vaultKey)
      const restored = await vaultStore.restoreRecordVersion(cryptoKey, entry.id, version)
      if ('title' in restored) {
        onRestored(restored)
      }
      toast.success(`Versión v${version} restaurada con éxito`)
      onOpenChange(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al restaurar versión')
    } finally {
      setRestoringVersion(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85vh] flex flex-col dialog-glass border border-border/40 text-foreground rounded-xl">
        <DialogHeader>
          <DialogTitle className="text-base font-bold flex items-center gap-2">
            <History className="h-5 w-5 text-primary" />
            <span>Historial de Versiones (E2EE)</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Instantáneas cifradas guardadas en el servidor para{' '}
            <strong className="text-foreground">{entry?.title || 'esta entrada'}</strong>.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 py-2">
          {loading ? (
            <div className="flex items-center justify-center py-8 gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <span>Descifrando versiones históricas...</span>
            </div>
          ) : errorMsg ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : versions.length === 0 ? (
            <div className="rounded-lg border border-border/40 bg-background/30 p-6 text-center text-xs text-muted-foreground">
              Aún no hay versiones anteriores registradas para esta entrada. Cada modificación guarda hasta 10 instantáneas automáticas.
            </div>
          ) : (
            versions.map((v) => {
              const title = typeof v.payload?.title === 'string' ? v.payload.title : 'Sin título'
              const username = typeof v.payload?.username === 'string' ? v.payload.username : ''
              const password = typeof v.payload?.password === 'string' ? v.payload.password : ''
              const isRevealed = revealedVersion === v.version

              return (
                <div
                  key={v.version}
                  className="rounded-lg border border-border/50 bg-background/40 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-bold text-foreground">Versión v{v.version}</span>
                      <span className="text-[11px] text-muted-foreground ml-2">
                        {new Date(v.created_at).toLocaleString()}
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!!v.error || restoringVersion !== null}
                      onClick={() => void handleRestore(v.version)}
                      className="h-7 px-2.5 text-[11px] border-primary/40 text-primary hover:bg-primary/10"
                    >
                      {restoringVersion === v.version ? (
                        <Loader2 className="h-3 w-3 animate-spin mr-1" />
                      ) : (
                        <RotateCcw className="h-3 w-3 mr-1" />
                      )}
                      Restaurar
                    </Button>
                  </div>

                  {v.error ? (
                    <div className="text-[11px] text-destructive font-mono">{v.error}</div>
                  ) : (
                    <div className="text-xs space-y-1 text-muted-foreground">
                      <div className="truncate">
                        <span className="text-foreground/70">Título:</span> {title}
                      </div>
                      {username && (
                        <div className="truncate font-mono">
                          <span className="text-foreground/70 font-sans">Usuario:</span> {username}
                        </div>
                      )}
                      {password && (
                        <div className="flex items-center gap-2 font-mono">
                          <span className="text-foreground/70 font-sans">Clave:</span>
                          <span className="truncate flex-1">
                            {isRevealed ? password : '••••••••••••'}
                          </span>
                          <button
                            type="button"
                            onClick={() => setRevealedVersion(isRevealed ? null : v.version)}
                            className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground"
                            title={isRevealed ? 'Ocultar' : 'Mostrar'}
                          >
                            {isRevealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
