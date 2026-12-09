import { defineConfig } from "tsup";

// The agent ships to a Windows VPS as a single-file zip and runs from there
// with only Node.js present (no workspace checkout, no node_modules). Bundle
// EVERYTHING (internal @mt5/* TypeScript sources plus express,
// socket.io-client, zod, dotenv — all pure JS) into dist/index.js. Leaving
// @mt5/* external crashes at import time because their entry points reference
// uncompiled .ts sources; leaving npm deps external crashes with
// ERR_MODULE_NOT_FOUND on the VPS.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  // Bundled CJS dependencies (dotenv, express, ...) call require() at runtime;
  // in an ESM bundle that throws "Dynamic require ... is not supported"
  // unless a real require is in scope.
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  platform: "node",
  target: "node20",
  outDir: "dist",
  clean: true,
  // Every bare specifier (npm deps and transitive deps), but not node:
  // builtins or relative paths.
  noExternal: [/^(?!node:)[^./]/],
});
