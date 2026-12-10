import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { auditFromContext, recordAudit } from "@/lib/audit";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { getAccessScope, requireAdmin, requireVpsAccess } from "@/lib/scope";
import { getTeamSettings } from "@/lib/settings";
import { notifyGatewayAgentDisconnect } from "@/lib/gateway-client";
import { hashSecret, randomToken } from "@/lib/crypto";
import { iso, num } from "@/lib/serialize";
import { deriveVpsStatus, type HeartbeatThresholds } from "@mt5/shared-types";
import type { CreateVpsInput, UpdateVpsInput } from "@mt5/validation";
import { getEnv } from "@/lib/env";

export interface VpsListParams {
  page: number;
  pageSize: number;
  search?: string;
  status?: string;
}

function thresholds(settings: {
  vpsOnlineThresholdSeconds: number;
  vpsDelayedThresholdSeconds: number;
}): HeartbeatThresholds {
  return {
    onlineSeconds: settings.vpsOnlineThresholdSeconds,
    delayedSeconds: settings.vpsDelayedThresholdSeconds,
  };
}

function displayStatus(
  stored: string,
  lastSeenAt: Date | null,
  settings: { vpsOnlineThresholdSeconds: number; vpsDelayedThresholdSeconds: number },
): string {
  if (stored === "ERROR") return "ERROR";
  return deriveVpsStatus(lastSeenAt, thresholds(settings));
}

export async function listVps(ctx: AuthContext, params: VpsListParams) {
  const scope = await getAccessScope(ctx);
  const settings = await getTeamSettings(ctx.team.id);
  const where = {
    teamId: ctx.team.id,
    deletedAt: null,
    id: { in: scope.vpsIds },
    ...(params.search
      ? {
          OR: [
            { name: { contains: params.search, mode: "insensitive" as const } },
            { hostname: { contains: params.search, mode: "insensitive" as const } },
          ],
        }
      : {}),
    ...(params.status && params.status !== "ALL" ? { status: params.status as never } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.vps.count({ where }),
    prisma.vps.findMany({
      where,
      include: {
        agent: {
          select: {
            id: true,
            status: true,
            version: true,
            lastSeenAt: true,
            enrolledAt: true,
            revokedAt: true,
          },
        },
        terminals: {
          select: { id: true, status: true, currentAccount: { select: { id: true } } },
        },
      },
      orderBy: { name: "asc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
    }),
  ]);

  return {
    total,
    items: rows.map((vps) => ({
      id: vps.id,
      name: vps.name,
      hostname: vps.hostname,
      notes: vps.notes,
      status: displayStatus(vps.status, vps.agent?.lastSeenAt ?? null, settings),
      storedStatus: vps.status,
      lastSeenAt: iso(vps.agent?.lastSeenAt ?? null),
      agent: vps.agent
        ? {
            id: vps.agent.id,
            status: vps.agent.status,
            version: vps.agent.version,
            enrolledAt: iso(vps.agent.enrolledAt),
            revokedAt: iso(vps.agent.revokedAt),
          }
        : null,
      os: vps.os,
      cpuPercent: vps.cpuPercent,
      memoryPercent: vps.memoryPercent,
      terminalCount: vps.terminals.length,
      connectedTerminalCount: vps.terminals.filter((t) => t.status === "ONLINE").length,
      accountCount: vps.terminals.filter((t) => t.currentAccount !== null).length,
      createdAt: iso(vps.createdAt),
    })),
  };
}

export async function getVpsDetail(ctx: AuthContext, vpsId: string) {
  const vps = await requireVpsAccess(ctx, vpsId);
  const settings = await getTeamSettings(ctx.team.id);

  const [logs, commands] = await Promise.all([
    prisma.agentLog.findMany({
      where: { vpsId, teamId: ctx.team.id },
      orderBy: { createdAt: "desc" },
      take: 25,
    }),
    prisma.command.findMany({
      where: { vpsId, teamId: ctx.team.id },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: {
        id: true,
        type: true,
        state: true,
        createdAt: true,
        bot: { select: { name: true } },
      },
    }),
  ]);

  return {
    id: vps.id,
    name: vps.name,
    hostname: vps.hostname,
    notes: vps.notes,
    status: displayStatus(vps.status, vps.agent?.lastSeenAt ?? null, settings),
    os: vps.os,
    cpuPercent: vps.cpuPercent,
    memoryPercent: vps.memoryPercent,
    lastSeenAt: iso(vps.agent?.lastSeenAt ?? null),
    createdAt: iso(vps.createdAt),
    agent: vps.agent
      ? {
          id: vps.agent.id,
          name: vps.agent.name,
          status: vps.agent.status,
          version: vps.agent.version,
          protocolVersion: vps.agent.protocolVersion,
          lastSeenAt: iso(vps.agent.lastSeenAt),
          lastIp: vps.agent.lastIp,
          enrolledAt: iso(vps.agent.enrolledAt),
          revokedAt: iso(vps.agent.revokedAt),
        }
      : null,
    terminals: await prisma.terminal.findMany({
      where: { vpsId, teamId: ctx.team.id },
      include: {
        currentAccount: {
          select: {
            id: true,
            login: true,
            broker: true,
            server: true,
            currency: true,
            balance: true,
          },
        },
        _count: { select: { bots: true, instances: true } },
      },
      orderBy: { terminalKey: "asc" },
    }).then((terminals) =>
      terminals.map((terminal) => ({
        id: terminal.id,
        terminalKey: terminal.terminalKey,
        path: terminal.path,
        version: terminal.version,
        status: terminal.status,
        lastSeenAt: iso(terminal.lastSeenAt),
        currentAccount: terminal.currentAccount
          ? {
              id: terminal.currentAccount.id,
              login: terminal.currentAccount.login,
              broker: terminal.currentAccount.broker,
              server: terminal.currentAccount.server,
              currency: terminal.currentAccount.currency,
              balance: num(terminal.currentAccount.balance),
            }
          : null,
        botCount: terminal._count.bots,
        instanceCount: terminal._count.instances,
      })),
    ),
    logs: logs.map((log) => ({
      id: log.id,
      level: log.level,
      message: log.message,
      context: log.context,
      createdAt: iso(log.createdAt),
    })),
    recentCommands: commands.map((command) => ({
      id: command.id,
      type: command.type,
      state: command.state,
      botName: command.bot?.name ?? null,
      createdAt: iso(command.createdAt),
    })),
  };
}

export async function createVps(ctx: AuthContext, input: CreateVpsInput) {
  requireAdmin(ctx);
  const existing = await prisma.vps.findUnique({
    where: { teamId_name: { teamId: ctx.team.id, name: input.name } },
  });
  if (existing && !existing.deletedAt) {
    throw new ConflictError("Đã tồn tại VPS với tên này");
  }
  const vps = existing
    ? await prisma.vps.update({
        where: { id: existing.id },
        data: {
          name: input.name,
          hostname: input.hostname ?? null,
          notes: input.notes ?? null,
          deletedAt: null,
          status: "OFFLINE",
        },
      })
    : await prisma.vps.create({
        data: {
          teamId: ctx.team.id,
          name: input.name,
          hostname: input.hostname ?? null,
          notes: input.notes ?? null,
        },
      });
  await auditFromContext(ctx, "vps.create", "vps", vps.id, { name: vps.name });
  return { id: vps.id, name: vps.name };
}

export async function updateVps(ctx: AuthContext, vpsId: string, input: UpdateVpsInput) {
  requireAdmin(ctx);
  const vps = await prisma.vps.findFirst({
    where: { id: vpsId, teamId: ctx.team.id, deletedAt: null },
  });
  if (!vps) throw new NotFoundError("Không tìm thấy VPS");

  if (input.name && input.name !== vps.name) {
    const duplicate = await prisma.vps.findUnique({
      where: { teamId_name: { teamId: ctx.team.id, name: input.name } },
    });
    if (duplicate && duplicate.id !== vpsId) throw new ConflictError("Tên VPS đã được dùng");
  }

  const updated = await prisma.vps.update({
    where: { id: vpsId },
    data: {
      name: input.name ?? undefined,
      hostname: input.hostname === undefined ? undefined : input.hostname,
      notes: input.notes === undefined ? undefined : input.notes,
    },
  });
  await auditFromContext(ctx, "vps.update", "vps", vpsId, { fields: Object.keys(input) });
  return { id: updated.id, name: updated.name };
}

export async function deleteVps(ctx: AuthContext, vpsId: string) {
  requireAdmin(ctx);
  const vps = await prisma.vps.findFirst({
    where: { id: vpsId, teamId: ctx.team.id, deletedAt: null },
    include: { agent: true },
  });
  if (!vps) throw new NotFoundError("Không tìm thấy VPS");

  const now = new Date();
  await prisma.$transaction([
    prisma.agent.updateMany({
      where: { vpsId, status: "ACTIVE" },
      data: { status: "REVOKED", revokedAt: now },
    }),
    prisma.vps.update({ where: { id: vpsId }, data: { deletedAt: now, status: "OFFLINE" } }),
  ]);
  if (vps.agent) await notifyGatewayAgentDisconnect(vps.agent.id);
  await auditFromContext(ctx, "vps.delete", "vps", vpsId, { name: vps.name });
}

export async function createEnrollmentToken(ctx: AuthContext, vpsId: string) {
  requireAdmin(ctx);
  const vps = await prisma.vps.findFirst({
    where: { id: vpsId, teamId: ctx.team.id, deletedAt: null },
  });
  if (!vps) throw new NotFoundError("Không tìm thấy VPS");

  const env = getEnv();
  const token = randomToken(36);
  const expiresAt = new Date(Date.now() + env.AGENT_ENROLLMENT_TTL_MINUTES * 60 * 1000);
  await prisma.agentEnrollmentToken.create({
    data: {
      teamId: ctx.team.id,
      vpsId,
      tokenHash: hashSecret(token),
      expiresAt,
      createdById: ctx.user.id,
    },
  });
  await auditFromContext(ctx, "agent.enrollment_token.create", "vps", vpsId, {
    expiresAt: expiresAt.toISOString(),
  });
  return {
    token,
    expiresAt: expiresAt.toISOString(),
    vpsId,
    vpsName: vps.name,
    note: "Token này chỉ hiển thị một lần. Dùng với `pnpm agent enroll` trên VPS Windows.",
  };
}

export async function revokeAgent(ctx: AuthContext, vpsId: string) {
  requireAdmin(ctx);
  const agent = await prisma.agent.findFirst({
    where: { vpsId, teamId: ctx.team.id, vps: { deletedAt: null } },
  });
  if (!agent) throw new NotFoundError("Không tìm thấy agent");
  await prisma.agent.update({
    where: { id: agent.id },
    data: { status: "REVOKED", revokedAt: new Date() },
  });
  await prisma.vps.update({ where: { id: vpsId }, data: { status: "OFFLINE" } });
  await notifyGatewayAgentDisconnect(agent.id);
  await auditFromContext(ctx, "agent.revoke", "agent", agent.id, { vpsId });
  return { revoked: true };
}

export async function listVpsLogs(
  ctx: AuthContext,
  vpsId: string,
  page: number,
  pageSize: number,
  level?: string,
) {
  const scope = await getAccessScope(ctx);
  if (!scope.vpsIds.includes(vpsId)) throw new NotFoundError("Không tìm thấy VPS");
  const where = {
    vpsId,
    teamId: ctx.team.id,
    ...(level && level !== "ALL" ? { level: level as never } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.agentLog.count({ where }),
    prisma.agentLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return {
    total,
    items: rows.map((log) => ({
      id: log.id,
      level: log.level,
      message: log.message,
      context: log.context,
      createdAt: iso(log.createdAt),
    })),
  };
}

/** Used by the enrollment service and audit trail only. */
export async function recordVpsEnrolled(teamId: string, vpsId: string): Promise<void> {
  await recordAudit({
    teamId,
    action: "agent.enrolled",
    resourceType: "vps",
    resourceId: vpsId,
  });
}
