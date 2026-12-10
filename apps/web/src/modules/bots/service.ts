import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { auditFromContext } from "@/lib/audit";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { getAccessScope, requireAdmin, requireBotAccess } from "@/lib/scope";
import { iso, num } from "@/lib/serialize";
import { randomToken } from "@/lib/crypto";
import {
  effectiveAccountCapabilities,
  isBotHeartbeatStale,
  type Capability,
} from "@mt5/shared-types";
import { DEFAULT_RUNTIME_CONFIG, runtimeConfigSchema, type BotState } from "@mt5/protocol";
import type { CreateBotInput, UpdateBotInput } from "@mt5/validation";
import { commandInclude, toCommandDto } from "@/modules/commands/service";
import { upsertBrokerServer } from "@/modules/bot-templates/service";
import type { PositionSide } from "@prisma/client";

export interface BotListParams {
  page: number;
  pageSize: number;
  accountId?: string;
  terminalId?: string;
  state?: string;
  search?: string;
}

function startOfUtcDay(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function displayState(actualState: string, lastHeartbeatAt: Date | null): BotState {
  if (isBotHeartbeatStale(lastHeartbeatAt)) return "OFFLINE";
  return actualState as BotState;
}

async function capabilitiesForAccounts(
  ctx: AuthContext,
  accountIds: string[],
): Promise<Map<string, Capability[]>> {
  if (ctx.role === "ADMIN") {
    return new Map(accountIds.map((id) => [id, effectiveAccountCapabilities("ADMIN", [])]));
  }
  const permissions = await prisma.accountPermission.findMany({
    where: { userId: ctx.user.id, teamId: ctx.team.id, accountId: { in: accountIds } },
    select: { accountId: true, capabilities: true },
  });
  const map = new Map<string, Capability[]>();
  for (const accountId of accountIds) {
    const permission = permissions.find((p) => p.accountId === accountId);
    map.set(
      accountId,
      effectiveAccountCapabilities(ctx.role, (permission?.capabilities ?? []) as Capability[]),
    );
  }
  return map;
}

export async function listBots(ctx: AuthContext, params: BotListParams) {
  const scope = await getAccessScope(ctx);
  const where = {
    teamId: ctx.team.id,
    deletedAt: null,
    isArchived: false,
    accountId: { in: scope.accountIds },
    ...(params.accountId ? { accountId: params.accountId } : {}),
    ...(params.terminalId ? { terminalId: params.terminalId } : {}),
    ...(params.state && params.state !== "ALL" ? { actualState: params.state as never } : {}),
    ...(params.search
      ? {
          OR: [
            { name: { contains: params.search, mode: "insensitive" as const } },
            { strategy: { contains: params.search, mode: "insensitive" as const } },
            { symbol: { contains: params.search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [total, bots, capabilities] = await Promise.all([
    prisma.bot.count({ where }),
    prisma.bot.findMany({
      where,
      include: {
        account: { select: { id: true, login: true, broker: true, currency: true } },
        terminal: {
          select: {
            id: true,
            terminalKey: true,
            vps: { select: { id: true, name: true } },
          },
        },
        template: { select: { id: true, name: true } },
        instances: {
          orderBy: [{ lastHeartbeatAt: "desc" }, { connectedAt: "desc" }],
          take: 1,
          select: {
            eaInstanceId: true,
            status: true,
            lastHeartbeatAt: true,
            lastError: true,
            version: true,
            runtimeConfigVersion: true,
          },
        },
      },
      orderBy: { name: "asc" },
      skip: (params.page - 1) * params.pageSize,
      take: params.pageSize,
    }),
    capabilitiesForAccounts(ctx, scope.accountIds),
  ]);

  const botIds = bots.map((bot) => bot.id);
  const [positionTotals, tradeTotals] = await Promise.all([
    prisma.positionSnapshot.groupBy({
      by: ["botId"],
      where: { botId: { in: botIds }, teamId: ctx.team.id },
      _sum: { profit: true },
    }),
    prisma.trade.groupBy({
      by: ["botId"],
      where: { botId: { in: botIds }, teamId: ctx.team.id, closedAt: { gte: startOfUtcDay() } },
      _sum: { profit: true, commission: true, swap: true },
    }),
  ]);

  const floatingMap = new Map(
    positionTotals.map((row) => [row.botId, row._sum.profit ? num(row._sum.profit) : 0]),
  );
  const dailyMap = new Map(
    tradeTotals.map((row) => [
      row.botId,
      num(row._sum.profit) + num(row._sum.commission) + num(row._sum.swap),
    ]),
  );

  const items = bots
    .map((bot) => {
      const instance = bot.instances[0] ?? null;
      const state = displayState(bot.actualState, instance?.lastHeartbeatAt ?? null);
      return {
        id: bot.id,
        name: bot.name,
        strategy: bot.strategy,
        symbol: bot.symbol,
        magicNumber: bot.magicNumber,
        botKey: bot.botKey,
        account: {
          id: bot.account.id,
          login: bot.account.login,
          broker: bot.account.broker,
          currency: bot.account.currency,
        },
        terminal: {
          id: bot.terminal.id,
          terminalKey: bot.terminal.terminalKey,
          vpsId: bot.terminal.vps.id,
          vpsName: bot.terminal.vps.name,
        },
        template: bot.template ? { id: bot.template.id, name: bot.template.name } : null,
        actualState: state,
        storedActualState: bot.actualState,
        desiredState: bot.desiredState,
        tradingMode: bot.tradingMode,
        runtimeConfigVersion: bot.runtimeConfigVersion,
        eaInstanceId: instance?.eaInstanceId ?? null,
        lastHeartbeatAt: iso(instance?.lastHeartbeatAt ?? null),
        lastError: instance?.lastError ?? null,
        floatingPl: floatingMap.get(bot.id) ?? 0,
        dailyPl: dailyMap.get(bot.id) ?? 0,
        capabilities: capabilities.get(bot.accountId) ?? [],
      };
    })
    .filter((bot): bot is NonNullable<typeof bot> => bot !== null);

  return { total, items };
}

export async function getBotDetail(ctx: AuthContext, botId: string) {
  const { bot, capabilities } = await requireBotAccess(ctx, botId);

  const full = await prisma.bot.findUniqueOrThrow({
    where: { id: bot.id },
    include: {
      account: true,
      terminal: { include: { vps: true } },
      template: { select: { id: true, name: true } },
      instances: { orderBy: [{ lastHeartbeatAt: "desc" }, { connectedAt: "desc" }] },
    },
  });

  const [positions, pendingOrders, trades, commands, logs, publishedConfig, aggregates] =
    await Promise.all([
      prisma.positionSnapshot.findMany({
        where: { botId: bot.id, teamId: ctx.team.id },
        orderBy: { openedAt: "desc" },
      }),
      prisma.pendingOrderSnapshot.findMany({
        where: { botId: bot.id, teamId: ctx.team.id },
        orderBy: { placedAt: "desc" },
      }),
      prisma.trade.findMany({
        where: { botId: bot.id, teamId: ctx.team.id },
        orderBy: { closedAt: "desc" },
        take: 50,
      }),
      prisma.command.findMany({
        where: { botId: bot.id, teamId: ctx.team.id },
        include: commandInclude,
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.agentLog.findMany({
        where: { vpsId: full.terminal.vps.id, teamId: ctx.team.id },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
      prisma.botConfigurationVersion.findFirst({
        where: {
          botId: bot.id,
          version: bot.runtimeConfigVersion,
        },
      }),
      prisma.trade.aggregate({
        where: { botId: bot.id, teamId: ctx.team.id },
        _sum: { profit: true, commission: true, swap: true },
        _count: true,
      }),
    ]);

  const instance = full.instances[0] ?? null;
  const state = displayState(full.actualState, instance?.lastHeartbeatAt ?? null);
  const closedProfit =
    num(aggregates._sum.profit) + num(aggregates._sum.commission) + num(aggregates._sum.swap);
  const runtimeConfig = publishedConfig
    ? runtimeConfigSchema.safeParse(publishedConfig.config)
    : null;

  return {
    id: full.id,
    name: full.name,
    strategy: full.strategy,
    symbol: full.symbol,
    magicNumber: full.magicNumber,
    botKey: full.botKey,
    desiredState: full.desiredState,
    tradingMode: full.tradingMode,
    template: full.template ? { id: full.template.id, name: full.template.name } : null,
    actualState: state,
    storedActualState: full.actualState,
    runtimeConfigVersion: full.runtimeConfigVersion,
    configInSync: instance
      ? instance.runtimeConfigVersion >= full.runtimeConfigVersion && instance.status !== "OFFLINE"
      : false,
    createdAt: iso(full.createdAt),
    account: {
      id: full.account.id,
      login: full.account.login,
      broker: full.account.broker,
      server: full.account.server,
      currency: full.account.currency,
      leverage: full.account.leverage,
      balance: num(full.account.balance),
      equity: num(full.account.equity),
      floatingPl: num(full.account.floatingPl),
    },
    terminal: {
      id: full.terminal.id,
      terminalKey: full.terminal.terminalKey,
      path: full.terminal.path,
      version: full.terminal.version,
      status: full.terminal.status,
      vpsId: full.terminal.vps.id,
      vpsName: full.terminal.vps.name,
    },
    instance: instance
      ? {
          id: instance.id,
          eaInstanceId: instance.eaInstanceId,
          status: instance.status,
          version: instance.version,
          symbol: instance.symbol,
          runtimeConfigVersion: instance.runtimeConfigVersion,
          lastHeartbeatAt: iso(instance.lastHeartbeatAt),
          lastError: instance.lastError,
          connectedAt: iso(instance.connectedAt),
        }
      : null,
    positions: positions.map((position) => ({
      id: position.id,
      ticket: position.ticket,
      symbol: position.symbol,
      side: position.side as PositionSide,
      volume: num(position.volume),
      openPrice: num(position.openPrice),
      currentPrice: num(position.currentPrice),
      stopLoss: position.stopLoss === null ? null : num(position.stopLoss),
      takeProfit: position.takeProfit === null ? null : num(position.takeProfit),
      profit: num(position.profit),
      swap: num(position.swap),
      commission: num(position.commission),
      magicNumber: position.magicNumber,
      openedAt: iso(position.openedAt),
    })),
    pendingOrders: pendingOrders.map((order) => ({
      id: order.id,
      ticket: order.ticket,
      symbol: order.symbol,
      orderType: order.orderType,
      volume: num(order.volume),
      price: num(order.price),
      stopLoss: order.stopLoss === null ? null : num(order.stopLoss),
      takeProfit: order.takeProfit === null ? null : num(order.takeProfit),
      magicNumber: order.magicNumber,
      placedAt: iso(order.placedAt),
    })),
    trades: trades.map((trade) => ({
      id: trade.id,
      ticket: trade.ticket,
      symbol: trade.symbol,
      side: trade.side,
      volume: num(trade.volume),
      entryPrice: trade.entryPrice === null ? null : num(trade.entryPrice),
      exitPrice: trade.exitPrice === null ? null : num(trade.exitPrice),
      profit: num(trade.profit),
      commission: num(trade.commission),
      swap: num(trade.swap),
      closedAt: iso(trade.closedAt),
    })),
    performance: {
      floatingPl: positions.reduce((sum, position) => sum + num(position.profit), 0),
      closedProfit,
      tradeCount: aggregates._count,
      winRate:
        trades.length > 0
          ? (trades.filter((trade) => num(trade.profit) > 0).length / trades.length) * 100
          : null,
    },
    runtimeConfig: runtimeConfig?.success ? runtimeConfig.data : DEFAULT_RUNTIME_CONFIG,
    commands: commands.map(toCommandDto),
    logs: logs.map((log) => ({
      id: log.id,
      level: log.level,
      message: log.message,
      context: log.context,
      createdAt: iso(log.createdAt),
    })),
    capabilities,
  };
}

export async function createBot(ctx: AuthContext, input: CreateBotInput) {
  requireAdmin(ctx);

  // Two assignment modes (enforced by createBotSchema): an existing
  // discovered terminal, or a manual VPS + terminalKey pair. In manual mode
  // the transaction below creates/finds an OFFLINE terminal placeholder so
  // the bot and its botKey can be prepared before the agent has discovered
  // the terminal on that VPS. When discovery later reports the same
  // vpsId + terminalKey, the gateway upserts onto this same row.
  let existingTerminal: { id: string } | null = null;
  if (input.terminalId) {
    existingTerminal = await prisma.terminal.findFirst({
      where: { id: input.terminalId, teamId: ctx.team.id, vps: { deletedAt: null } },
      select: { id: true },
    });
    if (!existingTerminal) throw new NotFoundError("Không tìm thấy terminal");
  } else {
    const vps = await prisma.vps.findFirst({
      where: { id: input.vpsId, teamId: ctx.team.id, deletedAt: null },
      select: { id: true },
    });
    if (!vps) throw new NotFoundError("Không tìm thấy VPS");
  }

  const existingBot = await prisma.bot.findFirst({
    where: {
      teamId: ctx.team.id,
      account: { login: input.accountLogin, server: input.accountServer },
      magicNumber: input.magicNumber,
    },
  });
  if (existingBot) throw new ConflictError("Magic Number này đã được bot khác dùng trên tài khoản");

  // Template defaults were already copied into the submitted fields by the
  // form (and remain editable there). The server only resolves the parts the
  // form cannot carry: trading mode fallback, the initial runtime config,
  // and the template link stored on the bot.
  const template = input.templateId
    ? await prisma.botTemplate.findFirst({
        where: { id: input.templateId, teamId: ctx.team.id },
        select: { id: true, name: true, tradingMode: true, config: true },
      })
    : null;
  if (input.templateId && !template) throw new NotFoundError("Không tìm thấy mẫu bot");
  const tradingMode = input.tradingMode ?? template?.tradingMode ?? "AUTO";
  const parsedTemplateConfig = template?.config
    ? runtimeConfigSchema.safeParse(template.config)
    : null;
  const initialConfig =
    parsedTemplateConfig?.success ? parsedTemplateConfig.data : DEFAULT_RUNTIME_CONFIG;

  const botKey = randomToken(12);
  const result = await prisma.$transaction(async (tx) => {
    const account = await tx.tradingAccount.upsert({
      where: {
        teamId_login_server: {
          teamId: ctx.team.id,
          login: input.accountLogin,
          server: input.accountServer,
        },
      },
      create: {
        teamId: ctx.team.id,
        login: input.accountLogin,
        broker: input.accountBroker ?? "Unknown",
        server: input.accountServer,
        currency: input.accountCurrency ?? "USD",
        status: "UNKNOWN",
      },
      update: {
        deletedAt: null,
        ...(input.accountBroker ? { broker: input.accountBroker } : {}),
        ...(input.accountCurrency ? { currency: input.accountCurrency } : {}),
      },
    });

    await upsertBrokerServer(tx, ctx.team.id, input.accountBroker, input.accountServer);

    let terminalId = existingTerminal?.id;
    if (!terminalId) {
      const manualTerminal = await tx.terminal.upsert({
        where: {
          vpsId_terminalKey: { vpsId: input.vpsId!, terminalKey: input.terminalKey! },
        },
        create: {
          teamId: ctx.team.id,
          vpsId: input.vpsId!,
          terminalKey: input.terminalKey!,
          path: input.terminalPath ?? "",
          status: "OFFLINE",
        },
        update: {
          ...(input.terminalPath ? { path: input.terminalPath } : {}),
        },
        select: { id: true },
      });
      terminalId = manualTerminal.id;
    }

    const bot = await tx.bot.create({
      data: {
        teamId: ctx.team.id,
        accountId: account.id,
        terminalId,
        name: input.name,
        strategy: input.strategy,
        symbol: input.symbol,
        magicNumber: input.magicNumber,
        botKey,
        desiredState: "STOPPED",
        actualState: "OFFLINE",
        tradingMode,
        templateId: template?.id ?? null,
        createdById: ctx.user.id,
        runtimeConfigVersion: 1,
      },
    });

    const configuration = await tx.botConfiguration.create({
      data: { botId: bot.id, currentVersion: 1 },
    });
    await tx.botConfigurationVersion.create({
      data: {
        teamId: ctx.team.id,
        botId: bot.id,
        configurationId: configuration.id,
        version: 1,
        config: initialConfig,
        publishedAt: new Date(),
        changeNote: template ? `Tạo từ mẫu "${template.name}"` : "Cấu hình mặc định ban đầu",
        createdById: ctx.user.id,
      },
    });

    return { bot, account, terminalId };
  });

  await auditFromContext(ctx, "bot.create", "bot", result.bot.id, {
    name: input.name,
    accountId: result.account.id,
    terminalId: result.terminalId,
    terminalMode: existingTerminal ? "existing" : "manual",
    magicNumber: input.magicNumber,
    templateId: template?.id ?? null,
    tradingMode,
  });

  return {
    id: result.bot.id,
    name: result.bot.name,
    botKey,
    accountId: result.account.id,
    terminalId: result.terminalId,
  };
}

export async function updateBot(ctx: AuthContext, botId: string, input: UpdateBotInput) {
  requireAdmin(ctx);
  const bot = await prisma.bot.findFirst({
    where: { id: botId, teamId: ctx.team.id, deletedAt: null },
    include: {
      account: { select: { id: true, login: true, server: true, broker: true, currency: true } },
      terminal: { select: { id: true, terminalKey: true, vpsId: true } },
    },
  });
  if (!bot) throw new NotFoundError("Không tìm thấy bot");

  // Resolve the target account identity first: the magic number must stay
  // unique on the account the bot ends up on after this edit.
  const targetLogin = input.accountLogin ?? bot.account.login;
  const targetServer = input.accountServer ?? bot.account.server;
  const effectiveMagic = input.magicNumber ?? bot.magicNumber;
  const magicConflict = await prisma.bot.findFirst({
    where: {
      teamId: ctx.team.id,
      id: { not: botId },
      deletedAt: null,
      magicNumber: effectiveMagic,
      account: { login: targetLogin, server: targetServer },
    },
    select: { id: true },
  });
  if (magicConflict) {
    throw new ConflictError("Magic Number này đã được bot khác dùng trên tài khoản");
  }

  // Resolve the target terminal: an explicit terminalId reassigns the bot,
  // otherwise edits apply to the bot's current terminal. A terminalKey edit
  // renames the target terminal (the key belongs to the terminal, so it
  // applies to every bot running on it).
  let targetTerminal = bot.terminal;
  if (input.terminalId && input.terminalId !== bot.terminalId) {
    const terminal = await prisma.terminal.findFirst({
      where: { id: input.terminalId, teamId: ctx.team.id, vps: { deletedAt: null } },
      select: { id: true, terminalKey: true, vpsId: true },
    });
    if (!terminal) throw new NotFoundError("Không tìm thấy terminal");
    targetTerminal = terminal;
  }
  const wantsKeyRename =
    Boolean(input.terminalKey) && input.terminalKey !== targetTerminal.terminalKey;
  if (wantsKeyRename) {
    const clash = await prisma.terminal.findFirst({
      where: {
        vpsId: targetTerminal.vpsId,
        terminalKey: input.terminalKey,
        id: { not: targetTerminal.id },
      },
      select: { id: true },
    });
    if (clash) throw new ConflictError("Terminal key này đã tồn tại trên VPS");
  }

  const wantsAccountChange =
    input.accountLogin !== undefined ||
    input.accountServer !== undefined ||
    input.accountBroker !== undefined ||
    input.accountCurrency !== undefined;
  const brokerUpdate = input.accountBroker?.trim();
  const currencyUpdate = input.accountCurrency?.trim().toUpperCase();

  const updated = await prisma.$transaction(async (tx) => {
    let accountId = bot.accountId;
    if (wantsAccountChange) {
      const account = await tx.tradingAccount.upsert({
        where: {
          teamId_login_server: {
            teamId: ctx.team.id,
            login: targetLogin,
            server: targetServer,
          },
        },
        create: {
          teamId: ctx.team.id,
          login: targetLogin,
          broker: brokerUpdate || bot.account.broker,
          server: targetServer,
          currency: currencyUpdate || bot.account.currency,
          status: "UNKNOWN",
        },
        update: {
          deletedAt: null,
          ...(brokerUpdate ? { broker: brokerUpdate } : {}),
          ...(currencyUpdate ? { currency: currencyUpdate } : {}),
        },
        select: { id: true },
      });
      accountId = account.id;
      await upsertBrokerServer(tx, ctx.team.id, brokerUpdate || bot.account.broker, targetServer);
    }

    if (wantsKeyRename) {
      await tx.terminal.update({
        where: { id: targetTerminal.id },
        data: { terminalKey: input.terminalKey },
      });
    }

    return tx.bot.update({
      where: { id: botId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.strategy !== undefined ? { strategy: input.strategy } : {}),
        ...(input.symbol !== undefined ? { symbol: input.symbol } : {}),
        ...(input.magicNumber !== undefined ? { magicNumber: input.magicNumber } : {}),
        ...(input.tradingMode !== undefined ? { tradingMode: input.tradingMode } : {}),
        accountId,
        terminalId: targetTerminal.id,
      },
      include: {
        terminal: { select: { terminalKey: true } },
      },
    });
  });

  await auditFromContext(ctx, "bot.update", "bot", botId, {
    fields: Object.keys(input),
    accountId: updated.accountId,
    terminalId: updated.terminalId,
    magicNumber: updated.magicNumber,
  });
  return {
    id: updated.id,
    name: updated.name,
    symbol: updated.symbol,
    magicNumber: updated.magicNumber,
    tradingMode: updated.tradingMode,
    accountId: updated.accountId,
    terminalId: updated.terminalId,
    terminalKey: updated.terminal.terminalKey,
  };
}

/**
 * Hard-deletes a single bot (instances/configurations cascade; command and
 * trade history rows survive with the bot link set to null). Blocked while
 * the bot's EA is still heartbeat-fresh. ADMIN only.
 */
export async function deleteBot(ctx: AuthContext, botId: string) {
  requireAdmin(ctx);
  const bot = await prisma.bot.findFirst({
    where: { id: botId, teamId: ctx.team.id, deletedAt: null },
    select: {
      id: true,
      name: true,
      symbol: true,
      magicNumber: true,
      accountId: true,
      terminalId: true,
      instances: { select: { lastHeartbeatAt: true } },
    },
  });
  if (!bot) throw new NotFoundError("Không tìm thấy bot");

  if (bot.instances.some((instance) => !isBotHeartbeatStale(instance.lastHeartbeatAt))) {
    throw new ConflictError(
      `Không xoá được: bot "${bot.name}" vẫn đang trực tuyến. Hãy gỡ EA khỏi chart hoặc dừng hẳn EA rồi thử lại.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.command.updateMany({
      where: {
        botId,
        state: { in: ["PENDING", "DISPATCHED", "ACKNOWLEDGED", "EXECUTING"] },
      },
      data: {
        state: "EXPIRED",
        lastErrorCode: "BOT_DELETED",
        lastErrorMessage: "Bot đã bị xoá",
      },
    });
    await tx.bot.delete({ where: { id: botId } });
  });

  await auditFromContext(ctx, "bot.delete", "bot", botId, {
    name: bot.name,
    symbol: bot.symbol,
    magicNumber: bot.magicNumber,
    accountId: bot.accountId,
    terminalId: bot.terminalId,
  });
  return { id: bot.id, name: bot.name };
}

/** Public helper for the webhook-facing enrollment UI. */
export async function getBotIdentity(ctx: AuthContext, botId: string) {
  const { bot } = await requireBotAccess(ctx, botId);
  return { botKey: bot.botKey, magicNumber: bot.magicNumber, symbol: bot.symbol };
}
