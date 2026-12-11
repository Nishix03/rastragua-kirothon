import { writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.mjs'],
  outfile: 'dist/main.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  // Some SDK dependencies load Node built-ins via require().
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});

// AgentCore requires the configured direct-deployment entry point to end in .js.
await writeFile('dist/main.js', "void import('./main.mjs');\n");
