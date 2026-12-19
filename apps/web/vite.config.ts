import { fileURLToPath, URL } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { fileIcons } from './file-icons.plugin.ts';
import { thirdPartyLicenses } from './third-party-licenses.plugin.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), fileIcons(), thirdPartyLicenses()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // Same origin in dev: the browser only ever talks to :5173.
      '/api': { target: 'http://localhost:8787', changeOrigin: false },
    },
  },
  build: {
    target: 'es2023',
    sourcemap: true,
    // Fonts and icons stay files (never inlined data: URIs), which keeps CSP simple.
    assetsInlineLimit: 0,
  },
});
