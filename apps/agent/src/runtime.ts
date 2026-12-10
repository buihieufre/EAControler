import type {
  CommandMessage,
  EaRegistration,
  RuntimeConfig,
  BotState,
} from "@mt5/protocol";
import type { AgentAck } from "@mt5/protocol";
import { logger } from "./logger.js";

export type DesiredState = "RUNNING" | "PAUSED" | "STOPPED";
export type TradingMode = "AUTO" | "HALF_MANUAL";

export interface EaChannel {
  eaInstanceId: string;
  botId: string;
  botKey: string;
  terminalKey: string;
  symbol: string;
  magicNumber: number;
  eaVersion: string;
  accountLogin: string;
  accountServer: string;
  state: BotState;
  desiredState: DesiredState;
  configVersion: number;
  runtimeConfig: RuntimeConfig | null;
  tradingMode: TradingMode;
  lastSeenAt: number;
  heartbeatCount: number;
  pending: CommandMessage[];
  inFlight: Map<string, CommandMessage>;
}

const MAX_PENDING_COMMANDS = 20;
const MAX_SEEN_COMMANDS = 5_000;

const channelsByInstance = new Map<string, EaChannel>();
const channelByBot = new Map<string, string>();
const queuedByBot = new Map<string, CommandMessage[]>();
const seenCommands = new Set<string>();

function markSeen(commandId: string): boolean {
  if (seenCommands.has(commandId)) return false;
  seenCommands.add(commandId);
  if (seenCommands.size > MAX_SEEN_COMMANDS) {
    const oldest = seenCommands.values().next().value;
    if (oldest !== undefined) seenCommands.delete(oldest);
  }
  return true;
}

export function registerChannel(registration: EaRegistration, ack: AgentAck): EaChannel | null {
  if (!ack.botId) {
    logger.error("register_ack_missing_bot_id");
    return null;
  }

  const existing = channelsByInstance.get(registration.eaInstanceId);
  if (existing) {
    // EA restarted: anything handed over but not completed must be redelivered.
    for (const command of existing.inFlight.values()) {
      existing.pending.push(command);
    }
    existing.inFlight.clear();
    existing.botId = ack.botId;
    existing.botKey = registration.botKey;
    existing.terminalKey = registration.terminalKey;
    existing.symbol = registration.symbol;
    existing.magicNumber = registration.magicNumber;
    existing.eaVersion = registration.eaVersion;
    existing.accountLogin = registration.account.login;
    existing.accountServer = registration.account.server;
    existing.lastSeenAt = Date.now();
    applyAck(existing, ack);
    channelByBot.set(existing.botId, existing.eaInstanceId);
    return existing;
  }

  const channel: EaChannel = {
    eaInstanceId: registration.eaInstanceId,
    botId: ack.botId,
    botKey: registration.botKey,
    terminalKey: registration.terminalKey,
    symbol: registration.symbol,
    magicNumber: registration.magicNumber,
    eaVersion: registration.eaVersion,
    accountLogin: registration.account.login,
    accountServer: registration.account.server,
    state: "STOPPED",
    desiredState: ack.desiredState ?? "STOPPED",
    configVersion: ack.configVersion ?? 0,
    tradingMode: ack.tradingMode ?? "AUTO",
    runtimeConfig: ack.runtimeConfig ?? null,
    lastSeenAt: Date.now(),
    heartbeatCount: 0,
    pending: [],
    inFlight: new Map(),
  };

  const queued = queuedByBot.get(channel.botId) ?? [];
  queuedByBot.delete(channel.botId);
  channel.pending.push(...queued);

  channelsByInstance.set(channel.eaInstanceId, channel);
  channelByBot.set(channel.botId, channel.eaInstanceId);
  return channel;
}

export function getChannel(eaInstanceId: string): EaChannel | undefined {
  return channelsByInstance.get(eaInstanceId);
}

export function getChannelForBot(botId: string): EaChannel | undefined {
  const instanceId = channelByBot.get(botId);
  return instanceId ? channelsByInstance.get(instanceId) : undefined;
}

export function applyAck(channel: EaChannel, ack: AgentAck | null): void {
  if (!ack) return;
  if (ack.desiredState) channel.desiredState = ack.desiredState;
  if (typeof ack.configVersion === "number") channel.configVersion = ack.configVersion;
  if (ack.runtimeConfig !== undefined) channel.runtimeConfig = ack.runtimeConfig;
  if (ack.tradingMode) channel.tradingMode = ack.tradingMode;
}

export function touchHeartbeat(
  eaInstanceId: string,
  update: { state: BotState; runtimeConfigVersion: number },
): EaChannel | undefined {
  const channel = channelsByInstance.get(eaInstanceId);
  if (!channel) return undefined;
  channel.lastSeenAt = Date.now();
  channel.heartbeatCount += 1;
  channel.state = update.state;
  return channel;
}

export function queueCommand(command: CommandMessage): boolean {
  if (!markSeen(command.commandId)) return true;
  if (!command.botId) {
    logger.warn("command_without_bot", { commandId: command.commandId, type: command.commandType });
    return false;
  }

  const channel = getChannelForBot(command.botId);
  if (!channel) {
    const queued = queuedByBot.get(command.botId) ?? [];
    if (queued.length >= MAX_PENDING_COMMANDS) {
      logger.warn("command_queue_overflow", { botId: command.botId, commandId: command.commandId });
      return false;
    }
    queued.push(command);
    queuedByBot.set(command.botId, queued);
    return true;
  }

  if (channel.pending.length >= MAX_PENDING_COMMANDS) {
    logger.warn("command_queue_overflow", { botId: command.botId, commandId: command.commandId });
    return false;
  }
  channel.pending.push(command);
  return true;
}

export function takeCommands(eaInstanceId: string): CommandMessage[] {
  const channel = channelsByInstance.get(eaInstanceId);
  if (!channel) return [];
  const now = Date.now();
  const ready = channel.pending.filter(
    (command) => new Date(command.expiresAt).getTime() > now,
  );
  channel.pending = [];
  for (const command of ready) {
    channel.inFlight.set(command.commandId, command);
  }
  return ready;
}

export function completeCommand(eaInstanceId: string, commandId: string): void {
  const channel = channelsByInstance.get(eaInstanceId);
  channel?.inFlight.delete(commandId);
}

export function registeredChannelCount(): number {
  return channelsByInstance.size;
}

export function channelSummaries(): Array<{
  eaInstanceId: string;
  botId: string;
  state: string;
  desiredState: string;
  lastSeenAt: string;
  pending: number;
  inFlight: number;
}> {
  return Array.from(channelsByInstance.values()).map((channel) => ({
    eaInstanceId: channel.eaInstanceId,
    botId: channel.botId,
    state: channel.state,
    desiredState: channel.desiredState,
    lastSeenAt: new Date(channel.lastSeenAt).toISOString(),
    pending: channel.pending.length,
    inFlight: channel.inFlight.size,
  }));
}
