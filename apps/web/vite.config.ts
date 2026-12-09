import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    // 5175 / 3002 (PLANTA usa 5173 / 3000 y SIGPRO Operativo 5174 / 3001) para poder correr los tres a la vez.
    port: 5175,
    proxy: {
      '/api': {
        // Mismo puerto que usa la API (API_PORT); por defecto 3002.
        target: `http://localhost:${process.env.API_PORT ?? 3002}`,
        changeOrigin: true,
      },
    },
  },
});
