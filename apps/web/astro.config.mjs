import { fileURLToPath } from 'node:url';
import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const contractsDir = fileURLToPath(new URL('../../contracts', import.meta.url));

export default defineConfig({
  output: 'static',
  integrations: [react()],
  vite: {
    resolve: {
      // Fixture compartido con la API: import scenario from '@contracts/scenario.example.json'
      alias: { '@contracts': contractsDir },
    },
    server: {
      fs: { allow: [repoRoot] },
    },
  },
});
