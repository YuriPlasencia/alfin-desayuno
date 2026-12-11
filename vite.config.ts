import { execSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const dirname = path.dirname(fileURLToPath(import.meta.url))

// Versión visible en Ajustes: el commit con el que se construyó (Render lo entrega en RENDER_GIT_COMMIT).
function buildVersion(): string {
  if (process.env.RENDER_GIT_COMMIT) return process.env.RENDER_GIT_COMMIT.slice(0, 7)
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return 'local'
  }
}

export default defineConfig({
  root: path.join(dirname, 'web'),
  define: {
    __APP_VERSION__: JSON.stringify(buildVersion()),
    __BUILT_AT__: JSON.stringify(new Date().toISOString()),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // se registra en src/main.tsx: en la app de Android no debe haber caché
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Juntay',
        short_name: 'Juntay',
        description: 'Pizarra 2D y 3D para dar clase, tomar apuntes y compartirlos: escribe recto, convierte tu letra a LaTeX y exporta a PDF.',
        lang: 'es',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#FBFCFE',
        theme_color: '#18327E',
        categories: ['education', 'productivity'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // El SDK de Claude solo lo usa quien conecta su clave de Claude en «Mi IA», y leer necesita conexión igual.
        globIgnores: ['**/assets/sdk-*.js'],
        // MathJax y Three.js son grandes: también deben quedar para abrir la pizarra sin conexión.
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/admin/, /^\/privacidad/, /^\/terminos/],
        cleanupOutdatedCaches: true,
        // Activarse en cuanto se instala: quien tenía abierta la app anterior pasa a la nueva al recargar.
        skipWaiting: true,
        clientsClaim: true,
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: true,
        ws: false,
      },
    },
  },
  optimizeDeps: {
    include: [
      'three', 'jspdf', 'perfect-freehand', 'idb-keyval',
      'mathjax-full/js/mathjax.js', 'mathjax-full/js/input/tex.js', 'mathjax-full/js/output/svg.js',
      'mathjax-full/js/adaptors/liteAdaptor.js', 'mathjax-full/js/handlers/html.js',
      'mathjax-full/js/input/tex/base/BaseConfiguration.js', 'mathjax-full/js/input/tex/ams/AmsConfiguration.js',
      'mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js', 'mathjax-full/js/input/tex/noundefined/NoUndefinedConfiguration.js',
      'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js', 'mathjax-full/js/input/tex/cancel/CancelConfiguration.js',
    ],
  },
  build: {
    outDir: path.join(dirname, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
})
