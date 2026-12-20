import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export function apiProxy(target = 'http://127.0.0.1:3000') {
  return {
    '^/auth/token(?:\\?|$)': { target },
    '^/me/restaurant-memberships(?:\\?|$)': { target },
    '^/restaurants(?:/|\\?|$)': { target },
    '^/health(?:\\?|$)': { target },
  };
}

export default defineConfig({
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: apiProxy() },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy: apiProxy() },
  test: {
    include: ['src/**/*.test.{ts,tsx}'],
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
