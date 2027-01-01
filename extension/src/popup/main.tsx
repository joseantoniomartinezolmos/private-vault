import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'

// 🛡️ Security Shield: Disable developer console logs and F12 / inspect keybinds in production
if (import.meta.env.PROD) {
  // Override console methods to prevent memory leaks or clear credential printing
  const noop = () => {};
  console.log = noop;
  console.info = noop;
  console.warn = noop;
  console.error = noop;
  console.debug = noop;

  // Disable Right Click (Context Menu)
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // Disable F12, Ctrl+Shift+I, Ctrl+Shift+J, Ctrl+Shift+C, Ctrl+U (view source)
  document.addEventListener('keydown', (e) => {
    const key = e.key;
    const ctrlOrMeta = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;

    if (
      key === 'F12' ||
      (ctrlOrMeta && shift && (key === 'I' || key === 'i' || key === 'J' || key === 'j' || key === 'C' || key === 'c')) ||
      (ctrlOrMeta && (key === 'U' || key === 'u')) || // View Source
      (ctrlOrMeta && key === 's') // Save Page
    ) {
      e.preventDefault();
      e.stopPropagation();
    }
  });
}

const container = document.getElementById('root')
if (!container) {
  throw new Error('No se pudo encontrar el elemento root')
}

const root = createRoot(container)
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
)
