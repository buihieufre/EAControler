// Generates a development .env from .env.example with unique random secrets.
// Usage: node scripts/generate-dev-env.mjs [--force]
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const examplePath = resolve(root, ".env.example");
const envPath = resolve(root, ".env");
const force = process.argv.includes("--force");

if (existsSync(envPath) && !force) {
  console.error(".env already exists. Re-run with --force to overwrite.");
  process.exit(1);
}

const random = () => randomBytes(48).toString("base64url");
const replacements = {
  "replace-with-48-byte-random-string": random(),
};

let content = readFileSync(examplePath, "utf8");
// Use distinct values per secret rather than the same replacement everywhere.
content = content.replace(/AUTH_SECRET="[^"]*"/, `AUTH_SECRET="${random()}"`);
content = content.replace(/REALTIME_JWT_SECRET="[^"]*"/, `REALTIME_JWT_SECRET="${random()}"`);
content = content.replace(/INTERNAL_API_SECRET="[^"]*"/, `INTERNAL_API_SECRET="${random()}"`);
content = content.replace(/AGENT_LOCAL_TOKEN="[^"]*"/, `AGENT_LOCAL_TOKEN="${random()}"`);
for (const [needle, value] of Object.entries(replacements)) content = content.split(needle).join(value);

writeFileSync(envPath, content);
console.log("Wrote .env with fresh secrets (development only).");
