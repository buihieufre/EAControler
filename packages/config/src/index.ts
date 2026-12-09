import { z } from "zod";

const boolString = z
  .enum(["true", "false"])
  .transform((value) => value === "true");

const baseEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  GATEWAY_CORS_ORIGIN: z.string().url().default("http://localhost:3000"),
  REALTIME_JWT_SECRET: z.string().min(32, "REALTIME_JWT_SECRET must be at least 32 chars"),
  INTERNAL_API_SECRET: z.string().min(32, "INTERNAL_API_SECRET must be at least 32 chars"),
  VPS_ONLINE_THRESHOLD_SECONDS: z.coerce.number().int().min(5).max(600).default(30),
  VPS_DELAYED_THRESHOLD_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
  AGENT_HEARTBEAT_INTERVAL_SECONDS: z.coerce.number().int().min(5).max(300).default(10),
  TELEMETRY_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  AGENT_LOG_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
});

export const webEnvSchema = baseEnvSchema.extend({
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 chars"),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(12),
  COOKIE_SECURE: boolString.default("false"),
  AGENT_ENROLLMENT_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
  GATEWAY_INTERNAL_URL: z.string().url().default("http://localhost:4001"),
  AUDIT_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(365),
});
export type WebEnv = z.infer<typeof webEnvSchema>;

export const gatewayEnvSchema = baseEnvSchema.extend({
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 chars"),
  GATEWAY_PORT: z.coerce.number().int().min(1).max(65535).default(4001),
  BOT_STALE_SECONDS: z.coerce.number().int().min(10).max(600).default(45),
  OFFLINE_SWEEP_INTERVAL_SECONDS: z.coerce.number().int().min(5).max(120).default(10),
  AUDIT_RETENTION_DAYS: z.coerce.number().int().min(30).max(3650).default(365),
});
export type GatewayEnv = z.infer<typeof gatewayEnvSchema>;

export const agentConfigSchema = z.object({
  gatewayUrl: z.string().url(),
  agentId: z.string().min(1).max(128),
  /** Plaintext only for development on non-Windows. Production uses DPAPI. */
  agentToken: z.string().min(20).max(512).optional(),
  agentTokenProtected: z.string().min(20).optional(),
  local: z.object({
    port: z.number().int().min(1024).max(65535).default(47831),
    token: z.string().min(20).max(512),
  }),
  dataDir: z.string().min(1),
  terminalScanRoots: z.array(z.string().min(1)).max(10).optional(),
  configuredTerminals: z
    .array(
      z.object({
        terminalKey: z.string().min(1).max(128),
        path: z.string().min(1),
      }),
    )
    .max(50)
    .optional(),
  heartbeatIntervalSeconds: z.number().int().min(5).max(120).default(10),
  terminalDiscoveryIntervalSeconds: z.number().int().min(10).max(600).default(30),
});
export type AgentConfig = z.infer<typeof agentConfigSchema>;

export function formatEnvError(error: z.ZodError): string {
  return error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`).join("\n");
}

/**
 * Strips one pair of surrounding quotes (and outer whitespace) from a value.
 * Hosting dashboards (Render etc.) do NOT interpret quotes the way dotenv
 * does for .env files: pasting `KEY="value"` there stores the quotes as part
 * of the value, which silently breaks URL/enum parsing and Prisma's
 * DATABASE_URL handling. Normalizing here makes both paste styles work.
 */
export function stripSurroundingQuotes(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1).trim();
    }
  }
  return trimmed;
}

export function parseEnv<T extends z.ZodTypeAny>(schema: T, source: NodeJS.ProcessEnv = process.env): z.infer<T> {
  const normalized: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(source)) {
    normalized[key] = typeof value === "string" ? stripSurroundingQuotes(value) : value;
  }
  const result = schema.safeParse(normalized);
  if (!result.success) {
    throw new Error(`Invalid environment configuration:\n${formatEnvError(result.error)}`);
  }
  return result.data;
}
