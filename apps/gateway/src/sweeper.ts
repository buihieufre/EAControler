import { deriveVpsStatus } from "@mt5/shared-types";
import { prisma, env } from "./config.js";
import { logger } from "./logger.js";
import { emitBrowserEvent } from "./notifications.js";
import { expireOverdueCommands } from "./dispatcher.js";
import { getTeamSettings, type GatewayTeamSettings } from "./settings.js";

const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;
let lastCleanupAt = 0;

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

async function sweepVps(): Promise<Map<string, string>> {
  const rows = await prisma.vps.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      teamId: true,
      status: true,
      lastSeenAt: true,
      agent: { select: { lastSeenAt: true } },
    },
    take: 2_000,
  });

  const teamIds = Array.from(new Set(rows.map((row) => row.teamId)));
  const settingsByTeam = new Map<string, GatewayTeamSettings>();
  await Promise.all(
    teamIds.map(async (teamId) => {
      settingsByTeam.set(teamId, await getTeamSettings(teamId));
    }),
  );

  const statuses = new Map<string, string>();
  for (const vps of rows) {
    const settings = settingsByTeam.get(vps.teamId);
    const derived =
      vps.status === "ERROR"
        ? "ERROR"
        : deriveVpsStatus(
            vps.agent?.lastSeenAt ?? vps.lastSeenAt,
            {
              onlineSeconds: settings?.vpsOnlineThresholdSeconds ?? env.VPS_ONLINE_THRESHOLD_SECONDS,
              delayedSeconds:
                settings?.vpsDelayedThresholdSeconds ?? env.VPS_DELAYED_THRESHOLD_SECONDS,
            },
          );
    statuses.set(vps.id, derived);

    if (derived !== vps.status) {
      await prisma.vps.update({ where: { id: vps.id }, data: { status: derived } });
      emitBrowserEvent(
        { teamId: vps.teamId, vpsId: vps.id },
        "VPS_STATUS",
        {
          vpsId: vps.id,
          status: derived,
          lastSeenAt: (vps.agent?.lastSeenAt ?? vps.lastSeenAt)?.toISOString() ?? null,
        },
      );
      logger.info("vps_status_changed", { vpsId: vps.id, from: vps.status, to: derived });
    }
  }
  return statuses;
}

async function sweepTerminals(vpsStatuses: Map<string, string>): Promise<void> {
  const rows = await prisma.terminal.findMany({
    where: { status: { not: "OFFLINE" } },
    select: { id: true, teamId: true, vpsId: true, status: true, lastSeenAt: true },
    take: 2_000,
  });
  if (rows.length === 0) return;

  const teamIds = Array.from(new Set(rows.map((row) => row.teamId)));
  const settingsByTeam = new Map<string, GatewayTeamSettings>();
  await Promise.all(
    teamIds.map(async (teamId) => {
      settingsByTeam.set(teamId, await getTeamSettings(teamId));
    }),
  );

  const now = Date.now();
  for (const terminal of rows) {
    const vpsStatus = vpsStatuses.get(terminal.vpsId);
    const settings = settingsByTeam.get(terminal.teamId);
    const maxAgeSeconds = Math.max(
      90,
      (settings?.agentHeartbeatIntervalSeconds ?? env.AGENT_HEARTBEAT_INTERVAL_SECONDS) * 6,
    );
    const stale =
      !terminal.lastSeenAt || now - terminal.lastSeenAt.getTime() > maxAgeSeconds * 1000;
    const shouldOffline = vpsStatus === "OFFLINE" || vpsStatus === "ERROR" || stale;
    if (!shouldOffline) continue;

    await prisma.terminal.update({
      where: { id: terminal.id },
      data: { status: "OFFLINE" },
    });
    emitBrowserEvent(
      { teamId: terminal.teamId, vpsId: terminal.vpsId },
      "TERMINAL_STATUS",
      {
        vpsId: terminal.vpsId,
        terminalId: terminal.id,
        status: "OFFLINE",
        reason: vpsStatus === "OFFLINE" ? "VPS_OFFLINE" : "NO_RECENT_TERMINAL_EVENT",
      },
    );
  }
}

async function sweepBotInstances(): Promise<void> {
  const cutoff = new Date(Date.now() - env.BOT_STALE_SECONDS * 1000);
  const stale = await prisma.botInstance.findMany({
    where: {
      status: { not: "OFFLINE" },
      OR: [{ lastHeartbeatAt: { lt: cutoff } }, { lastHeartbeatAt: null }],
    },
    take: 500,
    include: {
      bot: { select: { id: true, teamId: true, accountId: true, actualState: true } },
    },
  });

  for (const instance of stale) {
    await prisma.botInstance.update({
      where: { id: instance.id },
      data: { status: "OFFLINE", disconnectedAt: new Date() },
    });

    const freshSibling = await prisma.botInstance.findFirst({
      where: {
        botId: instance.botId,
        id: { not: instance.id },
        lastHeartbeatAt: { gte: cutoff },
      },
      select: { id: true },
    });

    if (!freshSibling && instance.bot.actualState !== "OFFLINE") {
      await prisma.bot.update({
        where: { id: instance.bot.id },
        data: { actualState: "OFFLINE" },
      });
      emitBrowserEvent(
        {
          teamId: instance.bot.teamId,
          accountId: instance.bot.accountId,
        },
        "BOT_STATUS",
        {
          botId: instance.bot.id,
          accountId: instance.bot.accountId,
          state: "OFFLINE",
          lastHeartbeatAt: instance.lastHeartbeatAt?.toISOString() ?? null,
          reason: "HEARTBEAT_STALE",
        },
      );
      logger.info("bot_marked_offline", { botId: instance.bot.id });
    }
  }
}

async function cleanupRetention(): Promise<void> {
  if (Date.now() - lastCleanupAt < CLEANUP_INTERVAL_MS) return;
  lastCleanupAt = Date.now();

  const teams = await prisma.team.findMany({
    where: { deletedAt: null },
    select: { id: true },
    take: 1_000,
  });

  await prisma.processedEvent.deleteMany({ where: { receivedAt: { lt: daysAgo(7) } } });

  for (const team of teams) {
    const settings = await getTeamSettings(team.id);
    await prisma.agentLog.deleteMany({
      where: { teamId: team.id, createdAt: { lt: daysAgo(settings.agentLogRetentionDays) } },
    });
    await prisma.telemetry.deleteMany({
      where: { teamId: team.id, recordedAt: { lt: daysAgo(settings.telemetryRetentionDays) } },
    });
    await prisma.auditLog.deleteMany({
      where: { teamId: team.id, createdAt: { lt: daysAgo(env.AUDIT_RETENTION_DAYS) } },
    });
  }
  logger.info("retention_cleanup_completed", { teams: teams.length });
}

async function sweepOnce(): Promise<void> {
  const started = Date.now();
  try {
    const [expired, vpsStatuses] = await Promise.all([expireOverdueCommands(), sweepVps()]);
    await sweepTerminals(vpsStatuses);
    await sweepBotInstances();
    await cleanupRetention();
    const durationMs = Date.now() - started;
    if (expired > 0 || durationMs > 1_000) {
      logger.info("sweep_completed", { expiredCommands: expired, durationMs });
    }
  } catch (error) {
    logger.error("sweep_failed", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** Starts the periodic offline/expiry sweeper. Returns a stop function. */
export function startSweeper(): () => void {
  const intervalMs = env.OFFLINE_SWEEP_INTERVAL_SECONDS * 1000;
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    void sweepOnce().finally(() => {
      running = false;
    });
  }, intervalMs);
  timer.unref?.();
  void sweepOnce();
  logger.info("sweeper_started", { intervalSeconds: env.OFFLINE_SWEEP_INTERVAL_SECONDS });
  return () => clearInterval(timer);
}

export { sweepOnce };
