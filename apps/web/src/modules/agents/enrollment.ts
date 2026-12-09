import { prisma } from "@/lib/prisma";
import { hashSecret, randomToken } from "@/lib/crypto";
import { ApiError, ConflictError, NotFoundError } from "@/lib/errors";
import { checkRateLimit } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";
import { recordAudit } from "@/lib/audit";
import type { EnrollAgentInput } from "@mt5/validation";
import { PROTOCOL_VERSION } from "@mt5/protocol";

/**
 * Exchanges a one-time admin-issued enrollment token for a long-lived agent
 * credential. The agent secret is only ever returned in this response; only
 * its HMAC is stored.
 */
export async function enrollAgent(input: EnrollAgentInput, ip: string) {
  const ipLimit = checkRateLimit(`agent-enroll:ip:${ip}`, 20, 10 * 60 * 1000);
  if (!ipLimit.allowed) {
    throw new ApiError(429, "RATE_LIMITED", "Too many enrollment attempts", {
      retryAfterSeconds: ipLimit.retryAfterSeconds,
    });
  }
  const tokenLimit = checkRateLimit(`agent-enroll:token:${hashSecret(input.token).slice(0, 24)}`, 10, 10 * 60 * 1000);
  if (!tokenLimit.allowed) {
    throw new ApiError(429, "RATE_LIMITED", "Too many enrollment attempts", {
      retryAfterSeconds: tokenLimit.retryAfterSeconds,
    });
  }

  const tokenHash = hashSecret(input.token);
  const token = await prisma.agentEnrollmentToken.findUnique({
    where: { tokenHash },
    include: { vps: { select: { id: true, name: true, teamId: true, deletedAt: true } } },
  });

  const now = new Date();
  if (!token || token.usedAt || token.expiresAt <= now || token.vps.deletedAt) {
    logger.warn("agent_enrollment_rejected", { ip, reason: "invalid_token" });
    throw new ApiError(401, "UNAUTHENTICATED", "Enrollment token is invalid, expired or already used");
  }

  const agentToken = randomToken(48);
  const agentTokenHash = hashSecret(agentToken);

  const result = await prisma.$transaction(async (tx) => {
    const consumed = await tx.agentEnrollmentToken.updateMany({
      where: { id: token.id, usedAt: null, expiresAt: { gt: now } },
      data: { usedAt: now },
    });
    if (consumed.count !== 1) {
      throw new ConflictError("Enrollment token has already been used");
    }

    const agent = await tx.agent.upsert({
      where: { vpsId: token.vpsId },
      create: {
        teamId: token.teamId,
        vpsId: token.vpsId,
        name: input.agentName ?? `Agent ${token.vps.name}`,
        tokenHash: agentTokenHash,
        status: "ACTIVE",
        version: input.version,
        protocolVersion: PROTOCOL_VERSION,
        lastIp: ip,
        enrolledAt: now,
      },
      update: {
        name: input.agentName ?? undefined,
        tokenHash: agentTokenHash,
        status: "ACTIVE",
        revokedAt: null,
        version: input.version,
        protocolVersion: PROTOCOL_VERSION,
        lastIp: ip,
        enrolledAt: now,
        lastSeenAt: null,
      },
    });

    await tx.vps.update({
      where: { id: token.vpsId },
      data: {
        enrolledAt: now,
        status: "OFFLINE",
        os: input.os,
        hostname: input.hostname,
      },
    });

    return agent;
  });

  await recordAudit({
    teamId: token.teamId,
    actorUserId: token.createdById,
    action: "agent.enroll",
    resourceType: "agent",
    resourceId: result.id,
    metadata: { vpsId: token.vpsId, hostname: input.hostname, version: input.version },
    ip,
  });

  return {
    agentId: result.id,
    agentToken,
    vpsId: token.vpsId,
    protocolVersion: PROTOCOL_VERSION,
    note: "Store this credential on the Windows VPS. It is shown once.",
  };
}

export async function getEnrollmentInfo(vpsId: string, teamId: string) {
  const vps = await prisma.vps.findFirst({
    where: { id: vpsId, teamId, deletedAt: null },
    include: { agent: { select: { id: true, status: true, enrolledAt: true, lastSeenAt: true } } },
  });
  if (!vps) throw new NotFoundError("VPS not found");
  return vps;
}
