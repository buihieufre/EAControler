import { config } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// Source layout: apps/gateway/src -> ../../../.env
// Build layout:  apps/gateway/dist -> ../../../.env
config({ path: path.resolve(here, "../../../.env") });
// Fall back to a .env in the current working directory without overriding.
config();

// Managed hosts (Render, Fly.io, ...) inject PORT and expect the service to
// bind it directly. Prefer it over the static GATEWAY_PORT default.
if (process.env.PORT) {
  process.env.GATEWAY_PORT = process.env.PORT;
}

// Dashboard-pasted values may carry surrounding quotes (copied from .env
// files, where dotenv would have stripped them). Prisma reads DATABASE_URL
// directly from process.env, so normalize it in place before anything else
// imports the client.
if (process.env.DATABASE_URL) {
  const value = process.env.DATABASE_URL.trim();
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      process.env.DATABASE_URL = value.slice(1, -1).trim();
    }
  }
}
