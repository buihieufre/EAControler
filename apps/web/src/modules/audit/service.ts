import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { requireAdmin } from "@/lib/scope";
import { iso } from "@/lib/serialize";
import type { AuditQuery } from "@mt5/validation";

export async function listAuditLogs(ctx: AuthContext, query: AuditQuery) {
  requireAdmin(ctx);
  const where = {
    teamId: ctx.team.id,
    ...(query.action ? { action: { contains: query.action, mode: "insensitive" as const } } : {}),
    ...(query.resourceType ? { resourceType: query.resourceType } : {}),
  };
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: { actor: { select: { id: true, name: true, email: true } } },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);
  return {
    total,
    items: rows.map((log) => ({
      id: log.id,
      action: log.action,
      resourceType: log.resourceType,
      resourceId: log.resourceId,
      metadata: log.metadata,
      actor: log.actor ? { name: log.actor.name, email: log.actor.email } : null,
      ip: log.ip,
      userAgent: log.userAgent,
      createdAt: iso(log.createdAt),
    })),
  };
}

export async function listAuditActions(ctx: AuthContext) {
  requireAdmin(ctx);
  const rows = await prisma.auditLog.findMany({
    where: { teamId: ctx.team.id },
    select: { action: true },
    distinct: ["action"],
    orderBy: { action: "asc" },
  });
  return rows.map((row) => row.action);
}
