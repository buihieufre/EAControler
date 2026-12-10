/**
 * Versioned realtime protocol shared by the web app, gateway, agent and
 * (conceptually) the MQL5 EA.
 *
 * Bump PROTOCOL_VERSION for breaking changes. Additive, optional fields may be
 * introduced within a version; strict validation is intentional.
 */
export const PROTOCOL_VERSION = 1 as const;
export const COMMAND_SCHEMA_VERSION = 1 as const;

export const SOCKET_EVENTS = {
  // Agent -> Gateway
  AGENT_HEARTBEAT: "agent:heartbeat",
  AGENT_EVENT: "agent:event",
  AGENT_LOG: "agent:log",
  // Gateway -> Agent
  COMMAND_DISPATCH: "server:command.dispatch",
  COMMAND_SYNC: "server:command.sync",
  SERVER_HELLO: "server:hello",
  // Browser -> Gateway
  BROWSER_SUBSCRIBE: "browser:subscribe",
  BROWSER_UNSUBSCRIBE: "browser:unsubscribe",
  // Gateway -> Browser
  BROWSER_EVENT: "browser:event",
} as const;

export const NOTIFICATION = {
  VPS_STATUS: "VPS_STATUS",
  AGENT_HEARTBEAT: "AGENT_HEARTBEAT",
  AGENT_REGISTER: "AGENT_REGISTER",
  TERMINAL_DISCOVERED: "TERMINAL_DISCOVERED",
  TERMINAL_STATUS: "TERMINAL_STATUS",
  ACCOUNT_UPDATE: "ACCOUNT_UPDATE",
  BOT_REGISTER: "BOT_REGISTER",
  BOT_STATUS: "BOT_STATUS",
  BOT_HEARTBEAT: "BOT_HEARTBEAT",
  TELEMETRY_UPDATE: "TELEMETRY_UPDATE",
  COMMAND_DISPATCH: "COMMAND_DISPATCH",
  COMMAND_STATE: "COMMAND_STATE",
  COMMAND_RESULT: "COMMAND_RESULT",
  TRADE_UPDATE: "TRADE_UPDATE",
  ERROR_EVENT: "ERROR_EVENT",
} as const;

export const AGENT_EVENT_TYPES = [
  "AGENT_HEARTBEAT",
  "TERMINAL_DISCOVERED",
  "TERMINAL_STATUS",
  "ACCOUNT_UPDATE",
  "BOT_REGISTER",
  "BOT_STATUS",
  "BOT_HEARTBEAT",
  "TRADE_UPDATE",
  "COMMAND_ACK",
  "COMMAND_RESULT",
  "ERROR_EVENT",
  "AGENT_LOG",
] as const;

export type AgentEventType = (typeof AGENT_EVENT_TYPES)[number];
export type NotificationType = (typeof NOTIFICATION)[keyof typeof NOTIFICATION];

export const BOT_STATES = [
  "RUNNING",
  "PAUSED",
  "STOPPED",
  "CLOSING",
  "ERROR",
  "OFFLINE",
] as const;
export type BotState = (typeof BOT_STATES)[number];

export const COMMAND_TYPES = [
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
] as const;

export const TRADING_MODES = ["AUTO", "HALF_MANUAL"] as const;
export type TradingMode = (typeof TRADING_MODES)[number];

export const CLOSE_SCOPES = ["POSITIONS", "PENDING", "BOTH"] as const;

export const COMMAND_STATES = [
  "PENDING",
  "DISPATCHED",
  "ACKNOWLEDGED",
  "EXECUTING",
  "COMPLETED",
  "FAILED",
  "EXPIRED",
] as const;
export type CommandState = (typeof COMMAND_STATES)[number];

export const TERMINAL_STATES = ["ONLINE", "OFFLINE", "ERROR"] as const;
export const VPS_STATES = ["ONLINE", "DELAYED", "OFFLINE", "ERROR"] as const;
