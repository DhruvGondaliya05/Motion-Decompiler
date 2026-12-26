import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { buildCspHeader } from './src/security.ts';

// Injected only during `vite build` because Vite's local dev server relies
// on inline scripts and WebSocket reloads.
const PRODUCTION_CSP = buildCspHeader();

function injectProductionCsp(): Plugin {
  return {
    name: 'inject-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return {
        html,
        tags: [
          {
            tag: 'meta',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content: PRODUCTION_CSP,
            },
            injectTo: 'head-prepend',
          },
        ],
      };
    },
  };
}

export default defineConfig({
  base: '/Motion-Decompiler/',
  build: {
    // Keep self-hosted fonts as external .woff2 files so strict `font-src 'self'`
    // never blocks Vite's default 4 kB base64 data-URI inlining.
    assetsInlineLimit(filePath) {
      if (/\.(woff2?|ttf|otf)$/i.test(filePath)) return false;
      return undefined;
    },
  },
  worker: {
    format: 'es',
  },
  plugins: [react(), injectProductionCsp()],
});
