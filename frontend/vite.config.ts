import path from 'node:path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { qrcode } from 'vite-plugin-qrcode'

const rootDir = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.join(rootDir, 'src')
const nobleArgon2 = path.join(rootDir, 'node_modules/@noble/hashes/esm/argon2.js')

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), qrcode()],
  resolve: {
    tsconfigPaths: true,
    alias: [
      { find: '@', replacement: srcDir },
      { find: '@noble/hashes/argon2', replacement: nobleArgon2 },
      { find: '@noble/hashes/argon2.js', replacement: nobleArgon2 },
    ],
  },
  optimizeDeps: {
    include: ['@noble/hashes/argon2.js'],
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
    host: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('@zxcvbn-ts')) return 'vendor-zxcvbn'
            if (id.includes('@noble') || id.includes('tweetnacl')) return 'vendor-crypto'
            if (id.includes('@radix-ui')) return 'vendor-radix'
            if (id.includes('lucide-react')) return 'vendor-lucide'
            if (id.includes('react-dom') || id.includes('react/')) return 'vendor-react'
          }
        },
      },
    },
  },
})
