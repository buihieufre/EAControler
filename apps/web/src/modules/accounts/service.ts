import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { auditFromContext } from "@/lib/audit";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { getAccessScope, requireAccountAccess, requireAdmin } from "@/lib/scope";
import { iso, num } from "@/lib/serialize";
import { effectiveAccountCapabilities, isBotHeartbeatStale } from "@mt5/shared-types";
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

/**
 * Hard-deletes the account together with every bot attached to it (schema
 * cascades remove instances, configurations, snapshots and trades; commands
 * keep their rows with bot/account set to null). Blocked while any attached
 * bot's EA is still heartbeat-fresh, so an account cannot be deleted out
 * from under a live EA. ADMIN only.
 */
export async function deleteAccount(ctx: AuthContext, accountId: string) {
  requireAdmin(ctx);
  const account = await prisma.tradingAccount.findFirst({
    where: { id: accountId, teamId: ctx.team.id, deletedAt: null },
    select: {
      id: true,
      login: true,
      broker: true,
      server: true,
      bots: {
        where: { deletedAt: null },
        select: {
          id: true,
          name: true,
          instances: { select: { lastHeartbeatAt: true } },
        },
      },
    },
  });
  if (!account) throw new NotFoundError("Không tìm thấy tài khoản");

  const onlineBots = account.bots.filter((bot) =>
    bot.instances.some((instance) => !isBotHeartbeatStale(instance.lastHeartbeatAt)),
  );
  if (onlineBots.length > 0) {
    throw new ConflictError(
      `Không xoá được: bot ${onlineBots.map((bot) => `"${bot.name}"`).join(", ")} vẫn đang trực tuyến. Hãy gỡ EA khỏi chart hoặc dừng hẳn EA rồi thử lại.`,
    );
  }

  const botIds = account.bots.map((bot) => bot.id);
  await prisma.$transaction(async (tx) => {
    if (botIds.length > 0) {
      // Expire in-flight commands so the gateway never dispatches a command
      // for a bot that no longer exists.
      await tx.command.updateMany({
        where: {
          botId: { in: botIds },
          state: { in: ["PENDING", "DISPATCHED", "ACKNOWLEDGED", "EXECUTING"] },
        },
        data: {
          state: "EXPIRED",
          lastErrorCode: "BOT_DELETED",
          lastErrorMessage: "Bot đã bị xoá cùng tài khoản",
        },
      });
    }
    await tx.tradingAccount.delete({ where: { id: accountId } });
  });

  await auditFromContext(ctx, "account.delete", "account", accountId, {
    login: account.login,
    broker: account.broker,
    server: account.server,
    deletedBots: account.bots.map((bot) => ({ id: bot.id, name: bot.name })),
  });
  return {
    id: account.id,
    login: account.login,
    deletedBotCount: botIds.length,
  };
}
