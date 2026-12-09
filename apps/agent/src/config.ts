import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const terminalSchema = z
  .object({
    terminalKey: z.string().min(1).max(128),
    path: z.string().min(1).max(1024),
  })
  .strict();

const bootstrapSchema = z
  .object({
    gatewayUrl: z.string().url(),
    appUrl: z.string().url().optional(),
    dataDir: z.string().min(1),
    local: z
      .object({
        port: z.number().int().min(1024).max(65535),
        token: z.string().min(32).max(512),
      })
      .strict(),
    configuredTerminals: z.array(terminalSchema).max(50).optional(),
    terminalScanRoots: z.array(z.string().min(1)).max(10).optional(),
    heartbeatIntervalSeconds: z.number().int().min(5).max(300).default(10),
    terminalDiscoveryIntervalSeconds: z.number().int().min(10).max(600).default(30),
  })
  .strict();

const runtimeSchema = bootstrapSchema.extend({
  agentId: z.string().min(1).max(128),
  agentTokenProtected: z.string().min(20),
});

export type AgentBootstrapConfig = z.infer<typeof bootstrapSchema>;
export type AgentRuntimeConfig = z.infer<typeof runtimeSchema>;

export function defaultDataDir(): string {
  if (process.env.AGENT_DATA_DIR) return path.resolve(process.env.AGENT_DATA_DIR);
  if (process.platform === "win32") {
    return path.join(process.env.ProgramData ?? "C:\\ProgramData", "MT5PlatformAgent");
  }
  return path.resolve("data", "agent");
}

export function defaultConfigPath(dataDir: string): string {
  if (process.env.AGENT_CONFIG_PATH) return path.resolve(process.env.AGENT_CONFIG_PATH);
  return path.join(dataDir, "agent.config.json");
}

export function readRawConfig(dataDir: string): unknown | null {
  const file = defaultConfigPath(dataDir);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, "utf8")) as unknown;
}

export function bootstrapConfig(dataDir: string): AgentBootstrapConfig {
  const raw = readRawConfig(dataDir);
  if (!raw) {
    throw new Error(
      `Agent config not found at ${defaultConfigPath(dataDir)}. Run: mt5-agent init --gateway <gateway-url>`,
    );
  }
  return bootstrapSchema.parse(raw);
}

export function runtimeConfig(dataDir: string): AgentRuntimeConfig {
  const raw = readRawConfig(dataDir);
  if (!raw) {
    throw new Error(
      `Agent config not found at ${defaultConfigPath(dataDir)}. Run init and enroll first.`,
    );
  }
  return runtimeSchema.parse(raw);
}

export function writeConfig(config: AgentBootstrapConfig | AgentRuntimeConfig): string {
  const dataDir = path.resolve(config.dataDir);
  mkdirSync(dataDir, { recursive: true });
  const file = defaultConfigPath(dataDir);
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  return file;
}

export function initializeConfig(options: {
  gatewayUrl: string;
  appUrl?: string;
  dataDir: string;
  localPort: number;
  scanRoots?: string[];
  configuredTerminals?: Array<{ terminalKey: string; path: string }>;
}): { file: string; config: AgentBootstrapConfig; created: boolean } {
  const dataDir = path.resolve(options.dataDir);
  const existing = readRawConfig(dataDir);
  if (existing) {
    const parsed = bootstrapSchema.safeParse(existing);
    if (parsed.success) {
      const updated: AgentBootstrapConfig = {
        ...parsed.data,
        gatewayUrl: options.gatewayUrl,
        appUrl: options.appUrl ?? parsed.data.appUrl,
      };
      const file = writeConfig(updated);
      return { file, config: updated, created: false };
    }
  }

  const config: AgentBootstrapConfig = {
    gatewayUrl: options.gatewayUrl,
    appUrl: options.appUrl,
    dataDir,
    local: {
      port: options.localPort,
      token: randomBytes(32).toString("base64url"),
    },
    terminalScanRoots: options.scanRoots,
    configuredTerminals: options.configuredTerminals,
    heartbeatIntervalSeconds: 10,
    terminalDiscoveryIntervalSeconds: 30,
  };
  const file = writeConfig(config);
  return { file, config, created: true };
}
