import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Pruebas de componentes y de lib. Los recorridos de navegador van con Playwright.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@contracts': fileURLToPath(new URL('../../contracts', import.meta.url)) },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
    exclude: ['tests/kiro/**', 'tests/e2e/**', 'node_modules/**'],
    setupFiles: ['./vitest.setup.ts'],
    globals: true,
    passWithNoTests: true,
  },
});
