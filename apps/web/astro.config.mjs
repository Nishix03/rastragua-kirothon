import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import react from '@astrojs/react';
import { defineConfig } from 'astro/config';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const contractsDir = fileURLToPath(new URL('../../contracts', import.meta.url));

export default defineConfig({
  output: 'static',
  integrations: [react(), {
    name: 'precarga-consola-movil',
    hooks: {
      async 'astro:build:done'({ dir }) {
        // En móvil la consola es la primera pantalla. Usamos las rutas que generó Astro.
        const page = new URL('index.html', dir);
        const html = await readFile(page, 'utf8');
        const island = html.match(/<astro-island [^>]*component-url="[^"]*ParcelConsole[^"]*"[^>]*>/)?.[0];
        if (!island) return;
        const links = Array.from(island.matchAll(/(?:component|renderer)-url="([^"]+)"/g),
          ([, url]) => `<link rel="modulepreload" media="(max-width: 47.99rem)" href="${url}">`).join('');
        await writeFile(page, html.replace('</head>', links + '</head>'));
      },
    },
  }],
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
