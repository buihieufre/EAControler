import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { getAccessScope } from "@/lib/scope";
import { getTeamSettings } from "@/lib/settings";
import { deriveVpsStatus, type HeartbeatThresholds } from "@mt5/shared-types";
import { iso, num } from "@/lib/serialize";

function startOfUtcDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

export async function getDashboard(ctx: AuthContext) {
  const scope = await getAccessScope(ctx);
  const settings = await getTeamSettings(ctx.team.id);
  const thresholds: HeartbeatThresholds = {
    onlineSeconds: settings.vpsOnlineThresholdSeconds,
    delayedSeconds: settings.vpsDelayedThresholdSeconds,
  };
  const accountWhere = {
    teamId: ctx.team.id,
    deletedAt: null,
    id: { in: scope.accountIds },
  };

  const [vpsRows, terminalRows, accountAggregate, botGroups, todayTrades, chartTrades, recentTrades, recentEvents] =
    await Promise.all([
      prisma.vps.findMany({
        where: { teamId: ctx.team.id, deletedAt: null, id: { in: scope.vpsIds } },
        select: { id: true, status: true, agent: { select: { lastSeenAt: true } } },
      }),
      prisma.terminal.findMany({
        where: { teamId: ctx.team.id, id: { in: scope.terminalIds } },
        select: { id: true, status: true, lastSeenAt: true },
      }),
      prisma.tradingAccount.aggregate({
        where: accountWhere,
        _count: true,
        _sum: {
          balance: true,
          equity: true,
          floatingPl: true,
          margin: true,
          freeMargin: true,
        },
      }),
      prisma.bot.groupBy({
        by: ["actualState"],
        where: {
          teamId: ctx.team.id,
          accountId: { in: scope.accountIds },
          deletedAt: null,
          isArchived: false,
        },
        _count: true,
      }),
      prisma.trade.aggregate({
        where: {
          teamId: ctx.team.id,
          accountId: { in: scope.accountIds },
          closedAt: { gte: startOfUtcDay() },
        },
        _sum: { profit: true, commission: true, swap: true },
      }),
      prisma.trade.findMany({
        where: {
          teamId: ctx.team.id,
          accountId: { in: scope.accountIds },
          closedAt: { gte: daysAgo(14) },
        },
        select: { closedAt: true, profit: true, commission: true, swap: true },
        orderBy: { closedAt: "asc" },
        take: 50_000,
      }),
      prisma.trade.findMany({
        where: { teamId: ctx.team.id, accountId: { in: scope.accountIds } },
        orderBy: { closedAt: "desc" },
        take: 8,
        include: {
          account: { select: { login: true, currency: true } },
          bot: { select: { name: true } },
        },
      }),
      ctx.role === "ADMIN"
        ? prisma.auditLog.findMany({
            where: { teamId: ctx.team.id },
            orderBy: { createdAt: "desc" },
            take: 8,
            include: { actor: { select: { name: true } } },
          })
        : prisma.command.findMany({
            where: { teamId: ctx.team.id, accountId: { in: scope.accountIds } },
            orderBy: { createdAt: "desc" },
            take: 8,
            include: {
              bot: { select: { name: true } },
              requestedBy: { select: { name: true } },
            },
          }),
    ]);

  const vpsStatuses = vpsRows.map((vps) =>
    vps.status === "ERROR"
      ? "ERROR"
      : deriveVpsStatus(vps.agent?.lastSeenAt ?? null, thresholds),
  );
  const botCounts = {
    total: 0,
    running: 0,
    paused: 0,
    stopped: 0,
    error: 0,
    offline: 0,
    closing: 0,
  };
  for (const group of botGroups) {
    botCounts.total += group._count;
    switch (group.actualState) {
      case "RUNNING":
        botCounts.running += group._count;
        break;
      case "PAUSED":
        botCounts.paused += group._count;
        break;
      case "STOPPED":
        botCounts.stopped += group._count;
        break;
      case "ERROR":
        botCounts.error += group._count;
        break;
      case "OFFLINE":
        botCounts.offline += group._count;
        break;
      case "CLOSING":
        botCounts.closing += group._count;
        break;
    }
  }

  const dailyPl =
    num(todayTrades._sum.profit) + num(todayTrades._sum.commission) + num(todayTrades._sum.swap);

  const chartMap = new Map<string, number>();
  for (let index = 13; index >= 0; index -= 1) {
    const date = new Date(Date.now() - index * 24 * 60 * 60 * 1000);
    chartMap.set(date.toISOString().slice(0, 10), 0);
  }
  for (const trade of chartTrades) {
    if (!trade.closedAt) continue;
    const key = trade.closedAt.toISOString().slice(0, 10);
    if (!chartMap.has(key)) continue;
    chartMap.set(
      key,
      (chartMap.get(key) ?? 0) + num(trade.profit) + num(trade.commission) + num(trade.swap),
    );
  }

  return {
    vps: {
      total: vpsRows.length,
      online: vpsStatuses.filter((status) => status === "ONLINE").length,
      delayed: vpsStatuses.filter((status) => status === "DELAYED").length,
      offline: vpsStatuses.filter((status) => status === "OFFLINE" || status === "ERROR").length,
    },
    terminals: {
      total: terminalRows.length,
      online: terminalRows.filter((terminal) => terminal.status === "ONLINE").length,
    },
    accounts: {
      total: accountAggregate._count,
      balance: num(accountAggregate._sum.balance),
      equity: num(accountAggregate._sum.equity),
      floatingPl: num(accountAggregate._sum.floatingPl),
      margin: num(accountAggregate._sum.margin),
      freeMargin: num(accountAggregate._sum.freeMargin),
      dailyPl,
    },
    bots: botCounts,
    chart: Array.from(chartMap.entries()).map(([date, profit]) => ({ date, profit })),
    recentTrades: recentTrades.map((trade) => ({
      id: trade.id,
      ticket: trade.ticket,
      symbol: trade.symbol,
      side: trade.side,
      volume: num(trade.volume),
      profit: num(trade.profit),
      accountLogin: trade.account.login,
      currency: trade.account.currency,
      botName: trade.bot?.name ?? null,
      closedAt: iso(trade.closedAt),
    })),
    recentEvents:
      ctx.role === "ADMIN"
        ? (recentEvents as Array<{ id: string; action: string; resourceType: string; createdAt: Date; actor: { name: string } | null }>).map(
            (event) => ({
              id: event.id,
              type: "AUDIT",
              title: event.action,
              detail: event.resourceType,
              actor: event.actor?.name ?? "System",
              createdAt: iso(event.createdAt),
            }),
          )
        : (recentEvents as Array<{ id: string; type: string; state: string; createdAt: Date; bot: { name: string } | null; requestedBy: { name: string } | null }>).map(
            (event) => ({
              id: event.id,
              type: "COMMAND",
              title: `${event.type} · ${event.state}`,
              detail: event.bot?.name ?? "Bot",
              actor: event.requestedBy?.name ?? "System",
              createdAt: iso(event.createdAt),
            }),
          ),
  };
}
