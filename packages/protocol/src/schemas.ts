import { z } from "zod";
import {
  AGENT_EVENT_TYPES,
  BOT_STATES,
  COMMAND_SCHEMA_VERSION,
  COMMAND_STATES,
  COMMAND_TYPES,
  CLOSE_SCOPES,
  PROTOCOL_VERSION,
  TRADING_MODES,
  type AgentEventType,
  type TradingMode,
} from "./constants.js";

// ─────────────────────────── Primitive payloads ───────────────────────────

const isoDate = z.string().datetime({ offset: false }).describe("ISO-8601 UTC timestamp");
const optionalIsoDate = isoDate.nullable().optional();

export const accountSnapshotSchema = z
  .object({
    login: z.string().min(1).max(32),
    broker: z.string().min(1).max(120),
    server: z.string().min(1).max(120),
    currency: z.string().min(1).max(12),
    leverage: z.number().int().min(0).max(10000).nullable().optional(),
    balance: z.number().finite(),
    equity: z.number().finite(),
    margin: z.number().finite(),
    freeMargin: z.number().finite(),
    floatingPl: z.number().finite(),
    updatedAt: isoDate,
  })
  .strict();
export type AccountSnapshot = z.infer<typeof accountSnapshotSchema>;

export const positionSnapshotSchema = z
  .object({
    ticket: z.string().min(1).max(32),
    symbol: z.string().min(1).max(64),
    side: z.enum(["BUY", "SELL"]),
    volume: z.number().positive().max(1_000_000),
    openPrice: z.number().finite(),
    currentPrice: z.number().finite(),
    stopLoss: z.number().finite().nullable().optional(),
    takeProfit: z.number().finite().nullable().optional(),
    profit: z.number().finite(),
    commission: z.number().finite().default(0),
    swap: z.number().finite().default(0),
    magicNumber: z.number().int().min(0).max(2_147_483_647).nullable().optional(),
    openedAt: optionalIsoDate,
  })
  .strict();
export type PositionSnapshotPayload = z.infer<typeof positionSnapshotSchema>;

export const pendingOrderSchema = z
  .object({
    ticket: z.string().min(1).max(32),
    symbol: z.string().min(1).max(64),
    orderType: z.string().min(1).max(32),
    volume: z.number().positive().max(1_000_000),
    price: z.number().finite(),
    stopLoss: z.number().finite().nullable().optional(),
    takeProfit: z.number().finite().nullable().optional(),
    magicNumber: z.number().int().min(0).max(2_147_483_647).nullable().optional(),
    placedAt: optionalIsoDate,
  })
  .strict();
export type PendingOrderPayload = z.infer<typeof pendingOrderSchema>;

export const tradeRecordSchema = z
  .object({
    ticket: z.string().min(1).max(32),
    orderTicket: z.string().min(1).max(32).nullable().optional(),
    symbol: z.string().min(1).max(64),
    side: z.enum(["BUY", "SELL"]),
    volume: z.number().positive().max(1_000_000),
    entryPrice: z.number().finite().nullable().optional(),
    exitPrice: z.number().finite().nullable().optional(),
    stopLoss: z.number().finite().nullable().optional(),
    takeProfit: z.number().finite().nullable().optional(),
    profit: z.number().finite(),
    commission: z.number().finite().default(0),
    swap: z.number().finite().default(0),
    magicNumber: z.number().int().min(0).max(2_147_483_647).nullable().optional(),
    openedAt: optionalIsoDate,
    closedAt: isoDate,
  })
  .strict();
export type TradeRecord = z.infer<typeof tradeRecordSchema>;

export const managedPositionSchema = z
  .object({
    ticket: z.string().min(1).max(64),
    symbol: z.string().min(1).max(64),
    magicNumber: z.number().int().min(0).max(2_147_483_647).nullable(),
    volume: z.number().positive(),
    profit: z.number().finite(),
  })
  .strict();
export type ManagedPosition = z.infer<typeof managedPositionSchema>;

export const botStatusPayloadSchema = z
  .object({
    botKey: z.string().min(1).max(128),
    eaInstanceId: z.string().min(1).max(128),
    terminalKey: z.string().min(1).max(128),
    accountLogin: z.string().min(1).max(32),
    accountServer: z.string().min(1).max(120),
    magicNumber: z.number().int().min(0).max(2_147_483_647),
    symbol: z.string().min(1).max(64),
    state: z.enum(BOT_STATES),
    runtimeConfigVersion: z.number().int().min(0),
    lastError: z.string().max(2000).nullable().optional(),
    eaVersion: z.string().max(64).optional(),
    dailyPl: z.number().finite().optional(),
    floatingPl: z.number().finite().optional(),
    openPositions: z.number().int().min(0).optional(),
  })
  .strict();
export type BotStatusPayload = z.infer<typeof botStatusPayloadSchema>;

export const terminalInfoSchema = z
  .object({
    terminalKey: z.string().min(1).max(128),
    path: z.string().min(1).max(1024),
    version: z.string().max(64).nullable().optional(),
  })
  .strict();

export const terminalStatusPayloadSchema = z
  .object({
    terminalKey: z.string().min(1).max(128),
    status: z.enum(["ONLINE", "OFFLINE", "ERROR"]),
    version: z.string().max(64).nullable().optional(),
  })
  .strict();

export const botRegisterPayloadSchema = z
  .object({
    botKey: z.string().min(1).max(128),
    eaInstanceId: z.string().min(1).max(128),
    terminalKey: z.string().min(1).max(128),
    accountLogin: z.string().min(1).max(32),
    accountServer: z.string().min(1).max(120),
    magicNumber: z.number().int().min(0).max(2_147_483_647),
    symbol: z.string().min(1).max(64),
    eaVersion: z.string().max(64).optional(),
  })
  .strict();
export type BotRegisterPayload = z.infer<typeof botRegisterPayloadSchema>;

export const agentHeartbeatPayloadSchema = z
  .object({
    version: z.string().min(1).max(64),
    os: z.string().min(1).max(256),
    hostname: z.string().min(1).max(256),
    uptimeSeconds: z.number().int().min(0),
    cpuPercent: z.number().min(0).max(100).nullable().optional(),
    memoryPercent: z.number().min(0).max(100).nullable().optional(),
  })
  .strict();
export type AgentHeartbeatPayload = z.infer<typeof agentHeartbeatPayloadSchema>;

// ─────────────────────────── Commands ───────────────────────────

export const closeCommandPayloadSchema = z
  .object({
    scope: z.enum(CLOSE_SCOPES),
    symbol: z.string().min(1).max(64),
    magicNumber: z.number().int().min(0).max(2_147_483_647),
    comment: z.string().max(200).optional(),
  })
  .strict();
export type CloseCommandPayload = z.infer<typeof closeCommandPayloadSchema>;

export const commandMessageSchema = z
  .object({
    commandId: z.string().min(1).max(128),
    teamId: z.string().min(1).max(128),
    accountId: z.string().max(128).nullable(),
    vpsId: z.string().min(1).max(128),
    terminalId: z.string().max(128).nullable(),
    botId: z.string().max(128).nullable(),
    botInstanceId: z.string().max(128).nullable(),
    commandType: z.enum(COMMAND_TYPES),
    payload: z.record(z.unknown()),
    createdAt: isoDate,
    expiresAt: isoDate,
    requestedBy: z.string().max(128).nullable(),
    idempotencyKey: z.string().min(1).max(128),
    schemaVersion: z.number().int().min(1),
  })
  .strict();
export type CommandMessage = z.infer<typeof commandMessageSchema>;

export const commandAckPayloadSchema = z
  .object({
    commandId: z.string().min(1).max(128),
    phase: z.enum(["AGENT", "EA"]),
    receivedAt: isoDate,
  })
  .strict();

export const commandResultPayloadSchema = z
  .object({
    commandId: z.string().min(1).max(128),
    status: z.enum(["COMPLETED", "FAILED", "EXPIRED"]),
    executedAt: isoDate,
    detail: z.record(z.unknown()).optional(),
    errorCode: z.string().max(64).optional(),
    errorMessage: z.string().max(2000).optional(),
    remainingPositions: z.number().int().min(0).optional(),
    remainingPendingOrders: z.number().int().min(0).optional(),
  })
  .strict();
export type CommandResultPayload = z.infer<typeof commandResultPayloadSchema>;

// ─────────────────────────── Agent event envelope ───────────────────────────

const eventBase = z.object({
  eventId: z.string().min(8).max(128),
  timestamp: isoDate,
  schemaVersion: z.literal(PROTOCOL_VERSION),
  sourceId: z.string().min(1).max(128),
});

export const agentEventSchema = z.discriminatedUnion("eventType", [
  eventBase.extend({
    eventType: z.literal("AGENT_HEARTBEAT"),
    payload: agentHeartbeatPayloadSchema,
  }),
  eventBase.extend({
    eventType: z.literal("TERMINAL_DISCOVERED"),
    payload: z.object({ terminals: z.array(terminalInfoSchema).max(50) }).strict(),
  }),
  eventBase.extend({
    eventType: z.literal("TERMINAL_STATUS"),
    payload: terminalStatusPayloadSchema,
  }),
  eventBase.extend({
    eventType: z.literal("ACCOUNT_UPDATE"),
    payload: z
      .object({
        terminalKey: z.string().min(1).max(128),
        account: accountSnapshotSchema,
        positions: z.array(positionSnapshotSchema).max(2000),
        pendingOrders: z.array(pendingOrderSchema).max(2000),
      })
      .strict(),
  }),
  eventBase.extend({
    eventType: z.literal("BOT_REGISTER"),
    payload: z
      .object({
        bot: botRegisterPayloadSchema,
        account: accountSnapshotSchema,
      })
      .strict(),
  }),
  eventBase.extend({
    eventType: z.literal("BOT_STATUS"),
    payload: botStatusPayloadSchema,
  }),
  eventBase.extend({
    eventType: z.literal("BOT_HEARTBEAT"),
    payload: botStatusPayloadSchema,
  }),
  eventBase.extend({
    eventType: z.literal("TRADE_UPDATE"),
    payload: z
      .object({
        accountLogin: z.string().min(1).max(32),
        accountServer: z.string().min(1).max(120),
        trades: z.array(tradeRecordSchema).max(500),
      })
      .strict(),
  }),
  eventBase.extend({
    eventType: z.literal("COMMAND_ACK"),
    payload: commandAckPayloadSchema,
  }),
  eventBase.extend({
    eventType: z.literal("COMMAND_RESULT"),
    payload: commandResultPayloadSchema,
  }),
  eventBase.extend({
    eventType: z.literal("ERROR_EVENT"),
    payload: z
      .object({
        code: z.string().min(1).max(64),
        message: z.string().min(1).max(2000),
        context: z.record(z.unknown()).optional(),
      })
      .strict(),
  }),
  eventBase.extend({
    eventType: z.literal("AGENT_LOG"),
    payload: z
      .object({
        level: z.enum(["DEBUG", "INFO", "WARN", "ERROR"]),
        message: z.string().min(1).max(2000),
        context: z.record(z.unknown()).optional(),
      })
      .strict(),
  }),
]);
export type AgentEvent = z.infer<typeof agentEventSchema>;
export type AgentEventOf<T extends AgentEventType> = Extract<AgentEvent, { eventType: T }>;

// ─────────────────────────── Browser notification envelope ───────────────────────────

export const notificationEnvelopeSchema = z.object({
  eventId: z.string(),
  timestamp: isoDate,
  schemaVersion: z.literal(PROTOCOL_VERSION),
  sourceId: z.string(),
  eventType: z.string(),
  payload: z.unknown(),
});
export type NotificationEnvelope = z.infer<typeof notificationEnvelopeSchema>;

export const browserSubscribeSchema = z
  .object({
    /** Omit to subscribe to every account the user is authorized for. */
    accountIds: z.array(z.string().min(1).max(128)).max(500).optional(),
  })
  .strict();

// ─────────────────────────── Runtime configuration ───────────────────────────

/**
 * Settings that can be applied to a running EA. These are deliberately
 * distinct from MQL5 input parameters, which are initialization-only.
 */
export const runtimeConfigSchema = z
  .object({
    maxOpenPositions: z.number().int().min(0).max(100).default(3),
    riskPercent: z.number().min(0.1).max(10).default(1),
    maxSpreadPoints: z.number().int().min(0).max(1000).default(30),
    dailyLossLimitPercent: z.number().min(0).max(100).default(5),
    tradeStartHour: z.number().int().min(0).max(23).default(0),
    tradeEndHour: z.number().int().min(0).max(23).default(23),
    closeOnEquityStop: z.boolean().default(false),
  })
  .strict();
export type RuntimeConfig = z.infer<typeof runtimeConfigSchema>;

export const DEFAULT_RUNTIME_CONFIG: RuntimeConfig = runtimeConfigSchema.parse({});

/** Acknowledgement returned by the gateway for any agent event. */
export interface AgentAck {
  ok: boolean;
  error?: string;
  skipped?: boolean;
  serverTime?: string;
  desiredState?: "RUNNING" | "PAUSED" | "STOPPED";
  configVersion?: number;
  runtimeConfig?: RuntimeConfig | null;
  tradingMode?: TradingMode;
  botId?: string;
  duplicate?: boolean;
}

// ─────────────────────────── Local agent ↔ EA IPC ───────────────────────────

export const eaRegistrationSchema = z
  .object({
    eaInstanceId: z.string().min(1).max(128),
    botKey: z.string().min(1).max(128),
    terminalKey: z.string().min(1).max(128),
    symbol: z.string().min(1).max(64),
    magicNumber: z.number().int().min(0).max(2_147_483_647),
    eaVersion: z.string().max(64),
    account: accountSnapshotSchema,
  })
  .strict();
export type EaRegistration = z.infer<typeof eaRegistrationSchema>;

export const eaHeartbeatSchema = z
  .object({
    eaInstanceId: z.string().min(1).max(128),
    botKey: z.string().min(1).max(128),
    state: z.enum(BOT_STATES),
    runtimeConfigVersion: z.number().int().min(0),
    lastError: z.string().max(2000).nullable().optional(),
    account: accountSnapshotSchema,
    positions: z.array(positionSnapshotSchema).max(2000),
    pendingOrders: z.array(pendingOrderSchema).max(2000),
    closedTrades: z.array(tradeRecordSchema).max(200).optional(),
    metric: z
      .object({
        dailyPl: z.number().finite().optional(),
        floatingPl: z.number().finite().optional(),
        openPositions: z.number().int().min(0).optional(),
      })
      .optional(),
  })
  .strict();
export type EaHeartbeat = z.infer<typeof eaHeartbeatSchema>;

export const eaPollQuerySchema = z
  .object({
    eaInstanceId: z.string().min(1).max(128),
  })
  .strict();

export const eaPollResponseSchema = z
  .object({
    serverTime: isoDate,
    desiredState: z.enum(["RUNNING", "PAUSED", "STOPPED"]),
    configVersion: z.number().int().min(0),
    runtimeConfig: runtimeConfigSchema.nullable(),
    tradingMode: z.enum(TRADING_MODES).default("AUTO"),
    commands: z.array(commandMessageSchema).max(20),
  })
  .strict();
export type EaPollResponse = z.infer<typeof eaPollResponseSchema>;

export const eaCommandResultSchema = z
  .object({
    eaInstanceId: z.string().min(1).max(128),
    commandId: z.string().min(1).max(128),
    status: z.enum(["COMPLETED", "FAILED", "EXPIRED"]),
    detail: z.record(z.unknown()).optional(),
    errorCode: z.string().max(64).optional(),
    errorMessage: z.string().max(2000).optional(),
    remainingPositions: z.number().int().min(0).optional(),
    remainingPendingOrders: z.number().int().min(0).optional(),
  })
  .strict();
export type EaCommandResult = z.infer<typeof eaCommandResultSchema>;

// ─────────────────────────── Validation helpers ───────────────────────────

export function validateCommandPayload(
  commandType: (typeof COMMAND_TYPES)[number],
  payload: Record<string, unknown>,
): Record<string, unknown> {
  switch (commandType) {
    case "START":
    case "PAUSE":
    case "RESUME":
    case "STOP":
    case "FORCE_STOP":
      return {};
    case "CLOSE_POSITIONS":
    case "CLOSE_PROFITABLE":
    case "CLOSE_LOSING":
      return closeCommandPayloadSchema.parse({ ...payload, scope: "POSITIONS" });
    case "CLOSE_PENDING_ORDERS":
      return closeCommandPayloadSchema.parse({ ...payload, scope: "PENDING" });
    case "CLOSE_ALL":
      return closeCommandPayloadSchema.parse(payload);
    case "SET_MODE":
      return { mode: z.enum(TRADING_MODES).parse(payload.mode) };
    case "UPDATE_CONFIG":
      return { configVersion: z.number().int().min(1).parse(payload.configVersion), config: runtimeConfigSchema.parse(payload.config) };
    default: {
      const exhaustive: never = commandType;
      throw new Error(`Unsupported command type: ${String(exhaustive)}`);
    }
  }
}

export function isAgentEventType(value: string): value is AgentEventType {
  return (AGENT_EVENT_TYPES as readonly string[]).includes(value);
}
