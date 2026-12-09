import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  // In development the game runs on Vite's server; multiplayer messages go on to the relay (npm run server).
  server: { proxy: { '/net': { target: 'ws://localhost:8080', ws: true } } },
  test: { include: ['tests/**/*.test.ts'] },
});
