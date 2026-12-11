import { build } from "esbuild";

await build({
  entryPoints: ["src/handler.ts"],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  outfile: "dist/index.cjs",
  external: [],           // bundle all deps — zero layer dependency
  minify: false,
  sourcemap: false,
});

console.log("Build OK → dist/index.cjs");
