import { defineConfig } from "tsup";

// Bundle the internal @mt5/* source packages. Their package entry points
// reference TypeScript sources (with .js-style relative imports), so leaving
// them external produces a dist/index.js that crashes at import time.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  platform: "node",
  target: "node20",
  outDir: "dist",
  clean: true,
  noExternal: [/^@mt5\//],
});
