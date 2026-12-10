import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { auditFromContext } from "@/lib/audit";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { requireBotAccess } from "@/lib/scope";
import { getAccessScope } from "@/lib/scope";
import { checkRateLimit } from "@/lib/rate-limit";
import { iso } from "@/lib/serialize";
import { randomUUID } from "node:crypto";
import type { CreateCommandInput } from "@mt5/validation";
import { isBotHeartbeatStale } from "@mt5/shared-types";
import {
  capabilityForCommand,
  commandMessageSchema,
  validateCommandPayload,
  type CommandState,
  type RuntimeConfig,
} from "@mt5/protocol";
import type { Command, Prisma } from "@prisma/client";
import { ApiError } from "@/lib/errors";

const COMMAND_TTL_MS = 2 * 60 * 1000;

const commandInclude = {
  bot: { select: { name: true } },
  account: { select: { login: true } },
  requestedBy: { select: { id: true, name: true } },
  executions: { orderBy: { createdAt: "asc" as const } },
} satisfies Prisma.CommandInclude;

export type CommandWithRelations = Prisma.CommandGetPayload<{ include: typeof commandInclude }>;

export { commandInclude };

export function toCommandDto(command: CommandWithRelations) {
  return {
    id: command.id,
    type: command.type,
    state: command.state,
    payload: command.payload,
    schemaVersion: command.schemaVersion,
    idempotencyKey: command.idempotencyKey,
    createdAt: iso(command.createdAt),
    updatedAt: iso(command.updatedAt),
    expiresAt: iso(command.expiresAt),
    dispatchedAt: iso(command.dispatchedAt),
    acknowledgedAt: iso(command.acknowledgedAt),
    completedAt: iso(command.completedAt),
    errorCode: command.lastErrorCode,
    errorMessage: command.lastErrorMessage,
    attemptCount: command.attemptCount,
    botId: command.botId,
    botName: command.bot?.name ?? null,
    accountId: command.accountId,
    accountLogin: command.account?.login ?? null,
    requestedBy: command.requestedBy
      ? { id: command.requestedBy.id, name: command.requestedBy.name }
      : null,
    executions:
      command.executions?.map((execution) => ({
        id: execution.id,
        status: execution.status,
        detail: execution.detail,
        errorCode: execution.errorCode,
        errorMessage: execution.errorMessage,
        startedAt: iso(execution.startedAt),
        finishedAt: iso(execution.finishedAt),
        createdAt: iso(execution.createdAt),
      })) ?? [],
  };
}

interface InsertCommandArgs {
  teamId: string;
  accountId: string;
  vpsId: string;
  terminalId: string;
  botId: string;
  botInstanceId: string | null;
  type: Command["type"];
  payload: Record<string, unknown>;
  requestedById: string | null;
  expiresAt: Date;
  idempotencyKey?: string;
}

/** Creates the command + outbox row atomically. Used by config publishing too. */
export async function insertCommandTx(
  tx: Prisma.TransactionClient,
  args: InsertCommandArgs,
): Promise<Command> {
  const command = await tx.command.create({
    data: {
      teamId: args.teamId,
      accountId: args.accountId,
      vpsId: args.vpsId,
      terminalId: args.terminalId,
      botId: args.botId,
      botInstanceId: args.botInstanceId,
      type: args.type,
      payload: args.payload as Prisma.InputJsonValue,
      state: "PENDING",
      schemaVersion: 1,
      idempotencyKey: args.idempotencyKey ?? randomUUID(),
      requestedById: args.requestedById,
      expiresAt: args.expiresAt,
    },
  });
  await tx.outboxEvent.create({
    data: {
      topic: "COMMAND_DISPATCH",
      payload: { commandId: command.id },
    },
  });
  return command;
}

export async function createBotCommand(
  ctx: AuthContext,
  botId: string,
  input: CreateCommandInput,
) {
  const { bot } = await requireBotAccess(ctx, botId, capabilityForCommand(input.type));
  if (input.type === "UPDATE_CONFIG") {
    throw new ValidationError(
      "UPDATE_CONFIG must be issued by publishing a configuration version",
    );
  }

  const rate = checkRateLimit(`command:${ctx.user.id}`, 30, 60 * 1000);
  if (!rate.allowed) {
    throw new ApiError(429, "RATE_LIMITED", "Too many commands. Please slow down.", {
      retryAfterSeconds: rate.retryAfterSeconds,
    });
  }

  const terminal = await prisma.terminal.findFirst({
    where: { id: bot.terminalId, teamId: ctx.team.id },
    select: { id: true, vpsId: true },
  });
  if (!terminal) throw new NotFoundError("Bot terminal not found");

  const instance = await prisma.botInstance.findFirst({
    where: { botId, terminalId: bot.terminalId },
    orderBy: [{ lastHeartbeatAt: "desc" }, { connectedAt: "desc" }],
    select: { id: true, lastHeartbeatAt: true },
  });

  let scope: "POSITIONS" | "PENDING" | "BOTH" | null = null;
  if (input.type === "CLOSE_POSITIONS") scope = "POSITIONS";
  if (input.type === "CLOSE_PENDING_ORDERS") scope = "PENDING";
  if (input.type === "CLOSE_ALL") scope = input.closeScope ?? null;
  const closeFilter =
    input.type === "CLOSE_PROFITABLE" || input.type === "CLOSE_LOSING" ? "POSITIONS" : null;

  const payload = validateCommandPayload(
    input.type,
    input.type === "SET_MODE"
      ? { mode: input.mode }
      : scope || closeFilter
        ? { scope: scope ?? closeFilter, symbol: bot.symbol, magicNumber: bot.magicNumber }
        : {},
  );

  const expiresAt = new Date(Date.now() + COMMAND_TTL_MS);
  const idempotencyKey = input.idempotencyKey ?? randomUUID();

  const existing = await prisma.command.findUnique({
    where: { teamId_idempotencyKey: { teamId: ctx.team.id, idempotencyKey } },
    include: commandInclude,
  });
  if (existing) {
    if (existing.botId !== botId || existing.type !== input.type) {
      throw new ConflictError("Idempotency key already used for a different command");
    }
    return { command: toCommandDto(existing), duplicate: true };
  }

  // Truth gate: never queue a control command for an EA that is not reporting.
  // The UI disables its controls too, but the server is the authority — a stale
  // heartbeat (or no instance at all) must not create a command that could later
  // be executed against a terminal whose state has moved on.
  if (isBotHeartbeatStale(instance?.lastHeartbeatAt ?? null)) {
    throw new ConflictError(
      "Bot is offline. Wait for a fresh EA heartbeat before sending commands.",
    );
  }

  let command: Command;
  try {
    command = await prisma.$transaction(async (tx) => {
      const created = await insertCommandTx(tx, {
        teamId: ctx.team.id,
        accountId: bot.accountId,
        vpsId: terminal.vpsId,
        terminalId: bot.terminalId,
        botId: bot.id,
        botInstanceId: instance?.id ?? null,
        type: input.type,
        payload,
        requestedById: ctx.user.id,
        expiresAt,
        idempotencyKey,
      });

      // desiredState is only advanced after the EA reports a successful
      // command. An un-dispatched or expired command must not change intent.
      return created;
    });
  } catch (error) {
    // Unique constraint race: return the winner if it is the same command.
    const raced = await prisma.command.findUnique({
      where: { teamId_idempotencyKey: { teamId: ctx.team.id, idempotencyKey } },
      include: commandInclude,
    });
    if (raced && raced.botId === botId && raced.type === input.type) {
      return { command: toCommandDto(raced), duplicate: true };
    }
    throw error;
  }

  await auditFromContext(ctx, "command.create", "command", command.id, {
    botId: bot.id,
    type: input.type,
    payload,
  } as Prisma.InputJsonValue);

  const withRelations = await prisma.command.findUniqueOrThrow({
    where: { id: command.id },
    include: commandInclude,
  });
  return { command: toCommandDto(withRelations), duplicate: false };
}

/**
 * Called by the configuration service inside its publish transaction.
 * The caller is responsible for updating the bot's published config version.
 */
export async function insertUpdateConfigCommand(
  tx: Prisma.TransactionClient,
  input: {
    ctx: AuthContext;
    bot: { id: string; accountId: string; terminalId: string; symbol: string; magicNumber: number };
    terminalVpsId: string;
    botInstanceId: string | null;
    configVersion: number;
    config: RuntimeConfig;
  },
): Promise<Command> {
  return insertCommandTx(tx, {
    teamId: input.ctx.team.id,
    accountId: input.bot.accountId,
    vpsId: input.terminalVpsId,
    terminalId: input.bot.terminalId,
    botId: input.bot.id,
    botInstanceId: input.botInstanceId,
    type: "UPDATE_CONFIG",
    payload: { configVersion: input.configVersion, config: input.config },
    requestedById: input.ctx.user.id,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });
}

export async function listCommandsForBot(
  ctx: AuthContext,
  botId: string,
  page: number,
  pageSize: number,
) {
  await requireBotAccess(ctx, botId);
  const where = { botId, teamId: ctx.team.id };
  const [total, rows] = await Promise.all([
    prisma.command.count({ where }),
    prisma.command.findMany({
      where,
      include: commandInclude,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return { total, items: rows.map(toCommandDto) };
}

export async function listCommands(
  ctx: AuthContext,
  params: { page: number; pageSize: number; botId?: string; state?: CommandState },
) {
  const scope = await getAccessScope(ctx);
  const where = {
    teamId: ctx.team.id,
    ...(params.botId ? { botId: params.botId } : {}),
    ...(params.state ? { state: params.state } : {}),
    ...(scope.isAdmin ? {} : { accountId: { in: scope.accountIds } }),
  };
  const [total, rows] = await Promise.all([
    prisma.command.count({ where }),
    prisma.command.findMany({
      where,
      include: commandInclude,
      orderBy: { createdAt: "desc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
    }),
  ]);
  return { total, items: rows.map(toCommandDto) };
}

export async function getCommandDetail(ctx: AuthContext, commandId: string) {
  const command = await prisma.command.findFirst({
    where: { id: commandId, teamId: ctx.team.id },
    include: {
      ...commandInclude,
      bot: { select: { id: true, name: true } },
      account: { select: { id: true, login: true } },
      vps: { select: { id: true, name: true } },
      terminal: { select: { id: true, terminalKey: true } },
    },
  });
  if (!command) throw new NotFoundError("Command not found");

  if (ctx.role !== "ADMIN") {
    const scope = await getAccessScope(ctx);
    if (!command.accountId || !scope.accountIds.includes(command.accountId)) {
      throw new NotFoundError("Command not found");
    }
  }

  return {
    ...toCommandDto(command),
    vps: command.vps,
    terminal: command.terminal,
  };
}

/** Commands are only dispatched if they have not passed their expiry. */
export function commandMessageFromRow(command: Command) {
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
