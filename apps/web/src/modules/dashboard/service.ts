import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { getAccessScope } from "@/lib/scope";
import { getTeamSettings } from "@/lib/settings";
import { deriveVpsStatus, isBotHeartbeatStale, type HeartbeatThresholds } from "@mt5/shared-types";
import { iso, num } from "@/lib/serialize";

function startOfUtcDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// Cent accounts (USC) store amounts in cents; fleet totals are reported in
// USD. Other currencies have no FX feed here and pass through unchanged.
function toUsd(amount: number, currency: string): number {
  return currency === "USC" ? amount / 100 : amount;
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

  const [vpsRows, terminalRows, accountRows, botRows, todayTrades, chartTrades, recentTrades, recentEvents] =
    await Promise.all([
      prisma.vps.findMany({
        where: { teamId: ctx.team.id, deletedAt: null, id: { in: scope.vpsIds } },
        select: { id: true, status: true, agent: { select: { lastSeenAt: true } } },
      }),
      prisma.terminal.findMany({
        where: { teamId: ctx.team.id, id: { in: scope.terminalIds } },
        select: { id: true, status: true, lastSeenAt: true },
      }),
      prisma.tradingAccount.findMany({
        where: accountWhere,
        select: {
          currency: true,
          balance: true,
          equity: true,
          floatingPl: true,
          margin: true,
          freeMargin: true,
        },
      }),
      prisma.bot.findMany({
        where: {
          teamId: ctx.team.id,
          accountId: { in: scope.accountIds },
          deletedAt: null,
          isArchived: false,
        },
        select: {
          actualState: true,
          instances: { select: { lastHeartbeatAt: true } },
        },
      }),
      prisma.trade.findMany({
        where: {
          teamId: ctx.team.id,
          accountId: { in: scope.accountIds },
          closedAt: { gte: startOfUtcDay() },
        },
        select: {
          profit: true,
          commission: true,
          swap: true,
          account: { select: { currency: true } },
        },
      }),
      prisma.trade.findMany({
        where: {
          teamId: ctx.team.id,
          accountId: { in: scope.accountIds },
          closedAt: { gte: daysAgo(14) },
        },
        select: {
          closedAt: true,
          profit: true,
          commission: true,
          swap: true,
          account: { select: { currency: true } },
        },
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
  for (const bot of botRows) {
    botCounts.total += 1;
    // Same display rule as the bot pages: a stale heartbeat means OFFLINE,
    // whatever state the sweep last stored.
    const lastHeartbeatAt = bot.instances.reduce<Date | null>((latest, instance) => {
      if (!instance.lastHeartbeatAt) return latest;
      return !latest || instance.lastHeartbeatAt > latest ? instance.lastHeartbeatAt : latest;
    }, null);
    const state = isBotHeartbeatStale(lastHeartbeatAt) ? "OFFLINE" : bot.actualState;
    switch (state) {
      case "RUNNING":
        botCounts.running += 1;
        break;
      case "PAUSED":
        botCounts.paused += 1;
        break;
      case "STOPPED":
        botCounts.stopped += 1;
        break;
      case "ERROR":
        botCounts.error += 1;
        break;
      case "OFFLINE":
        botCounts.offline += 1;
        break;
      case "CLOSING":
        botCounts.closing += 1;
        break;
    }
  }

  const dailyPl = round2(
    todayTrades.reduce(
      (sum, trade) =>
        sum +
        toUsd(num(trade.profit) + num(trade.commission) + num(trade.swap), trade.account.currency),
      0,
    ),
  );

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
      (chartMap.get(key) ?? 0) +
        toUsd(num(trade.profit) + num(trade.commission) + num(trade.swap), trade.account.currency),
    );
  }

  const accountTotals = { balance: 0, equity: 0, floatingPl: 0, margin: 0, freeMargin: 0 };
  const byCurrency = new Map<
    string,
    { currency: string; balance: number; equity: number; floatingPl: number }
  >();
  for (const account of accountRows) {
    accountTotals.balance += toUsd(num(account.balance), account.currency);
    accountTotals.equity += toUsd(num(account.equity), account.currency);
    accountTotals.floatingPl += toUsd(num(account.floatingPl), account.currency);
    accountTotals.margin += toUsd(num(account.margin), account.currency);
    accountTotals.freeMargin += toUsd(num(account.freeMargin), account.currency);
    const row =
      byCurrency.get(account.currency) ??
      { currency: account.currency, balance: 0, equity: 0, floatingPl: 0 };
    row.balance += num(account.balance);
    row.equity += num(account.equity);
    row.floatingPl += num(account.floatingPl);
    byCurrency.set(account.currency, row);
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
      online: terminalRows.filter(
        (terminal) =>
          terminal.lastSeenAt !== null &&
          (Date.now() - terminal.lastSeenAt.getTime()) / 1000 <= thresholds.onlineSeconds,
      ).length,
    },
    accounts: {
      total: accountRows.length,
      balance: round2(accountTotals.balance),
      equity: round2(accountTotals.equity),
      floatingPl: round2(accountTotals.floatingPl),
      margin: round2(accountTotals.margin),
      freeMargin: round2(accountTotals.freeMargin),
      dailyPl,
      currencies: Array.from(byCurrency.keys()),
      byCurrency: Array.from(byCurrency.values()).map((row) => ({
        currency: row.currency,
        balance: round2(row.balance),
        equity: round2(row.equity),
        floatingPl: round2(row.floatingPl),
      })),
    },
    bots: botCounts,
    chart: Array.from(chartMap.entries()).map(([date, profit]) => ({ date, profit: round2(profit) })),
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
              actor: event.actor?.name ?? "Hệ thống",
              createdAt: iso(event.createdAt),
            }),
          )
        : (recentEvents as Array<{ id: string; type: string; state: string; createdAt: Date; bot: { name: string } | null; requestedBy: { name: string } | null }>).map(
            (event) => ({
              id: event.id,
              type: "COMMAND",
              title: `${event.type} · ${event.state}`,
              detail: event.bot?.name ?? "Bot",
              actor: event.requestedBy?.name ?? "Hệ thống",
              createdAt: iso(event.createdAt),
            }),
          ),
  };
}
