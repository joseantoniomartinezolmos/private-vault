import { useEffect, useRef, useCallback } from 'react'

const EVENTS = ['mousedown', 'keydown', 'touchstart', 'scroll'] as const

/**
 * Bloqueo automático por inactividad resistente a suspensión de iOS/móvil/portátil:
 * combina setTimeout con marca temporal real (Date.now()) verificada al volver de suspensión/segundo plano.
 */
export function useAutoLock(idleMs: number, onLock: () => void, enabled: boolean) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastActivityRef = useRef<number>(Date.now())

  const reset = useCallback(() => {
    if (!enabled) return
    lastActivityRef.current = Date.now()
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(onLock, idleMs)
  }, [enabled, idleMs, onLock])

  useEffect(() => {
    if (!enabled) {
      if (timer.current) clearTimeout(timer.current)
      return
    }
    reset()

    const checkWallClock = () => {
      if (Date.now() - lastActivityRef.current >= idleMs) {
        if (timer.current) clearTimeout(timer.current)
        onLock()
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkWallClock()
      }
    }

    for (const ev of EVENTS) {
      window.addEventListener(ev, reset, { passive: true })
    }
    window.addEventListener('focus', checkWallClock)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      if (timer.current) clearTimeout(timer.current)
      for (const ev of EVENTS) {
        window.removeEventListener(ev, reset)
      }
      window.removeEventListener('focus', checkWallClock)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, idleMs, onLock, reset])
}
