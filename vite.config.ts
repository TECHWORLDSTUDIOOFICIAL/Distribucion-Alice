import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './', // rutas relativas: sirve igual en GitHub Pages, dominio propio o dentro de un APK
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['logo.png', 'favicon.png', 'apple-touch-icon.png'],
      workbox: { globPatterns: ['**/*.{js,css,html,png,woff2}'] },
      manifest: {
        name: 'Distribución Alice', short_name: 'Alice', lang: 'es',
        description: 'Facturación en ruta, preventa e inventario',
        theme_color: '#ffffff', background_color: '#ffffff', display: 'standalone', start_url: './', scope: './',
        icons: [
          { src: 'icono-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icono-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icono-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
