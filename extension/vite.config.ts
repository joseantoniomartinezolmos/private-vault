import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(__dirname, 'src')
const nobleArgon2 = path.resolve(__dirname, 'node_modules/@noble/hashes/esm/argon2.js')

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: '@', replacement: srcDir },
      { find: '@noble/hashes/argon2', replacement: nobleArgon2 },
      { find: '@noble/hashes/argon2.js', replacement: nobleArgon2 },
    ],
  },
  optimizeDeps: {
    include: ['@noble/hashes/argon2.js'],
  },
  build: {
    sourcemap: false,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: path.resolve(__dirname, 'popup.html'),
        background: path.resolve(__dirname, 'src/background/sw.ts'),
        content: path.resolve(__dirname, 'src/content/content.ts'),
      },
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name].[ext]',
      },
    },
  },
})
