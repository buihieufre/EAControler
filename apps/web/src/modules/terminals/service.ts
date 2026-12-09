import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { getAccessScope } from "@/lib/scope";
import { iso } from "@/lib/serialize";

export interface TerminalListParams {
  page: number;
  pageSize: number;
  vpsId?: string;
  status?: string;
}

export async function listTerminals(ctx: AuthContext, params: TerminalListParams) {
  const scope = await getAccessScope(ctx);
  const where = {
    teamId: ctx.team.id,
    id: { in: scope.terminalIds },
    ...(params.vpsId ? { vpsId: params.vpsId } : {}),
    ...(params.status && params.status !== "ALL" ? { status: params.status as never } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.terminal.count({ where }),
    prisma.terminal.findMany({
      where,
      include: {
        vps: { select: { id: true, name: true, status: true } },
        currentAccount: {
          select: {
            id: true,
            login: true,
            broker: true,
            server: true,
            currency: true,
            balance: true,
            equity: true,
          },
        },
        _count: {
          select: {
            bots: { where: { deletedAt: null, isArchived: false } },
            instances: true,
          },
        },
      },
      orderBy: { terminalKey: "asc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
    }),
  ]);

  return {
    total,
    items: rows.map((terminal) => ({
      id: terminal.id,
      terminalKey: terminal.terminalKey,
      path: terminal.path,
      version: terminal.version,
      status: terminal.status,
      lastSeenAt: iso(terminal.lastSeenAt),
      vps: { id: terminal.vps.id, name: terminal.vps.name },
      currentAccount: terminal.currentAccount
        ? {
            id: terminal.currentAccount.id,
            login: terminal.currentAccount.login,
            broker: terminal.currentAccount.broker,
            server: terminal.currentAccount.server,
            currency: terminal.currentAccount.currency,
            balance: Number(terminal.currentAccount.balance),
            equity: Number(terminal.currentAccount.equity),
          }
        : null,
      botCount: terminal._count.bots,
      instanceCount: terminal._count.instances,
    })),
  };
}
