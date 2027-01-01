import { useState, useMemo, useEffect } from 'react'
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet'
import { Button } from '@/components/ui/button'
import { evaluateVaultHealth, getEntryAgeDays } from '@/lib/passwordHealth'
import { evaluateMasterPassword, isPasswordStrengthReady, subscribePasswordStrengthReady } from '@/lib/passwordStrength'
import { checkEntriesForBreaches, type BreachCheckResult } from '@/lib/breachCheck'
import type { VaultEntry } from './types'
import { ShieldAlert, Copy, ChevronDown, ChevronUp, RefreshCw, AlertTriangle, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { copySecret } from '@/lib/clipboard'
import { HelpButton } from './HelpButton'

interface PasswordHealthPanelProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  entries: VaultEntry[]
  onEditEntry: (entry: VaultEntry) => void
  inline?: boolean
}

export function PasswordHealthPanel({ open = false, onOpenChange, entries, onEditEntry, inline = false }: PasswordHealthPanelProps) {
  const [expandedSection, setExpandedSection] = useState<string | null>(null)
  const [isCheckingBreaches, setIsCheckingBreaches] = useState(false)
  const [breachProgress, setBreachProgress] = useState({ done: 0, total: 0 })
  const [breachResults, setBreachResults] = useState<BreachCheckResult[]>([])
  const [breachFailedCount, setBreachFailedCount] = useState(0)
  const [breachErrorMessage, setBreachErrorMessage] = useState<string | null>(null)
  const [hasScannedBreaches, setHasScannedBreaches] = useState(false)
  const [zxcvbnReady, setZxcvbnReady] = useState<boolean>(() => isPasswordStrengthReady())

  // Suscribirse a la carga perezosa de @zxcvbn-ts para recalcular inmediatamente el informe real
  useEffect(() => {
    if (zxcvbnReady) return
    return subscribePasswordStrengthReady(() => {
      setZxcvbnReady(true)
    })
  }, [zxcvbnReady])

  // Invalidar resultados de brechas anteriores si cambian las contraseñas
  const passwordsSignature = useMemo(
    () =>
      entries
        .filter((e) => !e.deletedAt && (e.entryType === 'login' || !e.entryType))
        .map((e) => `${e.id}:${e.password.length}:${e.updatedAt || ''}`)
        .join('|'),
    [entries],
  )

  useEffect(() => {
    setBreachResults([])
    setBreachFailedCount(0)
    setBreachErrorMessage(null)
    setHasScannedBreaches(false)
  }, [passwordsSignature])

  const loginEntries = useMemo(() => {
    return entries.filter((e) => !e.deletedAt && (e.entryType === 'login' || !e.entryType))
  }, [entries])

  const breachedIdSet = useMemo(() => new Set(breachResults.map((b) => b.entryId)), [breachResults])

  // Evaluate health (recomputes automatically once zxcvbn finishes lazy loading and when breach results arrive)
  const report = useMemo(() => {
    const scorePassword = (pw: string) => evaluateMasterPassword(pw).score
    return evaluateVaultHealth(entries as any[], scorePassword, breachedIdSet)
  }, [entries, zxcvbnReady, breachedIdSet])

  const toggleSection = (section: string) => {
    setExpandedSection(expandedSection === section ? null : section)
  }

  const runBreachCheck = async () => {
    const withPasswords = loginEntries.filter((e) => Boolean(e.password && e.password.trim()))
    if (withPasswords.length === 0) {
      toast.info('No hay contraseñas de inicio de sesión para comprobar.')
      return
    }
    setIsCheckingBreaches(true)
    setBreachFailedCount(0)
    setBreachErrorMessage(null)
    setBreachProgress({ done: 0, total: withPasswords.length })
    try {
      const summary = await checkEntriesForBreaches(
        withPasswords.map((e) => ({ id: e.id, password: e.password })),
        (done, total) => setBreachProgress({ done, total }),
      )
      const breached = summary.results.filter((r) => r.count > 0).sort((a, b) => b.count - a.count)
      setBreachResults(breached)
      setBreachFailedCount(summary.failedCount)
      setBreachErrorMessage(summary.errorMessage || null)
      setHasScannedBreaches(summary.checkedCount > 0)

      if (summary.checkedCount === 0 && summary.failedCount > 0) {
        toast.error(
          `No se pudo completar la comprobación (${summary.errorMessage || 'sin conexión con Have I Been Pwned'}).`
        )
      } else if (summary.failedCount > 0) {
        toast.warning(
          `Comprobación parcial: ${summary.checkedCount} revisadas, ${summary.failedCount} fallaron por red. Encontradas ${breached.length} filtradas.`
        )
      } else if (breached.length > 0) {
        toast.warning(`Comprobación finalizada: ¡se encontraron ${breached.length} contraseñas filtradas!`)
      } else {
        toast.success(`Comprobación finalizada (${summary.checkedCount} revisadas): ¡ninguna contraseña filtrada encontrada!`)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al comprobar filtraciones'
      setBreachErrorMessage(msg)
      toast.error(msg)
    } finally {
      setIsCheckingBreaches(false)
    }
  }

  const scoreColor =
    report.totalEntries === 0
      ? 'text-muted-foreground'
      : report.score < 40
      ? 'text-destructive'
      : report.score < 70
      ? 'text-orange-500'
      : 'text-primary'

  const scoreBg =
    report.totalEntries === 0
      ? 'bg-muted/40'
      : report.score < 40
      ? 'bg-destructive/10'
      : report.score < 70
      ? 'bg-orange-500/10'
      : 'bg-primary/10'

  const handleCopy = async (val: string) => {
    const result = await copySecret(val)
    if (result.ok) {
      toast.success('Contraseña copiada (se limpiará automáticamente en 30s)')
    }
  }

  const findEntry = (id: string) => entries.find((e) => e.id === id)

  const content = (
    <div className="space-y-6">
      {/* Score Gauge */}
      <div className="flex flex-col items-center justify-center rounded-2xl border border-border bg-background/50 p-6 text-center">
        <div className={`flex h-20 w-20 items-center justify-center rounded-full ${scoreBg} ${scoreColor} text-3xl font-bold`}>
          {report.totalEntries === 0 ? '—' : report.score}
        </div>
        <h4 className="mt-3 text-sm font-semibold text-foreground">Puntuación de Seguridad</h4>
        <p className="mt-1 text-xs text-muted-foreground">
          {report.totalEntries === 0
            ? 'Aún no tienes contraseñas de inicio de sesión para analizar.'
            : report.score === 100
            ? '¡Excelente! Todas tus contraseñas son seguras, únicas y vigentes.'
            : `${report.healthyCount} de ${report.totalEntries} contraseñas son saludables.`}
        </p>
        {!zxcvbnReady && report.totalEntries > 0 && (
          <p className="mt-1.5 text-[10px] text-muted-foreground/80">
            Cargando motor de diccionario zxcvbn…
          </p>
        )}
      </div>

      {/* Sections */}
      <div className="space-y-3">
        {/* Duplicates */}
        <div className="rounded-xl border border-border bg-card/60 overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('duplicate')}
            className="flex w-full items-center justify-between p-4 text-left transition-colors hover:bg-accent"
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className={`h-2.5 w-2.5 rounded-full ${report.duplicateGroups.length > 0 ? 'bg-destructive' : 'bg-primary'}`} />
              Contraseñas duplicadas
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{report.duplicateGroups.length} grupos</span>
              {expandedSection === 'duplicate' ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </div>
          </button>
          {expandedSection === 'duplicate' && (
            <div className="border-t border-border bg-background/30 p-4 space-y-4">
              {report.duplicateGroups.length === 0 ? (
                <p className="text-xs text-muted-foreground">No tienes contraseñas reutilizadas. ¡Excelente!</p>
              ) : (
                report.duplicateGroups.map((group, groupIdx) => (
                  <div key={groupIdx} className="space-y-1.5 rounded-lg border border-border/40 p-2.5 bg-background/20">
                    <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">Grupo {groupIdx + 1}</p>
                    <div className="space-y-1">
                      {group.map((id) => {
                        const entry = findEntry(id)
                        if (!entry) return null
                        return (
                          <div key={id} className="flex items-center justify-between text-xs py-1">
                            <button
                              type="button"
                              onClick={() => {
                                onEditEntry(entry)
                                onOpenChange?.(false)
                              }}
                              className="truncate text-left font-medium text-foreground hover:underline"
                            >
                              {entry.title} <span className="text-muted-foreground font-normal">({entry.username || 'sin usuario'})</span>
                            </button>
                            <Button size="sm" variant="ghost" className="h-6 w-6 p-0 no-min-h" onClick={() => void handleCopy(entry.password)}>
                              <Copy className="h-3 w-3" />
                            </Button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Weak & Empty */}
        <div className="rounded-xl border border-border bg-card/60 overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('weak')}
            className="flex w-full items-center justify-between p-4 text-left transition-colors hover:bg-accent"
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className={`h-2.5 w-2.5 rounded-full ${(report.weakEntryIds.length + report.emptyPasswordIds.length) > 0 ? 'bg-destructive' : 'bg-primary'}`} />
              Contraseñas débiles o vacías
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{report.weakEntryIds.length + report.emptyPasswordIds.length} contraseñas</span>
              {expandedSection === 'weak' ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </div>
          </button>
          {expandedSection === 'weak' && (
            <div className="border-t border-border bg-background/30 p-4 space-y-2">
              {report.weakEntryIds.length === 0 && report.emptyPasswordIds.length === 0 ? (
                <p className="text-xs text-muted-foreground">No tienes contraseñas débiles ni vacías. ¡Buen trabajo!</p>
              ) : (
                <>
                  {report.emptyPasswordIds.map((id) => {
                    const entry = findEntry(id)
                    if (!entry) return null
                    return (
                      <div key={id} className="flex items-center justify-between text-xs py-1.5 border-b border-border/40 last:border-0">
                        <button
                          type="button"
                          onClick={() => {
                            onEditEntry(entry)
                            onOpenChange?.(false)
                          }}
                          className="truncate text-left font-medium text-foreground hover:underline"
                        >
                          {entry.title} <span className="text-muted-foreground font-normal">({entry.username || 'sin usuario'})</span>
                        </button>
                        <span className="text-[10px] text-destructive bg-destructive/10 rounded px-1.5 py-0.5 font-mono shrink-0">
                          Sin contraseña
                        </span>
                      </div>
                    )
                  })}
                  {report.weakEntryIds.map((id) => {
                    const entry = findEntry(id)
                    if (!entry) return null
                    const strength = evaluateMasterPassword(entry.password)
                    return (
                      <div key={id} className="flex items-center justify-between text-xs py-1.5 border-b border-border/40 last:border-0">
                        <button
                          type="button"
                          onClick={() => {
                            onEditEntry(entry)
                            onOpenChange?.(false)
                          }}
                          className="truncate text-left font-medium text-foreground hover:underline"
                        >
                          {entry.title} <span className="text-muted-foreground font-normal">({entry.username || 'sin usuario'})</span>
                        </button>
                        <span className="text-[10px] text-destructive bg-destructive/10 rounded px-1.5 py-0.5 font-mono shrink-0">
                          {strength.label}
                        </span>
                      </div>
                    )
                  })}
                </>
              )}
            </div>
          )}
        </div>

        {/* Old (>180 días) */}
        <div className="rounded-xl border border-border bg-card/60 overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('old')}
            className="flex w-full items-center justify-between p-4 text-left transition-colors hover:bg-accent"
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className={`h-2.5 w-2.5 rounded-full ${report.oldEntryIds.length > 0 ? 'bg-orange-500' : 'bg-primary'}`} />
              Contraseñas antiguas (&gt; 180 días)
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{report.oldEntryIds.length} contraseñas</span>
              {expandedSection === 'old' ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </div>
          </button>
          {expandedSection === 'old' && (
            <div className="border-t border-border bg-background/30 p-4 space-y-2">
              {report.oldEntryIds.length === 0 ? (
                <p className="text-xs text-muted-foreground">No tienes contraseñas con más de 180 días sin renovar.</p>
              ) : (
                report.oldEntryIds.map((id) => {
                  const entry = findEntry(id)
                  if (!entry) return null
                  const days = getEntryAgeDays(entry)
                  return (
                    <div key={id} className="flex items-center justify-between text-xs py-1.5 border-b border-border/40 last:border-0">
                      <button
                        type="button"
                        onClick={() => {
                          onEditEntry(entry)
                          onOpenChange?.(false)
                        }}
                        className="truncate text-left font-medium text-foreground hover:underline"
                      >
                        {entry.title} <span className="text-muted-foreground font-normal">({entry.username || 'sin usuario'})</span>
                      </button>
                      {days !== null && (
                        <span className="text-[10px] text-orange-400 bg-orange-500/10 rounded px-1.5 py-0.5 font-mono shrink-0">
                          {days} días
                        </span>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          )}
        </div>

        {/* Missing 2FA/TOTP (informativo) */}
        <div className="rounded-xl border border-border bg-card/60 overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('totp')}
            className="flex w-full items-center justify-between p-4 text-left transition-colors hover:bg-accent"
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
              Cuentas sin 2FA / TOTP guardado
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{report.noTotpEntryIds.length} cuentas</span>
              {expandedSection === 'totp' ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </div>
          </button>
          {expandedSection === 'totp' && (
            <div className="border-t border-border bg-background/30 p-4 space-y-2 max-h-60 overflow-y-auto">
              {report.noTotpEntryIds.length === 0 ? (
                <p className="text-xs text-muted-foreground">Todas tus cuentas tienen un secreto 2FA/TOTP configurado.</p>
              ) : (
                <>
                  <p className="text-[11px] text-muted-foreground pb-1">
                    Recomendación opcional: añade el código 2FA (TOTP) a tus cuentas críticas (correo, banca, redes) para mayor protección.
                  </p>
                  {report.noTotpEntryIds.slice(0, 50).map((id) => {
                    const entry = findEntry(id)
                    if (!entry) return null
                    return (
                      <div key={id} className="flex items-center justify-between text-xs py-1 border-b border-border/40 last:border-0">
                        <button
                          type="button"
                          onClick={() => {
                            onEditEntry(entry)
                            onOpenChange?.(false)
                          }}
                          className="truncate text-left font-medium text-foreground hover:underline"
                        >
                          {entry.title} <span className="text-muted-foreground font-normal">({entry.username || 'sin usuario'})</span>
                        </button>
                      </div>
                    )
                  })}
                  {report.noTotpEntryIds.length > 50 && (
                    <p className="text-[10px] text-muted-foreground pt-1">
                      …y {report.noTotpEntryIds.length - 50} más.
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>

        {/* Breached Passwords */}
        <div className="rounded-xl border border-border bg-card/60 overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('breached')}
            className="flex w-full items-center justify-between p-4 text-left transition-colors hover:bg-accent"
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className={`h-2.5 w-2.5 rounded-full ${breachResults.length > 0 ? 'bg-destructive' : breachFailedCount > 0 ? 'bg-orange-500' : 'bg-primary'}`} />
              Contraseñas filtradas
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>{breachResults.length} contraseñas</span>
              {expandedSection === 'breached' ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </div>
          </button>
          {expandedSection === 'breached' && (
            <div className="border-t border-border bg-background/30 p-4 space-y-4">
              <div className="space-y-3">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Comprueba si tus contraseñas han sido filtradas en violaciones de seguridad conocidas (vía API segura de HaveIBeenPwned usando K-Anonymity local, sin enviar contraseñas en claro).
                </p>
                <Button
                  size="sm"
                  className="w-full flex items-center justify-center gap-2"
                  onClick={() => void runBreachCheck()}
                  disabled={isCheckingBreaches || loginEntries.length === 0}
                >
                  <RefreshCw className={`h-4 w-4 ${isCheckingBreaches ? 'animate-spin' : ''}`} />
                  {isCheckingBreaches ? 'Comprobando…' : 'Comprobar filtraciones'}
                </Button>
                {isCheckingBreaches && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-muted-foreground">
                      <span>Comprobando contraseñas...</span>
                      <span>{breachProgress.done} / {breachProgress.total}</span>
                    </div>
                    <div className="w-full bg-border rounded-full h-1">
                      <div
                        className="bg-primary h-1 rounded-full transition-all duration-300"
                        style={{ width: `${breachProgress.total > 0 ? (breachProgress.done / breachProgress.total) * 100 : 0}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {breachFailedCount > 0 && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 flex items-start gap-2 text-xs text-amber-200">
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <strong>Comprobación incompleta:</strong> no se pudieron verificar {breachFailedCount} contraseñas
                    {breachErrorMessage ? ` (${breachErrorMessage})` : ''}. Comprueba tu conexión e inténtalo de nuevo.
                  </div>
                </div>
              )}

              {breachResults.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-border/40">
                  <p className="text-xs font-semibold text-destructive">¡Contraseñas en peligro encontradas! Pulsa una entrada para cambiarla:</p>
                  {breachResults.map(({ entryId, count }) => {
                    const entry = findEntry(entryId)
                    if (!entry) return null
                    return (
                      <div key={entryId} className="flex items-center justify-between text-xs py-1 border-b border-border/40 last:border-0">
                        <button
                          type="button"
                          onClick={() => {
                            onEditEntry(entry)
                            onOpenChange?.(false)
                          }}
                          className="truncate text-left font-medium text-foreground hover:underline"
                        >
                          {entry.title}
                        </button>
                        <span className="text-[10px] text-destructive bg-destructive/10 rounded px-1.5 py-0.5 font-mono shrink-0">
                          Filtrada {count.toLocaleString()} veces
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
              {!isCheckingBreaches && breachResults.length === 0 && breachFailedCount === 0 && (
                <p className="text-xs text-muted-foreground pt-1">
                  {hasScannedBreaches
                    ? 'Comprobación completada: ninguna contraseña filtrada encontrada.'
                    : 'No hay resultados cargados. Pulsa el botón superior para realizar la comprobación.'}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )

  if (inline) {
    return (
      <div className="w-full max-w-2xl mx-auto bg-card border border-border/60 rounded-2xl p-6 shadow-xl">
        <div className="flex items-center gap-2 mb-2">
          <ShieldAlert className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-bold text-foreground">Salud de contraseñas</h2>
          <HelpButton
            title="Salud de Contraseñas"
            description="Analiza la calidad y seguridad de las contraseñas de inicio de sesión (excluyendo notas, tarjetas e identidades):\n\n- Puntuación de seguridad: proporción de contraseñas fuertes, únicas y vigentes.\n- Duplicadas: contraseñas repetidas en varias cuentas.\n- Débiles o vacías: contraseñas cortas, comunes o sin asignar (evaluadas localmente con zxcvbn).\n- Filtradas: comprueba hashes parciales (K-Anonymity) contra Have I Been Pwned sin enviar tu contraseña."
          />
        </div>
        <p className="text-xs text-muted-foreground mb-6">
          Análisis local de seguridad y comprobación privada de filtraciones.
        </p>
        {content}
      </div>
    )
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="h-dvh w-full max-w-none overflow-y-auto border-l border-border bg-card pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] sm:h-dvh sm:max-w-md sm:rounded-l-lg">
        <SheetHeader className="px-6">
          <SheetTitle className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-primary" />
            <span>Salud de contraseñas</span>
            <HelpButton
              title="Salud de contraseñas"
              description="Las comprobaciones se realizan mediante K-Anonymity: tu navegador calcula el hash SHA-1 y envía solo sus primeros 5 caracteres a HaveIBeenPwned. Tu contraseña completa nunca sale de tu dispositivo."
            />
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            Análisis local de seguridad y comprobación privada de filtraciones.
          </SheetDescription>
        </SheetHeader>
        <div className="px-6 pb-8 pt-4">
          {content}
        </div>
      </SheetContent>
    </Sheet>
  )
}
