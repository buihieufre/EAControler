import { commandMessageSchema, type CommandMessage } from "@mt5/protocol";
import type { Command } from "@prisma/client";
import { prisma } from "./config.js";
import { logger } from "./logger.js";
import { emitBrowserEvent } from "./notifications.js";
import { getAgentSocket, type AgentSocket } from "./state.js";

const TOPIC = "COMMAND_DISPATCH";
const ACK_TIMEOUT_MS = 5_000;
const RETRY_DELAY_MS = 2_000;
const MAX_OUTBOX_ATTEMPTS = 500;
const BATCH_LIMIT = 50;

const OPEN_STATES = ["PENDING", "DISPATCHED", "ACKNOWLEDGED", "EXECUTING"] as const;

let pumping = false;
let rerunRequested = false;

function toCommandMessage(command: Command): CommandMessage {
  return commandMessageSchema.parse({
    commandId: command.id,
    teamId: command.teamId,
    accountId: command.accountId,
    vpsId: command.vpsId,
    terminalId: command.terminalId,
    botId: command.botId,
    botInstanceId: command.botInstanceId,
    commandType: command.type,
    payload: command.payload,
    createdAt: command.createdAt.toISOString(),
    expiresAt: command.expiresAt.toISOString(),
    requestedBy: command.requestedById,
    idempotencyKey: command.idempotencyKey,
    schemaVersion: command.schemaVersion,
  });
}

export function notifyCommandState(
  command: Pick<Command, "id" | "teamId" | "vpsId" | "accountId" | "botId" | "type">,
  state: string,
  extra: Record<string, unknown> = {},
): void {
  emitBrowserEvent(
    { teamId: command.teamId, vpsId: command.vpsId, accountId: command.accountId },
    "COMMAND_STATE",
    {
      commandId: command.id,
      botId: command.botId,
      accountId: command.accountId,
      type: command.type,
      state,
      at: new Date().toISOString(),
      ...extra,
    },
  );
}

export async function expireCommandById(commandId: string): Promise<boolean> {
  const command = await prisma.command.findUnique({ where: { id: commandId } });
  if (!command) return false;
  if (!OPEN_STATES.includes(command.state as (typeof OPEN_STATES)[number])) return false;

  const updated = await prisma.command.updateMany({
    where: { id: command.id, state: { in: [...OPEN_STATES] } },
    data: {
      state: "EXPIRED",
      completedAt: new Date(),
      lastErrorCode: "EXPIRED",
      lastErrorMessage: "Command expired before the agent completed it.",
    },
  });
  if (updated.count === 1) {
    notifyCommandState(command, "EXPIRED");
    logger.warn("command_expired", { commandId: command.id, type: command.type });
    return true;
  }
  return false;
}

/** Marks every overdue command as EXPIRED. Called by the sweeper. */
export async function expireOverdueCommands(): Promise<number> {
  const due = await prisma.command.findMany({
    where: { state: { in: [...OPEN_STATES] }, expiresAt: { lte: new Date() } },
    take: 200,
    orderBy: { expiresAt: "asc" },
  });
  let expired = 0;
  for (const command of due) {
    const updated = await prisma.command.updateMany({
      where: { id: command.id, state: { in: [...OPEN_STATES] } },
      data: {
        state: "EXPIRED",
        completedAt: new Date(),
        lastErrorCode: "EXPIRED",
        lastErrorMessage: "Command expired before the agent completed it.",
      },
    });
    if (updated.count === 1) {
      expired += 1;
      notifyCommandState(command, "EXPIRED");
    }
  }
  return expired;
}

function dispatchToAgent(
  socket: AgentSocket,
  message: CommandMessage,
): Promise<{ received: boolean; error?: string } | null> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(null);
    }, ACK_TIMEOUT_MS);

    try {
      socket.emit("server:command.dispatch", message, (response) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(response ?? { received: false, error: "EMPTY_ACK" });
      });
    } catch (error) {
      clearTimeout(timer);
      settled = true;
      logger.warn("command_dispatch_emit_failed", {
        commandId: message.commandId,
        error: error instanceof Error ? error.message : String(error),
      });
      resolve(null);
    }
  });
}

async function reschedule(eventId: string, reason: string): Promise<void> {
  const event = await prisma.outboxEvent.findUnique({
    where: { id: eventId },
    select: { attempts: true },
  });
  const attempts = event?.attempts ?? 0;
  if (attempts >= MAX_OUTBOX_ATTEMPTS) {
    await prisma.outboxEvent.update({
      where: { id: eventId },
      data: { status: "FAILED", lastError: reason, processedAt: new Date() },
    });
    return;
  }
  await prisma.outboxEvent.update({
    where: { id: eventId },
    data: {
      status: "PENDING",
      availableAt: new Date(Date.now() + RETRY_DELAY_MS),
      lastError: reason,
    },
  });
}

async function markProcessed(eventId: string): Promise<void> {
  await prisma.outboxEvent.update({
    where: { id: eventId },
    data: { status: "PROCESSED", processedAt: new Date(), lastError: null },
  });
}

async function handleOutboxRow(eventId: string): Promise<void> {
  const outbox = await prisma.outboxEvent.findUnique({ where: { id: eventId } });
  if (!outbox || outbox.status !== "PROCESSING") return;

  const payload =
    typeof outbox.payload === "object" && outbox.payload !== null
      ? (outbox.payload as Record<string, unknown>)
      : {};
  const commandId = typeof payload.commandId === "string" ? payload.commandId : null;
  if (!commandId) {
    await markProcessed(outbox.id);
    return;
  }

  const command = await prisma.command.findUnique({ where: { id: commandId } });
  if (!command) {
    await markProcessed(outbox.id);
    return;
  }
  if (!OPEN_STATES.includes(command.state as (typeof OPEN_STATES)[number])) {
    await markProcessed(outbox.id);
    return;
  }
  if (command.expiresAt.getTime() <= Date.now()) {
    await expireCommandById(command.id);
    await markProcessed(outbox.id);
    return;
  }

  const socket = getAgentSocket(command.vpsId);
  if (!socket || !socket.connected) {
    await reschedule(outbox.id, "AGENT_NOT_CONNECTED");
    return;
  }

  let message: CommandMessage;
  try {
    message = toCommandMessage(command);
  } catch (error) {
    logger.error("command_message_invalid", {
      commandId: command.id,
      error: error instanceof Error ? error.message : String(error),
    });
    await prisma.command.update({
      where: { id: command.id },
      data: {
        state: "FAILED",
        completedAt: new Date(),
        lastErrorCode: "INVALID_PAYLOAD",
        lastErrorMessage: "Stored command payload failed protocol validation.",
      },
    });
    notifyCommandState(command, "FAILED", { errorCode: "INVALID_PAYLOAD" });
    await markProcessed(outbox.id);
    return;
  }

  const ack = await dispatchToAgent(socket, message);
  if (ack?.received) {
    const updated = await prisma.command.updateMany({
      where: { id: command.id, state: "PENDING" },
      data: {
        state: "DISPATCHED",
        dispatchedAt: new Date(),
        attemptCount: { increment: 1 },
        lastErrorCode: null,
        lastErrorMessage: null,
      },
    });
    await markProcessed(outbox.id);
    if (updated.count === 1) {
      notifyCommandState(command, "DISPATCHED", { dispatchedAt: new Date().toISOString() });
    }
    return;
  }

  await prisma.command.update({
    where: { id: command.id },
    data: {
      attemptCount: { increment: 1 },
      ...(ack?.error
        ? { lastErrorCode: "DISPATCH_REJECTED", lastErrorMessage: ack.error }
        : {}),
    },
  });
  await reschedule(outbox.id, ack?.error ?? "DISPATCH_ACK_TIMEOUT");
}

async function claimAndHandle(): Promise<boolean> {
  const candidates = await prisma.outboxEvent.findMany({
    where: {
      topic: TOPIC,
      status: "PENDING",
      availableAt: { lte: new Date() },
    },
    orderBy: { createdAt: "asc" },
    take: 10,
    select: { id: true },
  });

  for (const candidate of candidates) {
    const claimed = await prisma.outboxEvent.updateMany({
      where: { id: candidate.id, status: "PENDING" },
      data: { status: "PROCESSING", attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) continue;
    try {
      await handleOutboxRow(candidate.id);
    } catch (error) {
      logger.error("outbox_processing_failed", {
        outboxId: candidate.id,
        error: error instanceof Error ? error.message : String(error),
      });
      await reschedule(candidate.id, "PROCESSING_ERROR").catch(() => undefined);
    }
    return true;
  }
  return false;
}

/**
 * Drains the transactional outbox. Safe to call concurrently: a second caller
 * requests one more pass instead of starting a parallel drain.
 */
export async function pumpOutbox(): Promise<void> {
  if (pumping) {
    rerunRequested = true;
    return;
  }
  pumping = true;
  try {
    do {
      rerunRequested = false;
      for (let index = 0; index < BATCH_LIMIT; index += 1) {
        const handled = await claimAndHandle();
        if (!handled) break;
      }
    } while (rerunRequested);
  } finally {
    pumping = false;
  }
}

/**
 * On agent reconnect, replay commands that were already dispatched but not
 * finished. PENDING commands stay on the outbox path to avoid sending twice.
 */
export async function syncInFlightCommands(vpsId: string, socket: AgentSocket): Promise<void> {
  const commands = await prisma.command.findMany({
    where: {
      vpsId,
      state: { in: ["DISPATCHED", "ACKNOWLEDGED", "EXECUTING"] },
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "asc" },
    take: 25,
  });
  if (commands.length === 0) return;

  const messages: CommandMessage[] = [];
  for (const command of commands) {
    try {
      messages.push(toCommandMessage(command));
    } catch {
      logger.warn("command_sync_invalid_payload", { commandId: command.id });
    }
  }
  if (messages.length === 0) return;

  try {
    socket.emit("server:command.sync", { commands: messages }, () => undefined);
    await prisma.command.updateMany({
      where: { id: { in: commands.map((command) => command.id) } },
      data: { attemptCount: { increment: 1 } },
    });
    logger.info("commands_synced", { vpsId, count: messages.length });
  } catch (error) {
    logger.warn("command_sync_failed", {
      vpsId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
