import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'
import { isNativeRuntime, isTauriRuntime } from './lib/apiBase'

const isTauri = isTauriRuntime()
const isNative = isNativeRuntime()

// 🛡️ Security Shield: Disable developer console logs and inspect keybinds on public web in production
if (import.meta.env.PROD && !isTauri) {
  const noop = () => {}
  console.log = noop
  console.info = noop
  console.warn = noop
  console.debug = noop

  // Disable Right Click (Context Menu) outside editable fields
  document.addEventListener('contextmenu', (e) => {
    const target = e.target as HTMLElement | null
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return
    }
    e.preventDefault()
  })

  // Disable F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C, Ctrl+U (view source)
  document.addEventListener('keydown', (e) => {
    const key = e.key
    const ctrlOrMeta = e.ctrlKey || e.metaKey
    const shift = e.shiftKey

    if (
      key === 'F12' ||
      (ctrlOrMeta && shift && (key === 'I' || key === 'i' || key === 'J' || key === 'j' || key === 'C' || key === 'c')) ||
      (ctrlOrMeta && (key === 'U' || key === 'u')) || // View Source
      (ctrlOrMeta && key === 's') // Save Page
    ) {
      e.preventDefault()
      e.stopPropagation()
    }
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

// Register Service Worker ONLY in browser PWA mode, never in Tauri desktop or Capacitor native
if (!isNative && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
