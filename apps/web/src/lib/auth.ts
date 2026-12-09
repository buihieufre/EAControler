import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { constantTimeEqual, hashSecret, randomToken } from "./crypto";
import { getEnv } from "./env";
import { getClientIp, getUserAgent } from "./request";
import { UnauthenticatedError, ForbiddenError } from "./errors";
import { logger } from "./logger";
import type { Role } from "@mt5/shared-types";

export const SESSION_COOKIE = "mt5_session";
export const CSRF_COOKIE = "mt5_csrf";
export const TEAM_COOKIE = "mt5_team";

export interface AuthContext {
  user: { id: string; name: string; email: string };
  team: { id: string; name: string; slug: string };
  role: Role;
  sessionId: string;
  csrfHash: string;
  ip: string;
  userAgent: string;
}

export interface CreatedSession {
  token: string;
  csrfToken: string;
  expiresAt: Date;
  sessionId: string;
}

/** Verifies email/password and returns the user id. Does not create a session. */
export async function authenticateCredentials(
  email: string,
  password: string,
): Promise<{ id: string } | null> {
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { id: true, passwordHash: true, isActive: true, deletedAt: true },
  });
  const { verifyPassword, DUMMY_PASSWORD_HASH } = await import("./crypto");
  if (!user || !user.isActive || user.deletedAt) {
    // Perform a bcrypt comparison anyway to reduce user-enumeration timing.
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
    return null;
  }
  const valid = await verifyPassword(password, user.passwordHash);
  return valid ? { id: user.id } : null;
}

export async function createSession(
  userId: string,
  ip: string,
  userAgent: string,
): Promise<CreatedSession> {
  const token = randomToken(32);
  const csrfToken = randomToken(24);
  const expiresAt = new Date(Date.now() + getEnv().SESSION_TTL_HOURS * 60 * 60 * 1000);
  const session = await prisma.session.create({
    data: {
      userId,
      tokenHash: hashSecret(token),
      csrfHash: hashSecret(csrfToken),
      expiresAt,
      ip,
      userAgent,
    },
    select: { id: true },
  });
  return { token, csrfToken, expiresAt, sessionId: session.id };
}

export async function setAuthCookies(session: CreatedSession, teamId?: string): Promise<void> {
  const store = await cookies();
  const secure = getEnv().COOKIE_SECURE || getEnv().NODE_ENV === "production";
  store.set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    expires: session.expiresAt,
  });
  store.set(CSRF_COOKIE, session.csrfToken, {
    httpOnly: false,
    secure,
    sameSite: "lax",
    path: "/",
    expires: session.expiresAt,
  });
  if (teamId) {
    store.set(TEAM_COOKIE, teamId, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      expires: session.expiresAt,
    });
  }
}

export async function clearAuthCookies(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
  store.delete(CSRF_COOKIE);
  store.delete(TEAM_COOKIE);
}

export async function revokeCurrentSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return;
  await prisma.session.updateMany({
    where: { tokenHash: hashSecret(token), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

/**
 * Resolves the current browser session + team membership.
 * Returns null when unauthenticated or when the user has no active membership.
 */
export async function getAuthContext(request?: Request): Promise<AuthContext | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await prisma.session.findUnique({
    where: { tokenHash: hashSecret(token) },
    include: {
      user: {
        include: {
          memberships: {
            include: { team: { select: { id: true, name: true, slug: true, deletedAt: true } } },
            orderBy: { createdAt: "asc" },
          },
        },
      },
    },
  });

  if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
  if (!session.user.isActive || session.user.deletedAt) return null;

  const memberships = session.user.memberships.filter((m) => !m.team.deletedAt);
  if (memberships.length === 0) return null;

  const requestedTeamId = store.get(TEAM_COOKIE)?.value;
  const membership =
    memberships.find((m) => m.team.id === requestedTeamId) ?? memberships[0];
  if (!membership) return null;

  // Throttled activity update; failures must not break authentication.
  const staleBefore = new Date(Date.now() - 5 * 60 * 1000);
  if (session.lastSeenAt < staleBefore) {
    prisma.session
      .update({ where: { id: session.id }, data: { lastSeenAt: new Date() } })
      .catch((error) => logger.warn("session_last_seen_update_failed", { error: String(error) }));
  }

  return {
    user: { id: session.user.id, name: session.user.name, email: session.user.email },
    team: { id: membership.team.id, name: membership.team.name, slug: membership.team.slug },
    role: membership.role,
    sessionId: session.id,
    csrfHash: session.csrfHash,
    ip: request ? getClientIp(request) : "server",
    userAgent: request ? getUserAgent(request) : "server",
  };
}

export async function requireAuthContext(request?: Request): Promise<AuthContext> {
  const context = await getAuthContext(request);
  if (!context) throw new UnauthenticatedError();
  return context;
}

/** Verifies the double-submit CSRF token and (when present) the Origin header. */
export async function verifyCsrf(request: Request, csrfHash: string): Promise<void> {
  const headerToken = request.headers.get("x-csrf-token");
  const store = await cookies();
  const cookieToken = store.get(CSRF_COOKIE)?.value;

  if (!headerToken || !cookieToken || !constantTimeEqual(headerToken, cookieToken)) {
    throw new ForbiddenError("CSRF validation failed");
  }
  if (!constantTimeEqual(hashSecret(headerToken), csrfHash)) {
    throw new ForbiddenError("CSRF validation failed");
  }

  const origin = request.headers.get("origin");
  if (origin) {
    const allowedOrigin = new URL(getEnv().APP_URL).origin;
    let requestOrigin: string;
    try {
      requestOrigin = new URL(origin).origin;
    } catch {
      throw new ForbiddenError("Invalid origin");
    }
    if (requestOrigin !== allowedOrigin) {
      throw new ForbiddenError("Cross-origin request rejected");
    }
  }
}

export async function switchTeam(ctx: AuthContext, teamId: string): Promise<void> {
  const membership = await prisma.teamMembership.findUnique({
    where: { teamId_userId: { teamId, userId: ctx.user.id } },
    include: { team: { select: { deletedAt: true } } },
  });
  if (!membership || membership.team.deletedAt) {
    throw new ForbiddenError("You are not a member of that team");
  }
  const store = await cookies();
  const secure = getEnv().COOKIE_SECURE || getEnv().NODE_ENV === "production";
  store.set(TEAM_COOKIE, teamId, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
  });
}
