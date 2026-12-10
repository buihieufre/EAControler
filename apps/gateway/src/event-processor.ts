import type { Prisma } from "@prisma/client";
import {
  agentEventSchema,
  runtimeConfigSchema,
  type AgentEvent,
  type AgentEventOf,
  type RuntimeConfig,
} from "@mt5/protocol";
import { prisma } from "./config.js";
import { logger } from "./logger.js";
import { emitBrowserEvent, type BrowserEventTarget } from "./notifications.js";
import type { AgentAck, AgentIdentity } from "./types.js";

interface Notification {
  target: BrowserEventTarget;
  eventType: string;
  payload: Record<string, unknown>;
}

interface HandlerOutcome {
  ack: AgentAck;
  notifications: Notification[];
}

type Tx = Prisma.TransactionClient;

const TERMINAL_STATES = new Set(["COMPLETED", "FAILED", "EXPIRED"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonContext(value: unknown): Prisma.InputJsonValue | undefined {
  if (!isRecord(value)) return undefined;
  try {
    JSON.stringify(value);
    return value as Prisma.InputJsonValue;
  } catch {
    return undefined;
  }
}

function asDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isDuplicateEventError(error: unknown): boolean {
  if (!isRecord(error) || error.code !== "P2002") return false;
  const meta = error.meta;
  if (!isRecord(meta)) return false;
  const target = meta.target;
  return Array.isArray(target) && target.includes("eventId");
}

async function publishedRuntimeConfig(
  tx: Tx,
  botId: string,
  version: number,
): Promise<RuntimeConfig | null> {
  if (version <= 0) return null;
  const row = await tx.botConfigurationVersion.findUnique({
    where: { botId_version: { botId, version } },
    select: { config: true },
  });
  if (!row) return null;
  const parsed = runtimeConfigSchema.safeParse(row.config);
  return parsed.success ? parsed.data : null;
}

// ─────────────────────────── Individual handlers ───────────────────────────

async function handleAgentHeartbeat(
  tx: Tx,
  identity: AgentIdentity,
  event: AgentEventOf<"AGENT_HEARTBEAT">,
  now: Date,
  ip: string | null,
): Promise<HandlerOutcome> {
  const payload = event.payload;
  await tx.agent.update({
    where: { id: identity.agentId },
    data: {
      lastSeenAt: now,
      version: payload.version,
      ...(ip ? { lastIp: ip } : {}),
    },
  });
  const vps = await tx.vps.update({
    where: { id: identity.vpsId },
    data: {
      status: "ONLINE",
      hostname: payload.hostname,
      os: payload.os,
      cpuPercent: payload.cpuPercent ?? null,
      memoryPercent: payload.memoryPercent ?? null,
      lastSeenAt: now,
    },
    select: { id: true, name: true },
  });

  return {
    ack: { ok: true, serverTime: now.toISOString() },
    notifications: [
      {
        target: { teamId: identity.teamId, vpsId: identity.vpsId },
        eventType: "VPS_STATUS",
        payload: {
          vpsId: identity.vpsId,
          vpsName: vps.name,
          status: "ONLINE",
          hostname: payload.hostname,
          os: payload.os,
          cpuPercent: payload.cpuPercent ?? null,
          memoryPercent: payload.memoryPercent ?? null,
          uptimeSeconds: payload.uptimeSeconds,
          agentVersion: payload.version,
          lastSeenAt: now.toISOString(),
        },
      },
    ],
  };
}

async function handleTerminalDiscovered(
  tx: Tx,
  identity: AgentIdentity,
  event: AgentEventOf<"TERMINAL_DISCOVERED">,
  now: Date,
): Promise<HandlerOutcome> {
  const discovered: Array<{ id: string; terminalKey: string; status: string }> = [];
  for (const terminal of event.payload.terminals) {
    const row = await tx.terminal.upsert({
      where: {
        vpsId_terminalKey: { vpsId: identity.vpsId, terminalKey: terminal.terminalKey },
      },
      create: {
        teamId: identity.teamId,
        vpsId: identity.vpsId,
        terminalKey: terminal.terminalKey,
        path: terminal.path,
        version: terminal.version ?? null,
        status: "OFFLINE",
      },
      update: {
        path: terminal.path,
        version: terminal.version ?? null,
      },
      select: { id: true, terminalKey: true, status: true },
    });
    discovered.push(row);
  }

  return {
    ack: { ok: true },
    notifications: [
      {
        target: { teamId: identity.teamId, vpsId: identity.vpsId },
        eventType: "TERMINAL_DISCOVERED",
        payload: {
          vpsId: identity.vpsId,
          terminals: discovered,
          count: discovered.length,
          discoveredAt: now.toISOString(),
        },
      },
    ],
  };
}

async function handleTerminalStatus(
  tx: Tx,
  identity: AgentIdentity,
  event: AgentEventOf<"TERMINAL_STATUS">,
  now: Date,
): Promise<HandlerOutcome> {
  const payload = event.payload;
  const terminal = await tx.terminal.findUnique({
    where: {
      vpsId_terminalKey: { vpsId: identity.vpsId, terminalKey: payload.terminalKey },
    },
    select: { id: true, status: true },
  });
  if (!terminal) {
    return { ack: { ok: true, error: "UNKNOWN_TERMINAL" }, notifications: [] };
  }

  await tx.terminal.update({
    where: { id: terminal.id },
    data: {
      status: payload.status,
      ...(payload.version !== undefined ? { version: payload.version } : {}),
      ...(payload.status === "ONLINE" ? { lastSeenAt: now } : {}),
    },
  });

  return {
    ack: { ok: true },
    notifications: [
      {
        target: { teamId: identity.teamId, vpsId: identity.vpsId },
        eventType: "TERMINAL_STATUS",
        payload: {
          vpsId: identity.vpsId,
          terminalId: terminal.id,
          terminalKey: payload.terminalKey,
          status: payload.status,
          lastSeenAt: payload.status === "ONLINE" ? now.toISOString() : null,
        },
      },
    ],
  };
}

async function attachTerminalToAccount(
  tx: Tx,
  teamId: string,
  terminalId: string,
  accountId: string,
  now: Date,
): Promise<void> {
  const previous = await tx.terminal.findFirst({
    where: { currentAccountId: accountId, id: { not: terminalId } },
    select: { id: true },
  });
  if (previous) {
    await tx.accountSession.updateMany({
      where: { terminalId: previous.id, endedAt: null, accountId: { not: accountId } },
      data: { endedAt: now },
    });
    await tx.terminal.update({
      where: { id: previous.id },
      data: { currentAccountId: null },
    });
  }

  await tx.terminal.update({
    where: { id: terminalId },
    data: { currentAccountId: accountId, lastSeenAt: now, status: "ONLINE" },
  });

  const openSession = await tx.accountSession.findFirst({
    where: { terminalId, accountId, endedAt: null },
    select: { id: true },
  });
  if (!openSession) {
    await tx.accountSession.updateMany({
      where: { terminalId, endedAt: null, accountId: { not: accountId } },
      data: { endedAt: now },
    });
    await tx.accountSession.create({ data: { teamId, accountId, terminalId } });
  }
}

async function handleAccountUpdate(
  tx: Tx,
  identity: AgentIdentity,
  event: AgentEventOf<"ACCOUNT_UPDATE">,
  now: Date,
): Promise<HandlerOutcome> {
  const payload = event.payload;
  const snapshot = payload.account;

  const account = await tx.tradingAccount.findUnique({
    where: {
      teamId_login_server: {
        teamId: identity.teamId,
        login: snapshot.login,
        server: snapshot.server,
      },
    },
    select: { id: true, deletedAt: true },
  });
  if (!account || account.deletedAt) {
    // Accounts are only created through the admin bot provisioning flow.
    return { ack: { ok: true, skipped: true }, notifications: [] };
  }

  const terminal = await tx.terminal.findUnique({
    where: {
      vpsId_terminalKey: { vpsId: identity.vpsId, terminalKey: payload.terminalKey },
    },
    select: { id: true },
  });
  if (!terminal) {
    return { ack: { ok: true, error: "UNKNOWN_TERMINAL" }, notifications: [] };
  }

  await tx.tradingAccount.update({
    where: { id: account.id },
    data: {
      broker: snapshot.broker,
      currency: snapshot.currency,
      leverage: snapshot.leverage ?? null,
      balance: snapshot.balance,
      equity: snapshot.equity,
      margin: snapshot.margin,
      freeMargin: snapshot.freeMargin,
      floatingPl: snapshot.floatingPl,
      status: "ONLINE",
      lastUpdateAt: asDate(snapshot.updatedAt) ?? now,
    },
  });

  await attachTerminalToAccount(tx, identity.teamId, terminal.id, account.id, now);

  const bots = await tx.bot.findMany({
    where: { accountId: account.id, teamId: identity.teamId, deletedAt: null },
    select: { id: true, magicNumber: true },
  });
  const botByMagic = new Map(bots.map((bot) => [bot.magicNumber, bot.id]));

  await tx.positionSnapshot.deleteMany({ where: { accountId: account.id } });
  if (payload.positions.length > 0) {
    await tx.positionSnapshot.createMany({
      data: payload.positions.map((position) => ({
        teamId: identity.teamId,
        accountId: account.id,
        botId: position.magicNumber === null || position.magicNumber === undefined
          ? null
          : botByMagic.get(position.magicNumber) ?? null,
        ticket: position.ticket,
        symbol: position.symbol,
        side: position.side,
        volume: position.volume,
        openPrice: position.openPrice,
        currentPrice: position.currentPrice,
        stopLoss: position.stopLoss ?? null,
        takeProfit: position.takeProfit ?? null,
        profit: position.profit,
        commission: position.commission,
        swap: position.swap,
        magicNumber: position.magicNumber ?? null,
        openedAt: asDate(position.openedAt),
        snapshotAt: now,
      })),
      skipDuplicates: true,
    });
  }

  await tx.pendingOrderSnapshot.deleteMany({ where: { accountId: account.id } });
  if (payload.pendingOrders.length > 0) {
    await tx.pendingOrderSnapshot.createMany({
      data: payload.pendingOrders.map((order) => ({
        teamId: identity.teamId,
        accountId: account.id,
        botId: order.magicNumber === null || order.magicNumber === undefined
          ? null
          : botByMagic.get(order.magicNumber) ?? null,
        ticket: order.ticket,
        symbol: order.symbol,
        orderType: order.orderType,
        volume: order.volume,
        price: order.price,
        stopLoss: order.stopLoss ?? null,
        takeProfit: order.takeProfit ?? null,
        magicNumber: order.magicNumber ?? null,
        placedAt: asDate(order.placedAt),
        snapshotAt: now,
      })),
      skipDuplicates: true,
    });
  }

  return {
    ack: { ok: true },
    notifications: [
      {
        target: {
          teamId: identity.teamId,
          vpsId: identity.vpsId,
          accountId: account.id,
        },
        eventType: "ACCOUNT_UPDATE",
        payload: {
          accountId: account.id,
          login: snapshot.login,
          server: snapshot.server,
          vpsId: identity.vpsId,
          terminalId: terminal.id,
          balance: snapshot.balance,
          equity: snapshot.equity,
          floatingPl: snapshot.floatingPl,
          openPositions: payload.positions.length,
          pendingOrders: payload.pendingOrders.length,
          updatedAt: now.toISOString(),
        },
      },
    ],
  };
}

async function handleBotRegister(
  tx: Tx,
  identity: AgentIdentity,
  event: AgentEventOf<"BOT_REGISTER">,
  now: Date,
): Promise<HandlerOutcome> {
  const payload = event.payload;
  const registration = payload.bot;

  const bot = await tx.bot.findUnique({
    where: { botKey: registration.botKey },
    include: {
      account: { select: { id: true, login: true, server: true } },
      terminal: { select: { id: true, terminalKey: true, vpsId: true } },
    },
  });
  if (!bot || bot.teamId !== identity.teamId || bot.deletedAt) {
    return { ack: { ok: false, error: "UNKNOWN_BOT" }, notifications: [] };
  }
  if (bot.terminal.vpsId !== identity.vpsId) {
    return { ack: { ok: false, error: "WRONG_VPS" }, notifications: [] };
  }
  if (bot.terminal.terminalKey !== registration.terminalKey) {
    return { ack: { ok: false, error: "TERMINAL_MISMATCH" }, notifications: [] };
  }
  if (bot.account.login !== registration.accountLogin || bot.account.server !== registration.accountServer) {
    return { ack: { ok: false, error: "ACCOUNT_MISMATCH" }, notifications: [] };
  }
  if (bot.magicNumber !== registration.magicNumber || bot.symbol !== registration.symbol) {
    return { ack: { ok: false, error: "IDENTITY_MISMATCH" }, notifications: [] };
  }

  const existingInstance = await tx.botInstance.findUnique({
    where: { eaInstanceId: registration.eaInstanceId },
    select: { botId: true },
  });
  if (existingInstance && existingInstance.botId !== bot.id) {
    return { ack: { ok: false, error: "EA_INSTANCE_CONFLICT" }, notifications: [] };
  }

  const instanceState = bot.actualState === "OFFLINE" ? "STOPPED" : bot.actualState;
  const instance = await tx.botInstance.upsert({
    where: { eaInstanceId: registration.eaInstanceId },
    create: {
      botId: bot.id,
      accountId: bot.accountId,
      terminalId: bot.terminalId,
      eaInstanceId: registration.eaInstanceId,
      status: instanceState,
      version: registration.eaVersion ?? null,
      symbol: registration.symbol,
      magicNumber: registration.magicNumber,
      runtimeConfigVersion: bot.runtimeConfigVersion,
      lastHeartbeatAt: now,
      connectedAt: now,
      disconnectedAt: null,
    },
    update: {
      botId: bot.id,
      accountId: bot.accountId,
      terminalId: bot.terminalId,
      status: instanceState,
      version: registration.eaVersion ?? null,
      symbol: registration.symbol,
      magicNumber: registration.magicNumber,
      lastHeartbeatAt: now,
      connectedAt: now,
      disconnectedAt: null,
      lastError: null,
    },
  });

  await tx.bot.update({
    where: { id: bot.id },
    data: { actualState: instanceState },
  });

  await tx.tradingAccount.update({
    where: { id: bot.accountId },
    data: {
      broker: payload.account.broker,
      currency: payload.account.currency,
      leverage: payload.account.leverage ?? null,
      balance: payload.account.balance,
      equity: payload.account.equity,
      margin: payload.account.margin,
      freeMargin: payload.account.freeMargin,
      floatingPl: payload.account.floatingPl,
      status: "ONLINE",
      lastUpdateAt: asDate(payload.account.updatedAt) ?? now,
    },
  });

  await attachTerminalToAccount(tx, identity.teamId, bot.terminalId, bot.accountId, now);

  const runtimeConfig = await publishedRuntimeConfig(tx, bot.id, bot.runtimeConfigVersion);

  return {
    ack: {
      ok: true,
      serverTime: now.toISOString(),
      desiredState: bot.desiredState,
      configVersion: bot.runtimeConfigVersion,
      runtimeConfig,
      tradingMode: bot.tradingMode,
      botId: bot.id,
    },
    notifications: [
      {
        target: {
          teamId: identity.teamId,
          vpsId: identity.vpsId,
          accountId: bot.accountId,
        },
        eventType: "BOT_REGISTER",
        payload: {
          botId: bot.id,
          botName: bot.name,
          accountId: bot.accountId,
          terminalId: bot.terminalId,
          vpsId: identity.vpsId,
          eaInstanceId: instance.eaInstanceId,
          state: instance.status,
          registeredAt: now.toISOString(),
        },
      },
    ],
  };
}

async function handleBotStatus(
  tx: Tx,
  identity: AgentIdentity,
  event: AgentEventOf<"BOT_STATUS"> | AgentEventOf<"BOT_HEARTBEAT">,
  now: Date,
): Promise<HandlerOutcome> {
  const payload = event.payload;
  const instance = await tx.botInstance.findUnique({
    where: { eaInstanceId: payload.eaInstanceId },
    include: {
      bot: {
        select: {
          id: true,
          teamId: true,
          botKey: true,
          accountId: true,
          runtimeConfigVersion: true,
          desiredState: true,
          tradingMode: true,
        },
      },
    },
  });
  if (!instance || instance.bot.teamId !== identity.teamId) {
    return { ack: { ok: false, error: "UNKNOWN_INSTANCE" }, notifications: [] };
  }
  if (instance.bot.botKey !== payload.botKey) {
    return { ack: { ok: false, error: "IDENTITY_MISMATCH" }, notifications: [] };
  }

  await tx.botInstance.update({
    where: { id: instance.id },
    data: {
      status: payload.state,
      lastHeartbeatAt: now,
      version: payload.eaVersion ?? instance.version,
      symbol: payload.symbol,
      magicNumber: payload.magicNumber,
      runtimeConfigVersion: payload.runtimeConfigVersion,
      lastError: payload.lastError ?? null,
      disconnectedAt: null,
    },
  });

  await tx.bot.update({
    where: { id: instance.bot.id },
    data: { actualState: payload.state },
  });

  if (payload.floatingPl !== undefined) {
    await tx.tradingAccount.update({
      where: { id: instance.bot.accountId },
      data: { floatingPl: payload.floatingPl, status: "ONLINE", lastUpdateAt: now },
    });
  }

  const runtimeConfig = await publishedRuntimeConfig(
    tx,
    instance.bot.id,
    instance.bot.runtimeConfigVersion,
  );

  return {
    ack: {
      ok: true,
      serverTime: now.toISOString(),
      desiredState: instance.bot.desiredState,
      configVersion: instance.bot.runtimeConfigVersion,
      runtimeConfig,
      tradingMode: instance.bot.tradingMode,
    },
    notifications: [
      {
        target: {
          teamId: identity.teamId,
          vpsId: identity.vpsId,
          accountId: instance.bot.accountId,
        },
        eventType: event.eventType,
        payload: {
          botId: instance.bot.id,
          accountId: instance.bot.accountId,
          eaInstanceId: payload.eaInstanceId,
          state: payload.state,
          runtimeConfigVersion: payload.runtimeConfigVersion,
          lastError: payload.lastError ?? null,
          dailyPl: payload.dailyPl ?? null,
          floatingPl: payload.floatingPl ?? null,
          openPositions: payload.openPositions ?? null,
          lastHeartbeatAt: now.toISOString(),
        },
      },
    ],
  };
}

async function handleTradeUpdate(
  tx: Tx,
  identity: AgentIdentity,
  event: AgentEventOf<"TRADE_UPDATE">,
  now: Date,
): Promise<HandlerOutcome> {
  const payload = event.payload;
  const account = await tx.tradingAccount.findUnique({
    where: {
      teamId_login_server: {
        teamId: identity.teamId,
        login: payload.accountLogin,
        server: payload.accountServer,
      },
    },
    select: { id: true, deletedAt: true },
  });
  if (!account || account.deletedAt) {
    return { ack: { ok: true, skipped: true }, notifications: [] };
  }

  const bots = await tx.bot.findMany({
    where: { accountId: account.id, teamId: identity.teamId, deletedAt: null },
    select: { id: true, magicNumber: true },
  });
  const botByMagic = new Map(bots.map((bot) => [bot.magicNumber, bot.id]));

  let imported = 0;
  for (const trade of payload.trades) {
    const botId =
      trade.magicNumber === null || trade.magicNumber === undefined
        ? null
        : botByMagic.get(trade.magicNumber) ?? null;
    const closedAt = asDate(trade.closedAt);
    if (!closedAt) continue;

    await tx.trade.upsert({
      where: { accountId_ticket: { accountId: account.id, ticket: trade.ticket } },
      create: {
        teamId: identity.teamId,
        accountId: account.id,
        botId,
        ticket: trade.ticket,
        orderTicket: trade.orderTicket ?? null,
        symbol: trade.symbol,
        side: trade.side,
        volume: trade.volume,
        entryPrice: trade.entryPrice ?? null,
        exitPrice: trade.exitPrice ?? null,
        stopLoss: trade.stopLoss ?? null,
        takeProfit: trade.takeProfit ?? null,
        profit: trade.profit,
        commission: trade.commission,
        swap: trade.swap,
        magicNumber: trade.magicNumber ?? null,
        openedAt: asDate(trade.openedAt),
        closedAt,
        attributionSource: botId ? "MAGIC_MATCH" : "UNATTRIBUTED",
      },
      update: {
        botId,
        exitPrice: trade.exitPrice ?? null,
        profit: trade.profit,
        commission: trade.commission,
        swap: trade.swap,
        closedAt,
        attributionSource: botId ? "MAGIC_MATCH" : "UNATTRIBUTED",
      },
    });
    imported += 1;
  }

  return {
    ack: { ok: true },
    notifications: [
      {
        target: {
          teamId: identity.teamId,
          vpsId: identity.vpsId,
          accountId: account.id,
        },
        eventType: "TRADE_UPDATE",
        payload: {
          accountId: account.id,
          login: payload.accountLogin,
          imported,
          tickets: payload.trades.slice(0, 100).map((trade) => trade.ticket),
          updatedAt: now.toISOString(),
        },
      },
    ],
  };
}

async function handleCommandAck(
  tx: Tx,
  identity: AgentIdentity,
  event: AgentEventOf<"COMMAND_ACK">,
  now: Date,
): Promise<HandlerOutcome> {
  const payload = event.payload;
  const command = await tx.command.findUnique({
    where: { id: payload.commandId },
    select: { id: true, teamId: true, vpsId: true, botId: true, accountId: true, state: true, type: true },
  });
  if (!command || command.teamId !== identity.teamId || command.vpsId !== identity.vpsId) {
    return { ack: { ok: false, error: "UNKNOWN_COMMAND" }, notifications: [] };
  }
  if (TERMINAL_STATES.has(command.state)) {
    return { ack: { ok: true }, notifications: [] };
  }

  let nextState = command.state;
  if (payload.phase === "AGENT") {
    if (command.state === "PENDING" || command.state === "DISPATCHED") nextState = "ACKNOWLEDGED";
  } else if (command.state === "ACKNOWLEDGED" || command.state === "DISPATCHED") {
    nextState = "EXECUTING";
  }

  await tx.command.update({
    where: { id: command.id },
    data: {
      state: nextState,
      acknowledgedAt: command.state === "PENDING" || command.state === "DISPATCHED"
        ? now
        : undefined,
    },
  });

  await tx.commandExecution.create({
    data: {
      commandId: command.id,
      agentId: identity.agentId,
      status: `ACK_${payload.phase}`,
      startedAt: now,
      detail: { phase: payload.phase, receivedAt: payload.receivedAt },
    },
  });

  return {
    ack: { ok: true },
    notifications: [
      {
        target: {
          teamId: identity.teamId,
          vpsId: identity.vpsId,
          accountId: command.accountId,
        },
        eventType: "COMMAND_STATE",
        payload: {
          commandId: command.id,
          botId: command.botId,
          accountId: command.accountId,
          type: command.type,
          state: nextState,
          phase: payload.phase,
          at: now.toISOString(),
        },
      },
    ],
  };
}

async function handleCommandResult(
  tx: Tx,
  identity: AgentIdentity,
  event: AgentEventOf<"COMMAND_RESULT">,
  now: Date,
): Promise<HandlerOutcome> {
  const payload = event.payload;
  const command = await tx.command.findUnique({
    where: { id: payload.commandId },
    select: {
      id: true,
      teamId: true,
      vpsId: true,
      botId: true,
      accountId: true,
      state: true,
      type: true,
      payload: true,
      botInstanceId: true,
    },
  });
  if (!command || command.teamId !== identity.teamId || command.vpsId !== identity.vpsId) {
    return { ack: { ok: false, error: "UNKNOWN_COMMAND" }, notifications: [] };
  }
  if (TERMINAL_STATES.has(command.state)) {
    return { ack: { ok: true, duplicate: true }, notifications: [] };
  }

  let state = payload.status;
  let errorCode = payload.errorCode ?? null;
  let errorMessage = payload.errorMessage ?? null;

  if (state === "COMPLETED" && command.type.startsWith("CLOSE")) {
    const commandPayload = isRecord(command.payload) ? command.payload : {};
    const scope = typeof commandPayload.scope === "string" ? commandPayload.scope : "BOTH";
    const needsPositions = scope === "POSITIONS" || scope === "BOTH";
    const needsPending = scope === "PENDING" || scope === "BOTH";

    if (needsPositions && payload.remainingPositions === undefined) {
      state = "FAILED";
      errorCode = "VERIFICATION_MISSING";
      errorMessage = "EA did not report the remaining position count after closing.";
    } else if (needsPending && payload.remainingPendingOrders === undefined) {
      state = "FAILED";
      errorCode = "VERIFICATION_MISSING";
      errorMessage = "EA did not report the remaining pending order count after closing.";
    } else if (needsPositions && (payload.remainingPositions ?? 0) > 0) {
      state = "FAILED";
      errorCode = "POSITIONS_REMAIN";
      errorMessage = `${payload.remainingPositions} position(s) with the bot magic number still open.`;
    } else if (needsPending && (payload.remainingPendingOrders ?? 0) > 0) {
      state = "FAILED";
      errorCode = "PENDING_ORDERS_REMAIN";
      errorMessage = `${payload.remainingPendingOrders} pending order(s) with the bot magic number still open.`;
    }
  }

  await tx.command.update({
    where: { id: command.id },
    data: {
      state,
      completedAt: now,
      acknowledgedAt:
        command.state === "PENDING" || command.state === "DISPATCHED" ? now : undefined,
      lastErrorCode: errorCode,
      lastErrorMessage: errorMessage,
    },
  });

  await tx.commandExecution.create({
    data: {
      commandId: command.id,
      agentId: identity.agentId,
      status: state,
      detail: jsonContext(payload.detail),
      errorCode,
      errorMessage,
      finishedAt: now,
    },
  });

  if (state === "COMPLETED" && command.botId) {
    const desired =
      command.type === "START" || command.type === "RESUME"
        ? "RUNNING"
        : command.type === "PAUSE"
          ? "PAUSED"
          : command.type === "STOP" || command.type === "FORCE_STOP"
            ? "STOPPED"
            : null;
    if (desired) {
      await tx.bot.update({
        where: { id: command.botId },
        data: { desiredState: desired },
      });
    }
    if (command.type === "SET_MODE") {
      const commandPayload = isRecord(command.payload) ? command.payload : {};
      const mode = commandPayload.mode;
      if (mode === "AUTO" || mode === "HALF_MANUAL") {
        await tx.bot.update({
          where: { id: command.botId },
          data: { tradingMode: mode },
        });
      }
    }
    if (command.type === "UPDATE_CONFIG" && command.botInstanceId) {
      const commandPayload = isRecord(command.payload) ? command.payload : {};
      const version = commandPayload.configVersion;
      if (typeof version === "number" && Number.isInteger(version) && version > 0) {
        await tx.botInstance.update({
          where: { id: command.botInstanceId },
          data: { runtimeConfigVersion: version },
        });
      }
    }
  }

  return {
    ack: { ok: true },
    notifications: [
      {
        target: {
          teamId: identity.teamId,
          vpsId: identity.vpsId,
          accountId: command.accountId,
        },
        eventType: "COMMAND_RESULT",
        payload: {
          commandId: command.id,
          botId: command.botId,
          accountId: command.accountId,
          type: command.type,
          state,
          errorCode,
          errorMessage,
          remainingPositions: payload.remainingPositions ?? null,
          remainingPendingOrders: payload.remainingPendingOrders ?? null,
          completedAt: now.toISOString(),
        },
      },
    ],
  };
}

async function handleDiagnosticEvent(
  tx: Tx,
  identity: AgentIdentity,
  event: AgentEventOf<"ERROR_EVENT"> | AgentEventOf<"AGENT_LOG">,
  now: Date,
): Promise<HandlerOutcome> {
  const isError = event.eventType === "ERROR_EVENT";
  const level = isError ? "ERROR" : event.payload.level;
  const message = isError
    ? `[${event.payload.code}] ${event.payload.message}`
    : event.payload.message;
  const context = isError ? event.payload.context : event.payload.context;

  await tx.agentLog.create({
    data: {
      teamId: identity.teamId,
      vpsId: identity.vpsId,
      agentId: identity.agentId,
      level,
      message: message.slice(0, 2000),
      context: jsonContext(context),
    },
  });

  return {
    ack: { ok: true },
    notifications: [
      {
        target: { teamId: identity.teamId, vpsId: identity.vpsId },
        eventType: isError ? "ERROR_EVENT" : "AGENT_LOG",
        payload: {
          vpsId: identity.vpsId,
          level,
          message: message.slice(0, 2000),
          at: now.toISOString(),
        },
      },
    ],
  };
}

async function dispatchHandler(
  tx: Tx,
  identity: AgentIdentity,
  event: AgentEvent,
  now: Date,
  ip: string | null,
): Promise<HandlerOutcome> {
  switch (event.eventType) {
    case "AGENT_HEARTBEAT":
      return handleAgentHeartbeat(tx, identity, event, now, ip);
    case "TERMINAL_DISCOVERED":
      return handleTerminalDiscovered(tx, identity, event, now);
    case "TERMINAL_STATUS":
      return handleTerminalStatus(tx, identity, event, now);
    case "ACCOUNT_UPDATE":
      return handleAccountUpdate(tx, identity, event, now);
    case "BOT_REGISTER":
      return handleBotRegister(tx, identity, event, now);
    case "BOT_STATUS":
    case "BOT_HEARTBEAT":
      return handleBotStatus(tx, identity, event, now);
    case "TRADE_UPDATE":
      return handleTradeUpdate(tx, identity, event, now);
    case "COMMAND_ACK":
      return handleCommandAck(tx, identity, event, now);
    case "COMMAND_RESULT":
      return handleCommandResult(tx, identity, event, now);
    case "ERROR_EVENT":
    case "AGENT_LOG":
      return handleDiagnosticEvent(tx, identity, event, now);
    default: {
      const exhaustive: never = event;
      return { ack: { ok: false, error: `UNSUPPORTED_EVENT_${String(exhaustive)}` }, notifications: [] };
    }
  }
}

/**
 * Validates, deduplicates and persists one agent event. Deduplication and
 * persistence share a transaction, so a crash rolls both back and an agent
 * retry is processed exactly once.
 */
export async function processAgentEvent(
  identity: AgentIdentity,
  rawEvent: unknown,
  ip: string | null,
): Promise<AgentAck> {
  const parsed = agentEventSchema.safeParse(rawEvent);
  if (!parsed.success) {
    logger.warn("agent_event_invalid", {
      agentId: identity.agentId,
      issues: parsed.error.issues.slice(0, 5).map((issue) => issue.path.join(".")),
    });
    return { ok: false, error: "INVALID_EVENT" };
  }
  const event = parsed.data;
  if (event.sourceId !== identity.agentId) {
    return { ok: false, error: "SOURCE_MISMATCH" };
  }

  const now = new Date();
  let outcome: HandlerOutcome;
  try {
    outcome = await prisma.$transaction(async (tx) => {
      await tx.processedEvent.create({
        data: { eventId: event.eventId, source: identity.agentId },
      });
      return dispatchHandler(tx, identity, event, now, ip);
    });
  } catch (error) {
    if (isDuplicateEventError(error)) {
      return { ok: true, duplicate: true };
    }
    logger.error("agent_event_failed", {
      agentId: identity.agentId,
      eventType: event.eventType,
      error: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, error: "PROCESSING_FAILED" };
  }

  for (const notification of outcome.notifications) {
    emitBrowserEvent(notification.target, notification.eventType, notification.payload);
  }
  return outcome.ack;
}
