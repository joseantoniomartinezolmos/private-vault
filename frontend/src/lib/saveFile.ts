/**
 * Helper multiplataforma para descargar o compartir archivos exportados/adjuntos.
 * - Capacitor Android/iOS nativo: escribe en cache, abre Share sheet y elimina el temporal de inmediato al finalizar.
 * - iPhone/iOS Safari PWA standalone: usa Web Share API con archivos si está disponible (evita quedarse atrapado en blob:).
 * - Web/Desktop: usa <a download> con revocación diferida para evitar carreras.
 */

function sanitizeFilename(name: string): string {
  const base = name.split(/[\\/]/).pop() || 'archivo'
  return base.replace(/[^\w.\- ()]/g, '_').slice(0, 140) || 'archivo'
}

function isIosStandalonePwa(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const standalone =
    (navigator as unknown as { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches
  return Boolean(isIos && standalone)
}

export async function saveOrDownloadFile(
  filename: string,
  data: Blob | string | Uint8Array,
  mimeType: string = 'application/octet-stream',
): Promise<void> {
  const safeName = sanitizeFilename(filename)
  const blob =
    data instanceof Blob
      ? data
      : typeof data === 'string'
        ? new Blob([data], { type: mimeType })
        : new Blob([data.slice().buffer], { type: mimeType })

  // 1. Capacitor nativo (Android / iOS)
  const cap = typeof window !== 'undefined' ? (window as any).Capacitor : undefined
  if (cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ])
    const buffer = await blob.arrayBuffer()
    const bytes = new Uint8Array(buffer)
    let binary = ''
    const chunkSize = 0x8000
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
    }
    const base64Data = btoa(binary)
    const tempPath = `pv-export-${Date.now()}-${safeName}`

    const writeRes = await Filesystem.writeFile({
      path: tempPath,
      data: base64Data,
      directory: Directory.Cache,
      recursive: true,
    })

    try {
      await Share.share({
        title: safeName,
        url: writeRes.uri,
        dialogTitle: 'Guardar o compartir archivo',
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase()
      // Si el usuario canceló la hoja de compartir, no reintentar con <a download>
      if (msg.includes('cancel') || msg.includes('abort') || msg.includes('dismiss')) {
        return
      }
      throw err
    } finally {
      // Eliminar copia temporal del caché tras compartir (evita dejar exportaciones en claro en Android)
      setTimeout(() => {
        void Filesystem.deleteFile({ path: tempPath, directory: Directory.Cache }).catch(() => {})
      }, 15_000)
    }
    return
  }

  // 2. iOS Safari PWA standalone: usar Web Share API para guardar en Archivos / AirDrop limpiamente
  if (isIosStandalonePwa() && typeof navigator.share === 'function' && typeof File !== 'undefined') {
    try {
      const fileObj = new File([blob], safeName, { type: mimeType })
      if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [fileObj] })) {
        await navigator.share({ files: [fileObj], title: safeName })
        return
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : ''
      if (name === 'AbortError') return
      // Fallback al flujo <a download>
    }
  }

  // 3. Flujo web / escritorio estándar
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = safeName
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url)
    } catch {
      /* ignore */
    }
  }, 10_000)
}
