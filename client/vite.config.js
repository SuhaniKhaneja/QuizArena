import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development, forward API and socket traffic to the Node server.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': 'http://localhost:5000',
      '/socket.io': { target: 'http://localhost:5000', ws: true },
    },
  },
});
