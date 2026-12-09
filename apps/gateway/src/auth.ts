import { createHmac, timingSafeEqual } from "node:crypto";
import { jwtVerify } from "jose";
import type { AgentIdentity, BrowserIdentity } from "./types.js";
import { prisma, env } from "./config.js";

function hashSecret(value: string): string {
  return createHmac("sha256", env.AUTH_SECRET).update(value).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, "hex");
  const bufferB = Buffer.from(b, "hex");
  if (bufferA.length !== bufferB.length) return false;
  return timingSafeEqual(bufferA, bufferB);
}

export async function authenticateAgent(
  agentId: unknown,
  token: unknown,
): Promise<AgentIdentity | null> {
  if (typeof agentId !== "string" || typeof token !== "string") return null;
  if (agentId.length > 128 || token.length > 512) return null;

  const agent = await prisma.agent.findUnique({
    where: { id: agentId },
    include: {
      vps: { select: { id: true, name: true, teamId: true, deletedAt: true } },
      team: { select: { deletedAt: true } },
    },
  });
  if (!agent || agent.status !== "ACTIVE" || agent.revokedAt) return null;
  if (agent.vps.deletedAt || agent.team.deletedAt) return null;
  if (!safeEqualHex(hashSecret(token), agent.tokenHash)) return null;

  return {
    agentId: agent.id,
    teamId: agent.teamId,
    vpsId: agent.vpsId,
    vpsName: agent.vps.name,
  };
}

export async function authenticateBrowser(token: unknown): Promise<BrowserIdentity | null> {
  if (typeof token !== "string" || token.length > 4096) return null;
  let payload: Record<string, unknown>;
  try {
    const result = await jwtVerify(token, new TextEncoder().encode(env.REALTIME_JWT_SECRET), {
      issuer: "mt5-web",
      audience: "mt5-realtime",
      algorithms: ["HS256"],
    });
    payload = result.payload as Record<string, unknown>;
  } catch {
    return null;
  }
  const sessionId = payload.sid;
  const teamId = payload.tid;
  const userId = payload.sub;
  if (typeof sessionId !== "string" || typeof teamId !== "string" || typeof userId !== "string") {
    return null;
  }

  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    include: { user: { select: { id: true, isActive: true, deletedAt: true } } },
  });
  if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
  if (session.userId !== userId || !session.user.isActive || session.user.deletedAt) return null;

  const membership = await prisma.teamMembership.findUnique({
    where: { teamId_userId: { teamId, userId } },
    include: { team: { select: { deletedAt: true } } },
  });
  if (!membership || membership.team.deletedAt) return null;

  return {
    userId,
    teamId,
    role: membership.role,
    sessionId,
  };
}

/** Re-checks a browser session on its periodic liveness timer. */
export async function sessionStillValid(identity: BrowserIdentity): Promise<boolean> {
  const session = await prisma.session.findUnique({
    where: { id: identity.sessionId },
    include: { user: { select: { isActive: true, deletedAt: true } } },
  });
  if (!session || session.revokedAt || session.expiresAt <= new Date()) return false;
  if (!session.user.isActive || session.user.deletedAt) return false;
  const membership = await prisma.teamMembership.findUnique({
    where: { teamId_userId: { teamId: identity.teamId, userId: identity.userId } },
  });
  return Boolean(membership);
}
