import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const proxy = { '/api': process.env.API_URL ?? 'http://127.0.0.1:8000' }

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  base: mode === 'static' ? './' : '/',
  server: { port: 5173, strictPort: true, proxy },
  preview: { proxy },
  build: { chunkSizeWarningLimit: 1200 }, // three.js, loaded only by pages with a 3D view
  test: { include: ['src/**/*.test.ts'] },
}))
