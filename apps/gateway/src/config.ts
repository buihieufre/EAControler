import { PrismaClient } from "@prisma/client";
import { parseEnv, gatewayEnvSchema, type GatewayEnv } from "@mt5/config";

export const env: GatewayEnv = parseEnv(gatewayEnvSchema);

const globalForPrisma = globalThis as unknown as { gatewayPrisma?: PrismaClient };

export const prisma =
  globalForPrisma.gatewayPrisma ?? new PrismaClient({ log: ["warn", "error"] });

if (process.env.NODE_ENV !== "production") globalForPrisma.gatewayPrisma = prisma;

export const SETTINGS_KEY = "team.settings";
