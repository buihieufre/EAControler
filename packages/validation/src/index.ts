import { z } from "zod";

// Vietnamese default messages for built-in Zod issues (forms show these on the web UI).
z.setErrorMap((issue, ctx) => {
  switch (issue.code) {
    case z.ZodIssueCode.invalid_type:
      return { message: issue.received === "undefined" ? "Trường này là bắt buộc" : "Kiểu dữ liệu không đúng" };
    case z.ZodIssueCode.invalid_string:
      return { message: issue.validation === "email" ? "Email không hợp lệ" : "Định dạng không hợp lệ" };
    case z.ZodIssueCode.too_small:
      return {
        message:
          issue.type === "string"
            ? `Cần ít nhất ${issue.minimum} ký tự`
            : `Giá trị phải lớn hơn hoặc bằng ${issue.minimum}`,
      };
    case z.ZodIssueCode.too_big:
      return {
        message:
          issue.type === "string"
            ? `Tối đa ${issue.maximum} ký tự`
            : `Giá trị phải nhỏ hơn hoặc bằng ${issue.maximum}`,
      };
    case z.ZodIssueCode.invalid_enum_value:
    case z.ZodIssueCode.invalid_literal:
      return { message: "Giá trị không hợp lệ" };
    case z.ZodIssueCode.custom:
      return { message: ctx.defaultError };
    default:
      return { message: "Dữ liệu không hợp lệ" };
  }
});

export const capabilitiesSchema = z.enum([
  "MONITOR",
  "START",
  "PAUSE",
  "STOP",
  "CONFIG",
  "CLOSE",
]);

export const roleSchema = z.enum(["ADMIN", "USER", "VIEWER"]);

const id = z.string().min(1).max(128);
const accountLogin = z
  .string()
  .min(1)
  .max(32)
  .regex(/^[0-9]+$/, "Login tài khoản MT5 chỉ chứa chữ số");
const serverName = z.string().min(1).max(120);
const symbol = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9._#\-/]+$/, "Ký hiệu không hợp lệ");

// ─────────────────────────── Auth ───────────────────────────

export const loginSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(1).max(256),
});
export type LoginInput = z.infer<typeof loginSchema>;

// ─────────────────────────── VPS ───────────────────────────

export const createVpsSchema = z.object({
  name: z.string().min(2).max(80),
  hostname: z.string().max(255).optional().nullable(),
  notes: z.string().max(2000).optional().nullable(),
});
export type CreateVpsInput = z.infer<typeof createVpsSchema>;

export const updateVpsSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  hostname: z.string().max(255).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});
export type UpdateVpsInput = z.infer<typeof updateVpsSchema>;

export const vpsIdParamSchema = z.object({ vpsId: id });

// ─────────────────────────── Bots ───────────────────────────

const terminalKey = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "Terminal key không hợp lệ");

export const createBotSchema = z
  .object({
    name: z.string().min(2).max(80),
    strategy: z.string().min(2).max(120),
    symbol,
    magicNumber: z.number().int().min(1).max(2_147_483_647),
    /** Existing discovered terminal. */
    terminalId: id.optional(),
    /** Manual pre-create path: an existing VPS plus a terminal key. The
     * server creates/finds an OFFLINE Terminal placeholder with that key so
     * a bot (and its botKey) can be prepared before the agent discovers the
     * terminal on the VPS. */
    vpsId: id.optional(),
    terminalKey: terminalKey.optional(),
    terminalPath: z.string().trim().min(1).max(500).optional(),
    accountLogin,
    accountServer: serverName,
    accountBroker: z.string().max(120).optional(),
    accountCurrency: z.string().length(3).toUpperCase().optional(),
    /** Optional template this bot is created from; its defaults were copied
     * into the fields above and every field may have been edited. */
    templateId: id.optional(),
    tradingMode: z.enum(["AUTO", "HALF_MANUAL"]).optional(),
  })
  .superRefine((value, ctx) => {
    const hasExistingTerminal = Boolean(value.terminalId);
    const hasManualTerminal = Boolean(value.vpsId && value.terminalKey);
    if (hasExistingTerminal === hasManualTerminal) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["terminalId"],
        message:
          "Hãy chọn một terminal có sẵn, hoặc một VPS kèm terminal key.",
      });
    }
    if (value.terminalPath && !hasManualTerminal) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["terminalPath"],
        message: "Đường dẫn terminal chỉ hợp lệ khi tạo trước terminal.",
      });
    }
  });
export type CreateBotInput = z.infer<typeof createBotSchema>;

export const updateBotSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  strategy: z.string().min(2).max(120).optional(),
  symbol: symbol.optional(),
  magicNumber: z.number().int().min(1).max(2_147_483_647).optional(),
  tradingMode: z.enum(["AUTO", "HALF_MANUAL"]).optional(),
  /** Trading account the bot trades on; login+server identify the account
   * (created on the fly if new), broker/currency update it. */
  accountLogin: accountLogin.optional(),
  accountServer: serverName.optional(),
  accountBroker: z.string().trim().max(120).optional(),
  accountCurrency: z.string().trim().length(3).toUpperCase().optional(),
  /** Reassign the bot to a different existing terminal… */
  terminalId: id.optional(),
  /** …and/or rename that terminal's key. */
  terminalKey: terminalKey.optional(),
});
export type UpdateBotInput = z.infer<typeof updateBotSchema>;

// ─────────────────────────── Bot templates ───────────────────────────
// A template is a reusable blueprint: strategy/symbol/default magic number/
// trading mode/broker/server/currency plus an optional runtime config. The
// magic number and broker/server are only defaults — they stay editable for
// each bot created from the template.

const optionalBroker = z.string().trim().max(120).optional();
const optionalServer = z.string().trim().min(1).max(120).optional();

export const createBotTemplateSchema = z.object({
  name: z.string().min(2).max(80),
  strategy: z.string().min(2).max(120),
  symbol,
  magicNumber: z.number().int().min(1).max(2_147_483_647),
  tradingMode: z.enum(["AUTO", "HALF_MANUAL"]).optional(),
  broker: optionalBroker,
  server: optionalServer,
  currency: z.string().trim().length(3).toUpperCase().optional(),
  notes: z.string().trim().max(500).optional(),
  /** Runtime config validated against the protocol schema in the service. */
  config: z.record(z.unknown()).optional().nullable(),
});
export type CreateBotTemplateInput = z.infer<typeof createBotTemplateSchema>;

export const updateBotTemplateSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  strategy: z.string().min(2).max(120).optional(),
  symbol: symbol.optional(),
  magicNumber: z.number().int().min(1).max(2_147_483_647).optional(),
  tradingMode: z.enum(["AUTO", "HALF_MANUAL"]).optional(),
  broker: optionalBroker.nullable().optional(),
  server: optionalServer.nullable().optional(),
  currency: z.string().trim().length(3).toUpperCase().nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  config: z.record(z.unknown()).nullable().optional(),
});
export type UpdateBotTemplateInput = z.infer<typeof updateBotTemplateSchema>;

const closeScope = z.enum(["POSITIONS", "PENDING", "BOTH"]);

export const createCommandSchema = z
  .object({
    type: z.enum([
      "START",
      "PAUSE",
      "RESUME",
      "STOP",
      "FORCE_STOP",
      "UPDATE_CONFIG",
      "CLOSE_POSITIONS",
      "CLOSE_PENDING_ORDERS",
      "CLOSE_ALL",
      "CLOSE_PROFITABLE",
      "CLOSE_LOSING",
      "SET_MODE",
    ]),
    /** Required for CLOSE_ALL; for other close types the server forces the scope. */
    closeScope: closeScope.optional(),
    /** Required for SET_MODE. */
    mode: z.enum(["AUTO", "HALF_MANUAL"]).optional(),
    idempotencyKey: z.string().min(8).max(128).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.type === "CLOSE_ALL" && !value.closeScope) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["closeScope"],
        message: "closeScope là bắt buộc cho CLOSE_ALL (POSITIONS, PENDING hoặc BOTH)",
      });
    }
    if (value.type === "SET_MODE" && !value.mode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["mode"],
        message: "mode là bắt buộc cho SET_MODE (AUTO hoặc HALF_MANUAL)",
      });
    }
    if (value.type !== "SET_MODE" && value.mode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["mode"],
        message: "mode chỉ hợp lệ cho SET_MODE",
      });
    }
    if (!value.type.startsWith("CLOSE") && value.closeScope) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["closeScope"],
        message: "closeScope chỉ hợp lệ cho các lệnh đóng",
      });
    }
  });
export type CreateCommandInput = z.infer<typeof createCommandSchema>;

// ─────────────────────────── Configuration ───────────────────────────

export const configurationDraftSchema = z.object({
  // Validated against protocol runtimeConfigSchema in the service layer.
  config: z.record(z.unknown()),
  changeNote: z.string().max(500).optional(),
});
export type ConfigurationDraftInput = z.infer<typeof configurationDraftSchema>;

export const publishConfigurationSchema = z.object({
  version: z.number().int().min(1),
});
export type PublishConfigurationInput = z.infer<typeof publishConfigurationSchema>;

export const rollbackConfigurationSchema = z.object({
  version: z.number().int().min(1),
  changeNote: z.string().max(500).optional(),
});
export type RollbackConfigurationInput = z.infer<typeof rollbackConfigurationSchema>;

// ─────────────────────────── Users & permissions ───────────────────────────

export const createUserSchema = z.object({
  email: z.string().email().max(254),
  name: z.string().min(2).max(80),
  password: z.string().min(12).max(128),
  role: roleSchema.default("VIEWER"),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  name: z.string().min(2).max(80).optional(),
  role: roleSchema.optional(),
  isActive: z.boolean().optional(),
  /** Optional password reset by an admin. */
  password: z.string().min(12).max(128).optional(),
});
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const accountPermissionInputSchema = z.object({
  accountId: id,
  capabilities: z.array(capabilitiesSchema).max(6),
});

export const updatePermissionsSchema = z.object({
  permissions: z.array(accountPermissionInputSchema).max(500),
});
export type UpdatePermissionsInput = z.infer<typeof updatePermissionsSchema>;

// ─────────────────────────── Settings ───────────────────────────

export const teamSettingsSchema = z
  .object({
    vpsOnlineThresholdSeconds: z.number().int().min(5).max(600),
    vpsDelayedThresholdSeconds: z.number().int().min(10).max(3600),
    agentHeartbeatIntervalSeconds: z.number().int().min(5).max(300),
    botHeartbeatIntervalSeconds: z.number().int().min(5).max(300),
    telemetryRetentionDays: z.number().int().min(1).max(365),
    agentLogRetentionDays: z.number().int().min(1).max(365),
  })
  .refine((value) => value.vpsDelayedThresholdSeconds > value.vpsOnlineThresholdSeconds, {
    message: "Ngưỡng kết nối chậm phải lớn hơn ngưỡng trực tuyến",
    path: ["vpsDelayedThresholdSeconds"],
  });
export type TeamSettingsInput = z.infer<typeof teamSettingsSchema>;

// ─────────────────────────── Agent enrollment ───────────────────────────

export const enrollAgentSchema = z.object({
  token: z.string().min(20).max(512),
  agentName: z.string().min(1).max(120).optional(),
  version: z.string().min(1).max(64),
  os: z.string().min(1).max(256),
  hostname: z.string().min(1).max(256),
});
export type EnrollAgentInput = z.infer<typeof enrollAgentSchema>;

// ─────────────────────────── Queries / pagination ───────────────────────────

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const tradeQuerySchema = paginationQuerySchema.extend({
  accountId: id.optional(),
  botId: id.optional(),
  symbol: z.string().max(64).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
});
export type TradeQuery = z.infer<typeof tradeQuerySchema>;

export const auditQuerySchema = paginationQuerySchema.extend({
  action: z.string().max(80).optional(),
  resourceType: z.string().max(80).optional(),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const commandListQuerySchema = paginationQuerySchema.extend({
  botId: id.optional(),
  state: z.enum(["PENDING", "DISPATCHED", "ACKNOWLEDGED", "EXECUTING", "COMPLETED", "FAILED", "EXPIRED"]).optional(),
});
export type CommandListQuery = z.infer<typeof commandListQuerySchema>;

export const vpsListQuerySchema = paginationQuerySchema.extend({
  search: z.string().max(120).optional(),
  status: z.enum(["ALL", "ONLINE", "DELAYED", "OFFLINE", "ERROR"]).optional(),
});
export type VpsListQuery = z.infer<typeof vpsListQuerySchema>;

export const terminalListQuerySchema = paginationQuerySchema.extend({
  vpsId: id.optional(),
  status: z.enum(["ALL", "ONLINE", "OFFLINE", "ERROR"]).optional(),
});
export type TerminalListQuery = z.infer<typeof terminalListQuerySchema>;

export const accountListQuerySchema = paginationQuerySchema.extend({
  search: z.string().max(120).optional(),
});
export type AccountListQuery = z.infer<typeof accountListQuerySchema>;

export const botListQuerySchema = paginationQuerySchema.extend({
  accountId: id.optional(),
  terminalId: id.optional(),
  search: z.string().max(120).optional(),
  state: z
    .enum(["ALL", "RUNNING", "PAUSED", "STOPPED", "CLOSING", "ERROR", "OFFLINE"])
    .optional(),
});
export type BotListQuery = z.infer<typeof botListQuerySchema>;

export const openExposureQuerySchema = z.object({
  accountId: id.optional(),
  botId: id.optional(),
});
export type OpenExposureQuery = z.infer<typeof openExposureQuerySchema>;

export const vpsLogsQuerySchema = paginationQuerySchema.extend({
  level: z.enum(["ALL", "DEBUG", "INFO", "WARN", "ERROR"]).optional(),
});
export type VpsLogsQuery = z.infer<typeof vpsLogsQuerySchema>;

export const auditActionsQuerySchema = z.object({});
