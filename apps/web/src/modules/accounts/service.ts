import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { getAccessScope, requireAccountAccess } from "@/lib/scope";
import { iso, num } from "@/lib/serialize";
import { effectiveAccountCapabilities } from "@mt5/shared-types";
import type { Capability } from "@mt5/shared-types";

export interface AccountListParams {
  page: number;
  pageSize: number;
  search?: string;
}

function connectionState(
  status: string,
  lastUpdateAt: Date | null,
): "ONLINE" | "OFFLINE" | "UNKNOWN" {
  if (status === "UNKNOWN" || !lastUpdateAt) return "UNKNOWN";
  const ageMs = Date.now() - lastUpdateAt.getTime();
  if (ageMs > 90_000) return "OFFLINE";
  return "ONLINE";
}

export async function listAccounts(ctx: AuthContext, params: AccountListParams) {
  const scope = await getAccessScope(ctx);
  const where = {
    teamId: ctx.team.id,
    deletedAt: null,
    id: { in: scope.accountIds },
    ...(params.search
      ? {
          OR: [
            { login: { contains: params.search, mode: "insensitive" as const } },
            { broker: { contains: params.search, mode: "insensitive" as const } },
            { server: { contains: params.search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [total, accounts, permissions] = await Promise.all([
    prisma.tradingAccount.count({ where }),
    prisma.tradingAccount.findMany({
      where,
      include: {
        currentTerminal: { include: { vps: { select: { id: true, name: true } } } },
        _count: { select: { bots: true, positions: true, pendingOrders: true } },
      },
      orderBy: { login: "asc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
    }),
    prisma.accountPermission.findMany({
      where: { userId: ctx.user.id, teamId: ctx.team.id },
      select: { accountId: true, capabilities: true },
    }),
  ]);

  const permissionMap = new Map(permissions.map((p) => [p.accountId, p.capabilities]));

  return {
    total,
    items: accounts.map((account) => {
      const capabilities: Capability[] = effectiveAccountCapabilities(
        ctx.role,
        (permissionMap.get(account.id) ?? []) as Capability[],
      );
      return {
        id: account.id,
        login: account.login,
        broker: account.broker,
        server: account.server,
        currency: account.currency,
        leverage: account.leverage,
        balance: num(account.balance),
        equity: num(account.equity),
        margin: num(account.margin),
        freeMargin: num(account.freeMargin),
        floatingPl: num(account.floatingPl),
        status: connectionState(account.status, account.lastUpdateAt),
        lastUpdateAt: iso(account.lastUpdateAt),
        terminal: account.currentTerminal
          ? {
              id: account.currentTerminal.id,
              terminalKey: account.currentTerminal.terminalKey,
              vpsId: account.currentTerminal.vps.id,
              vpsName: account.currentTerminal.vps.name,
            }
          : null,
        botCount: account._count.bots,
        openPositionCount: account._count.positions,
        pendingOrderCount: account._count.pendingOrders,
        capabilities,
      };
    }),
  };
}

export async function getAccountDetail(ctx: AuthContext, accountId: string) {
  const { account, capabilities } = await requireAccountAccess(ctx, accountId);
  const [bots, positions, pendingOrders, recentTrades] = await Promise.all([
    prisma.bot.findMany({
      where: { accountId, teamId: ctx.team.id, deletedAt: null, isArchived: false },
      select: { id: true, name: true, symbol: true, actualState: true, magicNumber: true },
      orderBy: { name: "asc" },
    }),
    prisma.positionSnapshot.findMany({
      where: { accountId, teamId: ctx.team.id },
      orderBy: { openedAt: "desc" },
      take: 100,
      include: { bot: { select: { name: true } } },
    }),
    prisma.pendingOrderSnapshot.findMany({
      where: { accountId, teamId: ctx.team.id },
      orderBy: { placedAt: "desc" },
      take: 100,
      include: { bot: { select: { name: true } } },
    }),
    prisma.trade.findMany({
      where: { accountId, teamId: ctx.team.id },
      orderBy: { closedAt: "desc" },
      take: 20,
      include: { bot: { select: { name: true } } },
    }),
  ]);

  return {
    id: account.id,
    login: account.login,
    broker: account.broker,
    server: account.server,
    currency: account.currency,
    leverage: account.leverage,
    balance: num(account.balance),
    equity: num(account.equity),
    margin: num(account.margin),
    freeMargin: num(account.freeMargin),
    floatingPl: num(account.floatingPl),
    lastUpdateAt: iso(account.lastUpdateAt),
    capabilities,
    bots,
    positions: positions.map((position) => ({
      id: position.id,
      ticket: position.ticket,
      symbol: position.symbol,
      side: position.side,
      volume: num(position.volume),
      openPrice: num(position.openPrice),
      currentPrice: num(position.currentPrice),
      stopLoss: position.stopLoss === null ? null : num(position.stopLoss),
      takeProfit: position.takeProfit === null ? null : num(position.takeProfit),
      profit: num(position.profit),
      magicNumber: position.magicNumber,
      botName: position.bot?.name ?? null,
      openedAt: iso(position.openedAt),
    })),
    pendingOrders: pendingOrders.map((order) => ({
      id: order.id,
      ticket: order.ticket,
      symbol: order.symbol,
      orderType: order.orderType,
      volume: num(order.volume),
      price: num(order.price),
      magicNumber: order.magicNumber,
      botName: order.bot?.name ?? null,
      placedAt: iso(order.placedAt),
    })),
    recentTrades: recentTrades.map((trade) => ({
      id: trade.id,
      ticket: trade.ticket,
      symbol: trade.symbol,
      side: trade.side,
      volume: num(trade.volume),
      profit: num(trade.profit),
      botName: trade.bot?.name ?? null,
      closedAt: iso(trade.closedAt),
    })),
  };
}
