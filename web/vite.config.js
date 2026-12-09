import { defineConfig } from 'vite';

// Local dev only: forward API + WebSocket traffic to the FastAPI backend so the
// browser stays same-origin (no CORS) while Vite serves the React panel.
export default defineConfig({
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
});
