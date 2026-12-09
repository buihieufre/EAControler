import { prisma } from "./prisma";
import type { AuthContext } from "./auth";
import { logger } from "./logger";
import type { Prisma } from "@prisma/client";

export interface AuditEntry {
  teamId: string;
  actorUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  metadata?: Prisma.InputJsonValue;
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Audit writes are best-effort and never block the business operation
 * (a failed audit write is logged as an error for alerting). Sensitive
 * actions call this immediately after the mutation.
 */
export async function recordAudit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        teamId: entry.teamId,
        actorUserId: entry.actorUserId ?? null,
        action: entry.action,
        resourceType: entry.resourceType,
        resourceId: entry.resourceId ?? null,
        metadata: entry.metadata,
        ip: entry.ip ?? null,
        userAgent: entry.userAgent ?? null,
      },
    });
  } catch (error) {
    logger.error("audit_write_failed", { action: entry.action, error: String(error) });
  }
}

export async function auditFromContext(
  ctx: AuthContext,
  action: string,
  resourceType: string,
  resourceId?: string | null,
  metadata?: Prisma.InputJsonValue,
): Promise<void> {
  await recordAudit({
    teamId: ctx.team.id,
    actorUserId: ctx.user.id,
    action,
    resourceType,
    resourceId,
    metadata,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
}
