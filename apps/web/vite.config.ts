import { defaultClientConditions, defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

/** Short git sha of the build, sent with feedback so reports can be matched to a deploy. */
function appVersion(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev';
  } catch {
    return 'dev';
  }
}

/** The reader is downloaded only when asked for: its chunks carry this name, which is never precached. */
const READER_CHUNK = 'assets/reader-[name]-[hash].js';

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion()),
    // Bundle this build's transfer sizes. No mutable manifest fetch in the browser.
    __READER_MANIFEST__: readFileSync(new URL('./public/reader/v1/manifest.json', import.meta.url), 'utf8'),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
        'icon.svg',
        'icons/*.png',
        'apple-touch-icon.png',
        'brand/google-signin-icon.png',
        'brand/zalo-app-icon.png',
        'push-sw.js',
      ],
      manifest: {
        name: 'CoinCrew (Tiền Đâu)',
        short_name: 'CoinCrew',
        description: 'Split trip expenses and settle up with VietQR.',
        theme_color: '#0f766e',
        background_color: '#f6f7f4',
        display: 'standalone',
        start_url: '/trips',
        scope: '/',
        id: '/',
        icons: [
          { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Offline use is not required; never serve the API from the service worker.
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        navigateFallbackDenylist: [/^\/api\//, /^\/reader\//],
        globIgnores: ['reader/**', 'assets/reader-*'],
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  // The Worker in apps/api serves the built app as static assets.
  build: {
    outDir: '../api/public',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        chunkFileNames: (chunk) =>
          chunk.moduleIds.some((id) => id.includes('/libs/web/reader/')) ? READER_CHUNK : 'assets/[name]-[hash].js',
        // Keep React cacheable and let lazy routes own their other dependencies.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 2 },
          ],
        },
      },
    },
  },
  // The engine's files come from /reader/v1/ (scripts/reader-files.mjs), not from the bundle.
  resolve: { conditions: [...defaultClientConditions, 'onnxruntime-web-use-extern-wasm'] },
  worker: {
    format: 'es',
    rolldownOptions: { output: { entryFileNames: READER_CHUNK, chunkFileNames: READER_CHUNK } },
  },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
