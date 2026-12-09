import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// KOLIS SUPERVISION ADMIN : application distincte (port, origine, cookie de session
// distincts de KOLIS-BF). /admin-api est relayé vers le backend central.
const API = process.env.KOLIS_API_URL ?? 'http://127.0.0.1:4000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    strictPort: true,
    proxy: { '/admin-api': API, '/media': API }
  },
  build: {
    rollupOptions: {
      output: { manualChunks: { viem: ['viem'], react: ['react', 'react-dom', 'react-router', '@tanstack/react-query'] } }
    }
  },
  preview: { port: 4174, proxy: { '/admin-api': API, '/media': API } }
});
