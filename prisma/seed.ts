/**
 * Development seed.
 *
 * WARNING: this script deletes and recreates the seeded team (matched by
 * SEED_TEAM_SLUG) and all of its operational data. It never touches users who
 * belong to other teams. Do not run it against production.
 */
import { config as loadEnv } from "dotenv";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const dir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(dir, "../.env") });

const prisma = new PrismaClient();

const TEAM_NAME = process.env.SEED_TEAM_NAME ?? "Operations";
const TEAM_SLUG = process.env.SEED_TEAM_SLUG ?? "operations";
const ADMIN_EMAIL = (process.env.SEED_ADMIN_EMAIL ?? "admin@example.com").toLowerCase();
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD ?? "ChangeMe123!ChangeMe";
const ADMIN_NAME = process.env.SEED_ADMIN_NAME ?? "Platform Admin";
const OPERATOR_EMAIL = "operator@example.com";
const OPERATOR_PASSWORD = "Operator123!Operator";
const VIEWER_EMAIL = "viewer@example.com";
const VIEWER_PASSWORD = "Viewer123!ViewerPass";

const RUNTIME_CONFIG = {
  maxOpenPositions: 3,
  riskPercent: 1,
  maxSpreadPoints: 30,
  dailyLossLimitPercent: 5,
  tradeStartHour: 0,
  tradeEndHour: 23,
  closeOnEquityStop: false,
};

function hashAgentToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function upsertUser(email: string, name: string, password: string) {
  const passwordHash = await bcrypt.hash(password, 12);
  return prisma.user.upsert({
    where: { email },
    create: { email, name, passwordHash },
    update: { name, passwordHash, isActive: true, deletedAt: null },
  });
}

async function main() {
  const existing = await prisma.team.findUnique({ where: { slug: TEAM_SLUG } });
  if (existing) {
    await prisma.team.delete({ where: { id: existing.id } });
  }

  const team = await prisma.team.create({
    data: { name: TEAM_NAME, slug: TEAM_SLUG },
  });

  const [admin, operator, viewer] = await Promise.all([
    upsertUser(ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD),
    upsertUser(OPERATOR_EMAIL, "Sam Operator", OPERATOR_PASSWORD),
    upsertUser(VIEWER_EMAIL, "Vera Viewer", VIEWER_PASSWORD),
  ]);

  await prisma.teamMembership.createMany({
    data: [
      { teamId: team.id, userId: admin.id, role: "ADMIN" },
      { teamId: team.id, userId: operator.id, role: "USER" },
      { teamId: team.id, userId: viewer.id, role: "VIEWER" },
    ],
  });

  const vps = await prisma.vps.create({
    data: {
      teamId: team.id,
      name: "London VPS 01",
      hostname: "win-lon-01",
      notes: "Seed data: replace with a real enrolled VPS before issuing commands.",
      status: "ONLINE",
      os: "Windows Server 2022",
      cpuPercent: 18.4,
      memoryPercent: 42.7,
      lastSeenAt: new Date(),
      enrolledAt: new Date(),
    },
  });

  await prisma.agent.create({
    data: {
      teamId: team.id,
      vpsId: vps.id,
      name: "agent-win-lon-01",
      // Seed agents cannot connect: a fixed dummy hash is not a usable token.
      tokenHash: hashAgentToken(`seed-${randomBytes(16).toString("hex")}`),
      status: "ACTIVE",
      version: "1.0.0",
      protocolVersion: 1,
      lastSeenAt: new Date(),
      lastIp: "127.0.0.1",
      enrolledAt: new Date(),
    },
  });

  const terminal = await prisma.terminal.create({
    data: {
      teamId: team.id,
      vpsId: vps.id,
      terminalKey: "TERM-LON-01",
      path: "C:\\Program Files\\MetaTrader 5\\terminal64.exe",
      version: "5.0 build 4755",
      status: "ONLINE",
      lastSeenAt: new Date(),
    },
  });

  const account = await prisma.tradingAccount.create({
    data: {
      teamId: team.id,
      login: "51234567",
      broker: "Example Broker Ltd",
      server: "Example-Live01",
      currency: "USD",
      leverage: 100,
      balance: 100000,
      equity: 101250.5,
      margin: 1250.5,
      freeMargin: 100000,
      floatingPl: 1250.5,
      status: "ONLINE",
      lastUpdateAt: new Date(),
      currentTerminal: { connect: { id: terminal.id } },
    },
  });

  await prisma.accountSession.create({
    data: { teamId: team.id, accountId: account.id, terminalId: terminal.id },
  });

  await prisma.accountPermission.createMany({
    data: [
      {
        teamId: team.id,
        userId: operator.id,
        accountId: account.id,
        capabilities: ["START", "PAUSE", "STOP", "CLOSE"],
      },
      {
        teamId: team.id,
        userId: viewer.id,
        accountId: account.id,
        capabilities: ["MONITOR"],
      },
    ],
  });

  const bot = await prisma.bot.create({
    data: {
      teamId: team.id,
      accountId: account.id,
      terminalId: terminal.id,
      name: "EURUSD London breakout",
      strategy: "London breakout v2",
      symbol: "EURUSD",
      magicNumber: 10001,
      botKey: randomBytes(32).toString("hex"),
      desiredState: "RUNNING",
      actualState: "RUNNING",
      runtimeConfigVersion: 1,
      createdById: admin.id,
    },
  });

  const configuration = await prisma.botConfiguration.create({
    data: { botId: bot.id, currentVersion: 1 },
  });
  await prisma.botConfigurationVersion.create({
    data: {
      teamId: team.id,
      botId: bot.id,
      configurationId: configuration.id,
      version: 1,
      config: RUNTIME_CONFIG,
      changeNote: "Seed configuration",
      createdById: admin.id,
      publishedAt: new Date(),
    },
  });

  await prisma.botInstance.create({
    data: {
      botId: bot.id,
      accountId: account.id,
      terminalId: terminal.id,
      eaInstanceId: "seed-ea-instance-01",
      status: "RUNNING",
      version: "1.0.0",
      symbol: "EURUSD",
      magicNumber: 10001,
      runtimeConfigVersion: 1,
      lastHeartbeatAt: new Date(),
      connectedAt: new Date(),
    },
  });

  await prisma.positionSnapshot.create({
    data: {
      teamId: team.id,
      accountId: account.id,
      botId: bot.id,
      ticket: "210000001",
      symbol: "EURUSD",
      side: "BUY",
      volume: 0.5,
      openPrice: 1.08421,
      currentPrice: 1.08692,
      stopLoss: 1.081,
      takeProfit: 1.091,
      profit: 135.5,
      commission: -3.5,
      swap: 0,
      magicNumber: 10001,
      openedAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
    },
  });

  await prisma.pendingOrderSnapshot.create({
    data: {
      teamId: team.id,
      accountId: account.id,
      botId: bot.id,
      ticket: "210000002",
      symbol: "EURUSD",
      orderType: "BUY_LIMIT",
      volume: 0.25,
      price: 1.0825,
      stopLoss: 1.0795,
      takeProfit: 1.0885,
      magicNumber: 10001,
      placedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    },
  });

  const now = Date.now();
  const trades = [
    { ticket: "209900101", side: "BUY", volume: 0.2, entry: 1.0801, exit: 1.0834, profit: 66, days: 1 },
    { ticket: "209900102", side: "SELL", volume: 0.3, entry: 1.0902, exit: 1.0888, profit: 42, days: 1 },
    { ticket: "209900103", side: "BUY", volume: 0.1, entry: 1.0755, exit: 1.0732, profit: -23, days: 2 },
    { ticket: "209900104", side: "BUY", volume: 0.4, entry: 1.079, exit: 1.0842, profit: 208, days: 3 },
    { ticket: "209900105", side: "SELL", volume: 0.2, entry: 1.0871, exit: 1.0899, profit: -56, days: 3 },
  ] as const;

  await prisma.trade.createMany({
    data: trades.map((trade) => ({
      teamId: team.id,
      accountId: account.id,
      botId: bot.id,
      ticket: trade.ticket,
      orderTicket: trade.ticket,
      symbol: "EURUSD",
      side: trade.side,
      volume: trade.volume,
      entryPrice: trade.entry,
      exitPrice: trade.exit,
      profit: trade.profit,
      commission: -1.2,
      swap: 0,
      magicNumber: 10001,
      openedAt: new Date(now - trade.days * 24 * 60 * 60 * 1000 - 60 * 60 * 1000),
      closedAt: new Date(now - trade.days * 24 * 60 * 60 * 1000),
      attributionSource: "MAGIC",
    })),
  });

  const command = await prisma.command.create({
    data: {
      teamId: team.id,
      accountId: account.id,
      vpsId: vps.id,
      terminalId: terminal.id,
      botId: bot.id,
      type: "START",
      payload: {},
      state: "COMPLETED",
      idempotencyKey: "seed-start-command-1",
      requestedById: admin.id,
      expiresAt: new Date(now + 60_000),
      dispatchedAt: new Date(now - 50_000),
      acknowledgedAt: new Date(now - 45_000),
      completedAt: new Date(now - 40_000),
      attemptCount: 1,
    },
  });
  await prisma.commandExecution.create({
    data: {
      commandId: command.id,
      status: "COMPLETED",
      detail: { source: "SEED", state: "RUNNING" },
      startedAt: new Date(now - 45_000),
      finishedAt: new Date(now - 40_000),
    },
  });

  await prisma.auditLog.createMany({
    data: [
      {
        teamId: team.id,
        actorUserId: admin.id,
        action: "bot.create",
        resourceType: "bot",
        resourceId: bot.id,
        metadata: { name: bot.name, symbol: bot.symbol },
      },
      {
        teamId: team.id,
        actorUserId: admin.id,
        action: "permissions.update",
        resourceType: "user",
        resourceId: operator.id,
        metadata: { accountId: account.id, capabilities: ["START", "PAUSE", "STOP", "CLOSE"] },
      },
    ],
  });

  await prisma.agentLog.create({
    data: {
      teamId: team.id,
      vpsId: vps.id,
      level: "INFO",
      message: "Seed agent log: terminal discovery completed.",
      context: { terminals: 1 },
    },
  });

  console.log("Seed complete.");
  console.log(`Team:      ${TEAM_NAME} (${TEAM_SLUG})`);
  console.log(`Admin:     ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
  console.log(`Operator:  ${OPERATOR_EMAIL} / ${OPERATOR_PASSWORD}`);
  console.log(`Viewer:    ${VIEWER_EMAIL} / ${VIEWER_PASSWORD}`);
  console.log(`Bot:       ${bot.name} (${bot.id})`);
  console.log("The seeded agent is a placeholder and cannot connect. Enroll a real agent to issue commands.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
