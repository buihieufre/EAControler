import { prisma } from "./prisma";
import type { AuthContext } from "./auth";
import { ForbiddenError, NotFoundError } from "./errors";
import {
  effectiveAccountCapabilities,
  type Capability,
} from "@mt5/shared-types";
import type { AccountPermission, Bot, TradingAccount } from "@prisma/client";

export function requireAdmin(ctx: AuthContext): void {
  if (ctx.role !== "ADMIN") throw new ForbiddenError("Cần quyền quản trị viên");
}

export interface AccessScope {
  isAdmin: boolean;
  accountIds: string[];
  vpsIds: string[];
  terminalIds: string[];
}

/**
 * Resolves every account/vps/terminal the caller may READ.
 * Account permissions are the primary authorization boundary; VPS and
 * terminal access is derived from accounts, so a user cannot enumerate
 * infrastructure unrelated to their accounts.
 */
export async function getAccessScope(ctx: AuthContext): Promise<AccessScope> {
  if (ctx.role === "ADMIN") {
    const [accounts, vps, terminals] = await Promise.all([
      prisma.tradingAccount.findMany({
        where: { teamId: ctx.team.id, deletedAt: null },
        select: { id: true },
      }),
      prisma.vps.findMany({ where: { teamId: ctx.team.id, deletedAt: null }, select: { id: true } }),
      prisma.terminal.findMany({ where: { teamId: ctx.team.id }, select: { id: true } }),
    ]);
    return {
      isAdmin: true,
      accountIds: accounts.map((a) => a.id),
      vpsIds: vps.map((v) => v.id),
      terminalIds: terminals.map((t) => t.id),
    };
  }

  const permissions = await prisma.accountPermission.findMany({
    where: {
      userId: ctx.user.id,
      teamId: ctx.team.id,
      account: { deletedAt: null },
    },
    select: { accountId: true },
  });
  const accountIds = Array.from(new Set(permissions.map((p) => p.accountId)));
  if (accountIds.length === 0) {
    return { isAdmin: false, accountIds: [], vpsIds: [], terminalIds: [] };
  }

  const terminals = await prisma.terminal.findMany({
    where: {
      teamId: ctx.team.id,
      OR: [
        { currentAccountId: { in: accountIds } },
        { bots: { some: { accountId: { in: accountIds }, deletedAt: null } } },
      ],
    },
    select: { id: true, vpsId: true },
  });

  return {
    isAdmin: false,
    accountIds,
    vpsIds: Array.from(new Set(terminals.map((t) => t.vpsId))),
    terminalIds: Array.from(new Set(terminals.map((t) => t.id))),
  };
}

export async function requireAccountAccess(
  ctx: AuthContext,
  accountId: string,
): Promise<{ account: TradingAccount; permission: AccountPermission | null; capabilities: Capability[] }> {
  const account = await prisma.tradingAccount.findFirst({
    where: { id: accountId, teamId: ctx.team.id, deletedAt: null },
  });
  if (!account) throw new NotFoundError("Không tìm thấy tài khoản");

  if (ctx.role === "ADMIN") {
    return { account, permission: null, capabilities: effectiveAccountCapabilities("ADMIN", []) };
  }

  const permission = await prisma.accountPermission.findUnique({
    where: { userId_accountId: { userId: ctx.user.id, accountId } },
  });
  if (!permission || permission.teamId !== ctx.team.id) throw new NotFoundError("Không tìm thấy tài khoản");

  return {
    account,
    permission,
    capabilities: effectiveAccountCapabilities(ctx.role, permission.capabilities),
  };
}

export async function requireCapability(
  ctx: AuthContext,
  accountId: string,
  required: Capability,
): Promise<{ account: TradingAccount; capabilities: Capability[] }> {
  const { account, capabilities } = await requireAccountAccess(ctx, accountId);
  if (!capabilities.includes(required)) {
    throw new ForbiddenError(`Thiếu quyền ${required} cho tài khoản này`);
  }
  return { account, capabilities };
}

export async function requireBotAccess(
  ctx: AuthContext,
  botId: string,
  required: Capability = "MONITOR",
): Promise<{
  bot: Bot & { account: TradingAccount };
  capabilities: Capability[];
}> {
  const bot = await prisma.bot.findFirst({
    where: {
      id: botId,
      teamId: ctx.team.id,
      deletedAt: null,
      isArchived: false,
    },
    include: { account: true },
  });
  if (!bot) throw new NotFoundError("Không tìm thấy bot");
  const { capabilities } = await requireCapability(ctx, bot.accountId, required);
  return { bot, capabilities };
}

export async function requireVpsAccess(ctx: AuthContext, vpsId: string) {
  const vps = await prisma.vps.findFirst({
    where: { id: vpsId, teamId: ctx.team.id, deletedAt: null },
    include: {
      agent: true,
      terminals: { where: { status: { not: "OFFLINE" } }, orderBy: { terminalKey: "asc" } },
    },
  });
  if (!vps) throw new NotFoundError("Không tìm thấy VPS");

  if (ctx.role !== "ADMIN") {
    const scope = await getAccessScope(ctx);
    if (!scope.vpsIds.includes(vpsId)) throw new NotFoundError("Không tìm thấy VPS");
  }
  return vps;
}


