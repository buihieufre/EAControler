import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import type { Capability, Role } from "@mt5/shared-types";

export function unique(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}

export interface Fixture {
  teamId: string;
  vpsId: string;
  terminalId: string;
  accountId: string;
  botId: string;
  adminId: string;
  operatorId: string;
  viewerId: string;
}

export async function createFixture(): Promise<Fixture> {
  const team = await prisma.team.create({
    data: { name: unique("Team"), slug: unique("team") },
  });
  const [admin, operator, viewer] = await Promise.all(
    ["admin", "operator", "viewer"].map((role) =>
      prisma.user.create({
        data: {
          email: `${unique(role)}@example.test`,
          name: `${role} user`,
          passwordHash: "not-used-in-integration-tests",
        },
      }),
    ),
  );
  await prisma.teamMembership.createMany({
    data: [
      { teamId: team.id, userId: admin.id, role: "ADMIN" },
      { teamId: team.id, userId: operator.id, role: "USER" },
      { teamId: team.id, userId: viewer.id, role: "VIEWER" },
    ],
  });

  const vps = await prisma.vps.create({
    data: { teamId: team.id, name: unique("vps"), status: "ONLINE", lastSeenAt: new Date() },
  });
  const terminal = await prisma.terminal.create({
    data: {
      teamId: team.id,
      vpsId: vps.id,
      terminalKey: unique("terminal"),
      path: "C:\\MT5\\terminal64.exe",
      status: "ONLINE",
    },
  });
  const account = await prisma.tradingAccount.create({
    data: {
      teamId: team.id,
      login: String(Math.floor(1_000_000 + Math.random() * 8_999_999)),
      broker: "Test Broker",
      server: "Test-Live",
      currency: "USD",
      status: "ONLINE",
      currentTerminal: { connect: { id: terminal.id } },
    },
  });
  const bot = await prisma.bot.create({
    data: {
      teamId: team.id,
      accountId: account.id,
      terminalId: terminal.id,
      name: unique("bot"),
      strategy: "integration",
      symbol: "EURUSD",
      magicNumber: 20001,
      botKey: randomUUID(),
      desiredState: "STOPPED",
    },
  });

  return {
    teamId: team.id,
    vpsId: vps.id,
    terminalId: terminal.id,
    accountId: account.id,
    botId: bot.id,
    adminId: admin.id,
    operatorId: operator.id,
    viewerId: viewer.id,
  };
}

export async function grant(
  fixture: Fixture,
  userId: string,
  capabilities: Capability[],
): Promise<void> {
  await prisma.accountPermission.create({
    data: {
      teamId: fixture.teamId,
      userId,
      accountId: fixture.accountId,
      capabilities,
    },
  });
}

export async function ctxFor(
  fixture: Fixture,
  userId: string,
  role: Role,
): Promise<AuthContext> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const team = await prisma.team.findUniqueOrThrow({ where: { id: fixture.teamId } });
  return {
    user: { id: user.id, name: user.name, email: user.email },
    team: { id: team.id, name: team.name, slug: team.slug },
    role,
    sessionId: "integration-session",
    csrfHash: "integration-csrf",
    ip: "127.0.0.1",
    userAgent: "vitest",
  };
}

export async function destroyFixture(fixture: Fixture): Promise<void> {
  const memberships = await prisma.teamMembership.findMany({
    where: { teamId: fixture.teamId },
    select: { userId: true },
  });
  await prisma.team.delete({ where: { id: fixture.teamId } });
  await prisma.user.deleteMany({ where: { id: { in: memberships.map((m) => m.userId) } } });
}
