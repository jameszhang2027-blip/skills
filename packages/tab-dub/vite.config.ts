import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// COOP/COEP headers are REQUIRED for ffmpeg.wasm multithreading (SharedArrayBuffer).
// In production these are set by server.js; in dev we set them right here.
const coiHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // deploy-time base: '/' default; GitHub Pages SUBPATH deploys: VITE_BASE=/<repo>/ (also set VITE_MODELS_BASE=/<repo>/models/)
  base: process.env.VITE_BASE || '/',
  server: {
    port: 5173,
    headers: coiHeaders,
    proxy: {
      // local models served by the tiny node server in dev too (optional)
      '/models': {
        target: 'http://127.0.0.1:3210',
        changeOrigin: false,
      },
    },
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
  },
  worker: {
    format: 'es',
  },
})
