import { config } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// Source layout: apps/gateway/src -> ../../../.env
// Build layout:  apps/gateway/dist -> ../../../.env
config({ path: path.resolve(here, "../../../.env") });
// Fall back to a .env in the current working directory without overriding.
config();
