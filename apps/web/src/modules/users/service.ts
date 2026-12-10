import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { auditFromContext } from "@/lib/audit";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { requireAdmin } from "@/lib/scope";
import { hashPassword } from "@/lib/crypto";
import { iso } from "@/lib/serialize";
import { effectiveAccountCapabilities, type Capability } from "@mt5/shared-types";
import type { CreateUserInput, UpdateUserInput, UpdatePermissionsInput } from "@mt5/validation";

export async function listUsers(ctx: AuthContext) {
  requireAdmin(ctx);
  const memberships = await prisma.teamMembership.findMany({
    where: { teamId: ctx.team.id },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
          isActive: true,
          createdAt: true,
          accountPermissions: {
            where: { teamId: ctx.team.id },
            select: { accountId: true, capabilities: true },
          },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  return memberships.map((membership) => ({
    id: membership.user.id,
    membershipId: membership.id,
    name: membership.user.name,
    email: membership.user.email,
    role: membership.role,
    isActive: membership.user.isActive,
    createdAt: iso(membership.user.createdAt),
    permissionCount: membership.user.accountPermissions.length,
    isSelf: membership.user.id === ctx.user.id,
  }));
}

export async function createUser(ctx: AuthContext, input: CreateUserInput) {
  requireAdmin(ctx);
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new ConflictError("Đã tồn tại người dùng với email này");

  const passwordHash = await hashPassword(input.password);
  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: { email, name: input.name, passwordHash },
    });
    await tx.teamMembership.create({
      data: { teamId: ctx.team.id, userId: created.id, role: input.role },
    });
    return created;
  });

  await auditFromContext(ctx, "user.create", "user", user.id, {
    email,
    role: input.role,
  });
  return { id: user.id, email: user.email, name: user.name, role: input.role };
}

export async function updateUser(ctx: AuthContext, userId: string, input: UpdateUserInput) {
  requireAdmin(ctx);
  const membership = await prisma.teamMembership.findUnique({
    where: { teamId_userId: { teamId: ctx.team.id, userId } },
    include: { user: true },
  });
  if (!membership) throw new NotFoundError("Không tìm thấy người dùng");

  if (userId === ctx.user.id) {
    if (input.role && input.role !== "ADMIN") {
      throw new ValidationError("Bạn không thể tự gỡ vai trò quản trị viên của chính mình");
    }
    if (input.isActive === false) {
      throw new ValidationError("Bạn không thể tự vô hiệu hoá tài khoản của chính mình");
    }
  }

  const revokeSessions = input.isActive === false || Boolean(input.password);
  const passwordHash = input.password ? await hashPassword(input.password) : undefined;

  await prisma.$transaction(async (tx) => {
    if (input.name || input.isActive !== undefined || passwordHash) {
      await tx.user.update({
        where: { id: userId },
        data: {
          name: input.name,
          isActive: input.isActive,
          ...(passwordHash ? { passwordHash } : {}),
        },
      });
    }
    if (input.role && input.role !== membership.role) {
      await tx.teamMembership.update({
        where: { id: membership.id },
        data: { role: input.role },
      });
    }
    if (revokeSessions) {
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  });

  await auditFromContext(ctx, "user.update", "user", userId, {
    fields: Object.keys(input).filter((key) => key !== "password"),
    sessionsRevoked: revokeSessions,
  });
  return { id: userId };
}

export async function getPermissionsForUser(ctx: AuthContext, userId: string) {
  requireAdmin(ctx);
  const membership = await prisma.teamMembership.findUnique({
    where: { teamId_userId: { teamId: ctx.team.id, userId } },
    include: { user: { select: { id: true, name: true, email: true, isActive: true } } },
  });
  if (!membership) throw new NotFoundError("Không tìm thấy người dùng");

  const [accounts, permissions] = await Promise.all([
    prisma.tradingAccount.findMany({
      where: { teamId: ctx.team.id, deletedAt: null },
      select: {
        id: true,
        login: true,
        broker: true,
        server: true,
        currency: true,
        currentTerminal: { select: { vps: { select: { name: true } } } },
      },
      orderBy: { login: "asc" },
    }),
    prisma.accountPermission.findMany({
      where: { userId, teamId: ctx.team.id },
    }),
  ]);

  const permissionMap = new Map(permissions.map((p) => [p.accountId, p.capabilities]));
  return {
    user: membership.user,
    role: membership.role,
    accounts: accounts.map((account) => {
      const granted = (permissionMap.get(account.id) ?? []) as Capability[];
      return {
        id: account.id,
        login: account.login,
        broker: account.broker,
        server: account.server,
        currency: account.currency,
        vpsName: account.currentTerminal?.vps.name ?? null,
        grantedCapabilities: granted,
        effectiveCapabilities: effectiveAccountCapabilities(membership.role, granted),
      };
    }),
  };
}

export async function updatePermissions(
  ctx: AuthContext,
  userId: string,
  input: UpdatePermissionsInput,
) {
  requireAdmin(ctx);
  const membership = await prisma.teamMembership.findUnique({
    where: { teamId_userId: { teamId: ctx.team.id, userId } },
  });
  if (!membership) throw new NotFoundError("Không tìm thấy người dùng");

  const uniqueAccountIds = Array.from(new Set(input.permissions.map((p) => p.accountId)));
  const accounts = await prisma.tradingAccount.findMany({
    where: { id: { in: uniqueAccountIds }, teamId: ctx.team.id, deletedAt: null },
    select: { id: true },
  });
  if (accounts.length !== uniqueAccountIds.length) {
    throw new ValidationError("Một hoặc nhiều tài khoản không thuộc team này");
  }

  await prisma.$transaction(async (tx) => {
    await tx.accountPermission.deleteMany({
      where: {
        userId,
        teamId: ctx.team.id,
        accountId: { notIn: uniqueAccountIds.length ? uniqueAccountIds : ["__none__"] },
      },
    });
    for (const permission of input.permissions) {
      await tx.accountPermission.upsert({
        where: { userId_accountId: { userId, accountId: permission.accountId } },
        create: {
          teamId: ctx.team.id,
          userId,
          accountId: permission.accountId,
          capabilities: permission.capabilities,
        },
        update: { capabilities: permission.capabilities, teamId: ctx.team.id },
      });
    }
  });

  await auditFromContext(ctx, "permissions.update", "user", userId, {
    accounts: input.permissions.map((p) => ({
      accountId: p.accountId,
      capabilities: p.capabilities,
    })),
  });
  return { updated: true };
}

export async function listTeamAccountsForAdmin(ctx: AuthContext) {
  requireAdmin(ctx);
  const accounts = await prisma.tradingAccount.findMany({
    where: { teamId: ctx.team.id, deletedAt: null },
    select: {
      id: true,
      login: true,
      broker: true,
      server: true,
      currency: true,
      currentTerminal: { select: { vps: { select: { name: true } } } },
    },
    orderBy: { login: "asc" },
  });
  return accounts.map((account) => ({
    id: account.id,
    login: account.login,
    broker: account.broker,
    server: account.server,
    currency: account.currency,
    vpsName: account.currentTerminal?.vps.name ?? null,
  }));
}
