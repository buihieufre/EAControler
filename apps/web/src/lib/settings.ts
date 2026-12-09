import { prisma } from "./prisma";
import { getEnv } from "./env";
import { teamSettingsSchema, type TeamSettingsInput } from "@mt5/validation";

export const SETTINGS_KEY = "team.settings";

export interface TeamSettings {
  vpsOnlineThresholdSeconds: number;
  vpsDelayedThresholdSeconds: number;
  agentHeartbeatIntervalSeconds: number;
  botHeartbeatIntervalSeconds: number;
  telemetryRetentionDays: number;
  agentLogRetentionDays: number;
}

export function defaultTeamSettings(): TeamSettings {
  const env = getEnv();
  return {
    vpsOnlineThresholdSeconds: env.VPS_ONLINE_THRESHOLD_SECONDS,
    vpsDelayedThresholdSeconds: env.VPS_DELAYED_THRESHOLD_SECONDS,
    agentHeartbeatIntervalSeconds: env.AGENT_HEARTBEAT_INTERVAL_SECONDS,
    botHeartbeatIntervalSeconds: 10,
    telemetryRetentionDays: env.TELEMETRY_RETENTION_DAYS,
    agentLogRetentionDays: env.AGENT_LOG_RETENTION_DAYS,
  };
}

export async function getTeamSettings(teamId: string): Promise<TeamSettings> {
  const row = await prisma.teamSetting.findUnique({
    where: { teamId_key: { teamId, key: SETTINGS_KEY } },
  });
  const defaults = defaultTeamSettings();
  if (!row) return defaults;
  const parsed = teamSettingsSchema.safeParse(row.value);
  if (!parsed.success) return defaults;
  return { ...defaults, ...parsed.data };
}

export async function saveTeamSettings(
  teamId: string,
  settings: TeamSettingsInput,
): Promise<TeamSettings> {
  await prisma.teamSetting.upsert({
    where: { teamId_key: { teamId, key: SETTINGS_KEY } },
    create: { teamId, key: SETTINGS_KEY, value: settings },
    update: { value: settings },
  });
  return settings;
}
