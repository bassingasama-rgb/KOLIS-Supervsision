import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// En développement, /api et /media sont relayés vers le backend central : le
// navigateur reste sur une seule origine (cookies SameSite=Strict, anti-CSRF).
const API = process.env.KOLIS_API_URL ?? 'http://127.0.0.1:4000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '/api': API, '/media': API }
  },
  build: {
    rollupOptions: {
      output: {
        // viem (signature et lecture de contrats) est volumineux : chargé en un bloc séparé, mis en cache.
        manualChunks: { viem: ['viem'], react: ['react', 'react-dom', 'react-router', '@tanstack/react-query'] }
      }
    }
  },
  preview: { port: 4173, proxy: { '/api': API, '/media': API } }
});
