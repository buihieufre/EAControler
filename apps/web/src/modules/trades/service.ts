import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { getAccessScope, requireAccountAccess } from "@/lib/scope";
import { iso, num } from "@/lib/serialize";
import { NotFoundError } from "@/lib/errors";
import type { TradeQuery } from "@mt5/validation";

export async function listTrades(ctx: AuthContext, query: TradeQuery) {
  const scope = await getAccessScope(ctx);
  if (query.accountId && !scope.accountIds.includes(query.accountId)) {
    throw new NotFoundError("Không tìm thấy tài khoản");
  }
  const where = {
    teamId: ctx.team.id,
    accountId: query.accountId ?? { in: scope.accountIds },
    ...(query.botId ? { botId: query.botId } : {}),
    ...(query.symbol ? { symbol: query.symbol } : {}),
    ...(query.from || query.to
      ? {
          closedAt: {
            ...(query.from ? { gte: new Date(query.from) } : {}),
            ...(query.to ? { lte: new Date(query.to) } : {}),
          },
        }
      : {}),
  };

  const [total, rows, totals] = await Promise.all([
    prisma.trade.count({ where }),
    prisma.trade.findMany({
      where,
      include: {
        account: { select: { id: true, login: true, currency: true } },
        bot: { select: { id: true, name: true } },
      },
      orderBy: { closedAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.trade.aggregate({
      where,
      _sum: { profit: true, commission: true, swap: true },
    }),
  ]);

  return {
    total,
    summary: {
      netProfit: num(totals._sum.profit) + num(totals._sum.commission) + num(totals._sum.swap),
      grossProfit: num(totals._sum.profit),
      commission: num(totals._sum.commission),
      swap: num(totals._sum.swap),
    },
    items: rows.map((trade) => ({
      id: trade.id,
      ticket: trade.ticket,
      orderTicket: trade.orderTicket,
      accountId: trade.account.id,
      accountLogin: trade.account.login,
      currency: trade.account.currency,
      botId: trade.bot?.id ?? null,
      botName: trade.bot?.name ?? null,
      symbol: trade.symbol,
      side: trade.side,
      volume: num(trade.volume),
      entryPrice: trade.entryPrice === null ? null : num(trade.entryPrice),
      exitPrice: trade.exitPrice === null ? null : num(trade.exitPrice),
      stopLoss: trade.stopLoss === null ? null : num(trade.stopLoss),
      takeProfit: trade.takeProfit === null ? null : num(trade.takeProfit),
      profit: num(trade.profit),
      commission: num(trade.commission),
      swap: num(trade.swap),
      magicNumber: trade.magicNumber,
      attributionSource: trade.attributionSource,
      openedAt: iso(trade.openedAt),
      closedAt: iso(trade.closedAt),
    })),
  };
}

export async function listOpenExposure(
  ctx: AuthContext,
  accountId?: string,
  botId?: string,
) {
  const scope = await getAccessScope(ctx);
  if (accountId) {
    await requireAccountAccess(ctx, accountId);
  }
  const accountFilter = accountId ?? { in: scope.accountIds };

  const [positions, pendingOrders] = await Promise.all([
    prisma.positionSnapshot.findMany({
      where: {
        teamId: ctx.team.id,
        accountId: accountFilter,
        ...(botId ? { botId } : {}),
      },
      include: {
        account: { select: { id: true, login: true, currency: true } },
        bot: { select: { id: true, name: true } },
      },
      orderBy: { openedAt: "desc" },
      take: 1000,
    }),
    prisma.pendingOrderSnapshot.findMany({
      where: {
        teamId: ctx.team.id,
        accountId: accountFilter,
        ...(botId ? { botId } : {}),
      },
      include: {
        account: { select: { id: true, login: true, currency: true } },
        bot: { select: { id: true, name: true } },
      },
      orderBy: { placedAt: "desc" },
      take: 1000,
    }),
  ]);

  return {
    summary: {
      floatingPl: positions.reduce((sum, position) => sum + num(position.profit), 0),
      positionCount: positions.length,
      pendingOrderCount: pendingOrders.length,
    },
    positions: positions.map((position) => ({
      id: position.id,
      ticket: position.ticket,
      accountId: position.account.id,
      accountLogin: position.account.login,
      currency: position.account.currency,
      botId: position.bot?.id ?? null,
      botName: position.bot?.name ?? null,
      symbol: position.symbol,
      side: position.side,
      volume: num(position.volume),
      openPrice: num(position.openPrice),
      currentPrice: num(position.currentPrice),
      stopLoss: position.stopLoss === null ? null : num(position.stopLoss),
      takeProfit: position.takeProfit === null ? null : num(position.takeProfit),
      profit: num(position.profit),
      commission: num(position.commission),
      swap: num(position.swap),
      magicNumber: position.magicNumber,
      openedAt: iso(position.openedAt),
    })),
    pendingOrders: pendingOrders.map((order) => ({
      id: order.id,
      ticket: order.ticket,
      accountId: order.account.id,
      accountLogin: order.account.login,
      currency: order.account.currency,
      botId: order.bot?.id ?? null,
      botName: order.bot?.name ?? null,
      symbol: order.symbol,
      orderType: order.orderType,
      volume: num(order.volume),
      price: num(order.price),
      stopLoss: order.stopLoss === null ? null : num(order.stopLoss),
      takeProfit: order.takeProfit === null ? null : num(order.takeProfit),
      magicNumber: order.magicNumber,
      placedAt: iso(order.placedAt),
    })),
  };
}
