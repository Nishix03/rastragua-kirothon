import { build } from "esbuild";

await build({
  entryPoints: { rain: "src/rain/handler.ts", index: "src/handler.ts", surco: "src/surco/handler.ts", whatsapp: "src/whatsapp/handler.ts" },
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  outdir: "dist",
  outExtension: { ".js": ".cjs" },
  external: [],           // bundle all deps — zero layer dependency
  minify: false,
  sourcemap: false,
});

console.log("Build OK → dist/index.cjs, dist/surco.cjs, dist/whatsapp.cjs");
