import { teamSettingsSchema } from "@mt5/validation";
import { prisma, env, SETTINGS_KEY } from "./config.js";

export interface GatewayTeamSettings {
  vpsOnlineThresholdSeconds: number;
  vpsDelayedThresholdSeconds: number;
  agentHeartbeatIntervalSeconds: number;
  botHeartbeatIntervalSeconds: number;
  telemetryRetentionDays: number;
  agentLogRetentionDays: number;
}

interface CacheEntry {
  value: GatewayTeamSettings;
  expiresAt: number;
}

const CACHE_TTL_MS = 30_000;
const cache = new Map<string, CacheEntry>();

function defaults(): GatewayTeamSettings {
  return {
    vpsOnlineThresholdSeconds: env.VPS_ONLINE_THRESHOLD_SECONDS,
    vpsDelayedThresholdSeconds: env.VPS_DELAYED_THRESHOLD_SECONDS,
    agentHeartbeatIntervalSeconds: env.AGENT_HEARTBEAT_INTERVAL_SECONDS,
    botHeartbeatIntervalSeconds: 10,
    telemetryRetentionDays: env.TELEMETRY_RETENTION_DAYS,
    agentLogRetentionDays: env.AGENT_LOG_RETENTION_DAYS,
  };
}

export async function getTeamSettings(teamId: string): Promise<GatewayTeamSettings> {
  const cached = cache.get(teamId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const row = await prisma.teamSetting.findUnique({
    where: { teamId_key: { teamId, key: SETTINGS_KEY } },
  });
  const base = defaults();
  let value = base;
  if (row) {
    const parsed = teamSettingsSchema.safeParse(row.value);
    if (parsed.success) value = { ...base, ...parsed.data };
  }
  cache.set(teamId, { value, expiresAt: Date.now() + CACHE_TTL_MS });
  return value;
}

export function invalidateTeamSettings(teamId: string): void {
  cache.delete(teamId);
}
