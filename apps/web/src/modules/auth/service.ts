import { prisma } from "@/lib/prisma";
import {
  authenticateCredentials,
  clearAuthCookies,
  createSession,
  revokeCurrentSession,
  setAuthCookies,
  type AuthContext,
} from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { ApiError, UnauthenticatedError } from "@/lib/errors";
import { checkRateLimit, resetRateLimit } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";
import type { LoginInput } from "@mt5/validation";
import type { Role } from "@mt5/shared-types";

export interface LoginResult {
  user: { id: string; name: string; email: string };
  team: { id: string; name: string; slug: string };
  role: Role;
}

export async function loginUser(
  input: LoginInput,
  ip: string,
  userAgent: string,
): Promise<LoginResult> {
  const ipKey = `login:ip:${ip}`;
  const emailKey = `login:email:${input.email.trim().toLowerCase()}`;
  const ipLimit = checkRateLimit(ipKey, 30, 10 * 60 * 1000);
  if (!ipLimit.allowed) {
    throw new ApiError(429, "RATE_LIMITED", "Quá nhiều lần đăng nhập. Vui lòng thử lại sau.", {
      retryAfterSeconds: ipLimit.retryAfterSeconds,
    });
  }
  const emailLimit = checkRateLimit(emailKey, 8, 5 * 60 * 1000);
  if (!emailLimit.allowed) {
    throw new ApiError(429, "RATE_LIMITED", "Quá nhiều lần đăng nhập. Vui lòng thử lại sau.", {
      retryAfterSeconds: emailLimit.retryAfterSeconds,
    });
  }

  const user = await authenticateCredentials(input.email, input.password);
  if (!user) {
    logger.warn("login_failed", { email: input.email.trim().toLowerCase(), ip });
    throw new UnauthenticatedError("Email hoặc mật khẩu không đúng");
  }

  const membership = await prisma.teamMembership.findFirst({
    where: { userId: user.id, team: { deletedAt: null } },
    orderBy: { createdAt: "asc" },
    include: { team: true, user: true },
  });
  if (!membership) {
    logger.warn("login_no_membership", { userId: user.id, ip });
    throw new ApiError(403, "FORBIDDEN", "Tài khoản của bạn chưa được gán vào team nào");
  }

  const session = await createSession(user.id, ip, userAgent);
  await setAuthCookies(session, membership.teamId);
  resetRateLimit(emailKey);

  await recordAudit({
    teamId: membership.teamId,
    actorUserId: user.id,
    action: "auth.login",
    resourceType: "session",
    resourceId: session.sessionId,
    ip,
    userAgent,
  });

  return {
    user: { id: membership.user.id, name: membership.user.name, email: membership.user.email },
    team: { id: membership.team.id, name: membership.team.name, slug: membership.team.slug },
    role: membership.role,
  };
}

export async function logoutUser(ctx: AuthContext): Promise<void> {
  await revokeCurrentSession();
  await clearAuthCookies();
  await recordAudit({
    teamId: ctx.team.id,
    actorUserId: ctx.user.id,
    action: "auth.logout",
    resourceType: "session",
    resourceId: ctx.sessionId,
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
}

export async function getMe(ctx: AuthContext) {
  const memberships = await prisma.teamMembership.findMany({
    where: { userId: ctx.user.id, team: { deletedAt: null } },
    include: { team: { select: { id: true, name: true, slug: true } } },
    orderBy: { createdAt: "asc" },
  });
  return {
    user: ctx.user,
    team: ctx.team,
    role: ctx.role,
    memberships: memberships.map((membership) => ({
      teamId: membership.team.id,
      teamName: membership.team.name,
      teamSlug: membership.team.slug,
      role: membership.role,
    })),
  };
}
