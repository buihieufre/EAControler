import type { Capability, Role } from "@mt5/shared-types";
import type { BotState, CommandState, RuntimeConfig } from "@mt5/protocol";

export interface Paginated<T> {
  total: number;
  items: T[];
}

export interface Me {
  user: { id: string; name: string; email: string };
  team: { id: string; name: string; slug: string };
  role: Role;
  memberships: Array<{ teamId: string; teamName: string; teamSlug: string; role: Role }>;
}

export interface DashboardData {
  vps: { total: number; online: number; delayed: number; offline: number };
  terminals: { total: number; online: number };
  accounts: {
    total: number;
    balance: number;
    equity: number;
    floatingPl: number;
    margin: number;
    freeMargin: number;
    dailyPl: number;
    currencies: string[];
    byCurrency: Array<{ currency: string; balance: number; equity: number; floatingPl: number }>;
  };
  bots: {
    total: number;
    running: number;
    paused: number;
    stopped: number;
    error: number;
    offline: number;
    closing: number;
  };
  chart: Array<{ date: string; profit: number }>;
  recentTrades: Array<{
    id: string;
    ticket: string;
    symbol: string;
    side: string;
    volume: number;
    profit: number;
    accountLogin: string;
    currency: string;
    botName: string | null;
    closedAt: string | null;
  }>;
  recentEvents: Array<{
    id: string;
    type: string;
    title: string;
    detail: string;
    actor: string;
    createdAt: string | null;
  }>;
}

export interface VpsListItem {
  id: string;
  name: string;
  hostname: string | null;
  status: string;
  storedStatus: string;
  lastSeenAt: string | null;
  os: string | null;
  cpuPercent: number | null;
  memoryPercent: number | null;
  agent: {
    id: string;
    status: string;
    version: string | null;
    enrolledAt: string | null;
    revokedAt: string | null;
  } | null;
  terminalCount: number;
  connectedTerminalCount: number;
  accountCount: number;
  createdAt: string | null;
}

export interface VpsDetail {
  id: string;
  name: string;
  hostname: string | null;
  notes: string | null;
  status: string;
  os: string | null;
  cpuPercent: number | null;
  memoryPercent: number | null;
  lastSeenAt: string | null;
  createdAt: string | null;
  agent: {
    id: string;
    name: string;
    status: string;
    version: string | null;
    protocolVersion: number | null;
    lastSeenAt: string | null;
    lastIp: string | null;
    enrolledAt: string | null;
    revokedAt: string | null;
  } | null;
  terminals: Array<{
    id: string;
    terminalKey: string;
    path: string;
    version: string | null;
    status: string;
    lastSeenAt: string | null;
    currentAccount: {
      id: string;
      login: string;
      broker: string;
      server: string;
      currency: string;
      balance: number;
    } | null;
    botCount: number;
    instanceCount: number;
  }>;
  logs: LogItem[];
  recentCommands: Array<{
    id: string;
    type: string;
    state: string;
    botName: string | null;
    createdAt: string | null;
  }>;
}

export interface LogItem {
  id: string;
  level: string;
  message: string;
  context: unknown;
  createdAt: string | null;
}

export interface TerminalItem {
  id: string;
  terminalKey: string;
  path: string;
  version: string | null;
  status: string;
  lastSeenAt: string | null;
  vps: { id: string; name: string };
  currentAccount: {
    id: string;
    login: string;
    broker: string;
    server: string;
    currency: string;
    balance: number;
    equity: number;
  } | null;
  botCount: number;
  instanceCount: number;
}

export interface AccountListItem {
  id: string;
  login: string;
  broker: string;
  server: string;
  currency: string;
  leverage: number;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  floatingPl: number;
  status: string;
  lastUpdateAt: string | null;
  terminal: { id: string; terminalKey: string; vpsId: string; vpsName: string } | null;
  botCount: number;
  openPositionCount: number;
  pendingOrderCount: number;
  capabilities: Capability[];
}

export interface PositionItem {
  id: string;
  ticket: string;
  symbol: string;
  side: string;
  volume: number;
  openPrice?: number;
  currentPrice?: number;
  stopLoss: number | null;
  takeProfit: number | null;
  profit: number;
  commission?: number;
  swap?: number;
  magicNumber: number;
  botName?: string | null;
  botId?: string | null;
  accountId?: string;
  accountLogin?: string;
  currency?: string;
  openedAt: string | null;
}

export interface PendingOrderItem {
  id: string;
  ticket: string;
  symbol: string;
  orderType: string;
  volume: number;
  price: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  magicNumber: number;
  botName?: string | null;
  accountId?: string;
  accountLogin?: string;
  currency?: string;
  openedAt?: string | null;
  placedAt: string | null;
}

export interface AccountDetail {
  id: string;
  login: string;
  broker: string;
  server: string;
  currency: string;
  leverage: number;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  floatingPl: number;
  lastUpdateAt: string | null;
  capabilities: Capability[];
  bots: Array<{
    id: string;
    name: string;
    symbol: string;
    actualState: BotState;
    magicNumber: number;
  }>;
  positions: PositionItem[];
  pendingOrders: PendingOrderItem[];
  recentTrades: Array<{
    id: string;
    ticket: string;
    symbol: string;
    side: string;
    volume: number;
    profit: number;
    botName: string | null;
    closedAt: string | null;
  }>;
}

export interface BotTemplateItem {
  id: string;
  name: string;
  strategy: string;
  symbol: string;
  magicNumber: number;
  tradingMode: "AUTO" | "HALF_MANUAL";
  broker: string | null;
  server: string | null;
  currency: string | null;
  notes: string | null;
  config: RuntimeConfig | null;
  botCount: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface BrokerServerItem {
  broker: string;
  server: string;
}

export interface BotListItem {
  id: string;
  name: string;
  strategy: string;
  symbol: string;
  magicNumber: number;
  botKey: string;
  template: { id: string; name: string } | null;
  account: { id: string; login: string; broker: string; currency: string };
  terminal: { id: string; terminalKey: string; vpsId: string; vpsName: string };
  actualState: BotState;
  storedActualState: string;
  desiredState: string;
  runtimeConfigVersion: number;
  eaInstanceId: string | null;
  lastHeartbeatAt: string | null;
  lastError: string | null;
  floatingPl: number;
  dailyPl: number;
  capabilities: Capability[];
}

export interface CommandDto {
  id: string;
  type: string;
  state: CommandState;
  payload: unknown;
  schemaVersion: number;
  idempotencyKey: string;
  createdAt: string | null;
  updatedAt: string | null;
  expiresAt: string | null;
  dispatchedAt: string | null;
  acknowledgedAt: string | null;
  completedAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  attemptCount: number;
  botId: string | null;
  botName: string | null;
  accountId: string | null;
  accountLogin: string | null;
  requestedBy: { id: string; name: string } | null;
  executions: Array<{
    id: string;
    status: string;
    detail: unknown;
    errorCode: string | null;
    errorMessage: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    createdAt: string | null;
  }>;
}

export interface BotDetail {
  id: string;
  name: string;
  strategy: string;
  symbol: string;
  magicNumber: number;
  botKey: string;
  desiredState: string;
  tradingMode: "AUTO" | "HALF_MANUAL";
  template: { id: string; name: string } | null;
  actualState: BotState;
  storedActualState: string;
  runtimeConfigVersion: number;
  configInSync: boolean;
  createdAt: string | null;
  account: {
    id: string;
    login: string;
    broker: string;
    server: string;
    currency: string;
    leverage: number;
    balance: number;
    equity: number;
    floatingPl: number;
  };
  terminal: {
    id: string;
    terminalKey: string;
    path: string;
    version: string | null;
    status: string;
    vpsId: string;
    vpsName: string;
  };
  instance: {
    id: string;
    eaInstanceId: string;
    status: string;
    version: string | null;
    symbol: string;
    runtimeConfigVersion: number;
    lastHeartbeatAt: string | null;
    lastError: string | null;
    connectedAt: string | null;
  } | null;
  positions: Array<PositionItem & { swap: number; commission: number }>;
  pendingOrders: PendingOrderItem[];
  trades: Array<{
    id: string;
    ticket: string;
    symbol: string;
    side: string;
    volume: number;
    entryPrice: number | null;
    exitPrice: number | null;
    profit: number;
    commission: number;
    swap: number;
    closedAt: string | null;
  }>;
  performance: {
    floatingPl: number;
    closedProfit: number;
    tradeCount: number;
    winRate: number | null;
  };
  runtimeConfig: RuntimeConfig;
  commands: CommandDto[];
  logs: LogItem[];
  capabilities: Capability[];
}

export interface ConfigurationData {
  botId: string;
  runtimeConfigVersion: number;
  published: {
    version: number;
    config: RuntimeConfig;
    publishedAt: string | null;
    createdBy: string | null;
    changeNote: string | null;
  } | null;
  latestDraft: {
    version: number;
    config: RuntimeConfig;
    createdAt: string | null;
    createdBy: string | null;
    changeNote: string | null;
  } | null;
  versions: Array<{
    version: number;
    config: unknown;
    changeNote: string | null;
    createdBy: string | null;
    createdAt: string | null;
    publishedAt: string | null;
    isPublished: boolean;
  }>;
}

export interface TradeList {
  total: number;
  summary: { netProfit: number; grossProfit: number; commission: number; swap: number };
  items: Array<{
    id: string;
    ticket: string;
    orderTicket: string | null;
    accountId: string;
    accountLogin: string;
    currency: string;
    botId: string | null;
    botName: string | null;
    symbol: string;
    side: string;
    volume: number;
    entryPrice: number | null;
    exitPrice: number | null;
    stopLoss: number | null;
    takeProfit: number | null;
    profit: number;
    commission: number;
    swap: number;
    magicNumber: number;
    attributionSource: string;
    openedAt: string | null;
    closedAt: string | null;
  }>;
}

export interface ExposureData {
  summary: { floatingPl: number; positionCount: number; pendingOrderCount: number };
  positions: PositionItem[];
  pendingOrders: PendingOrderItem[];
}

export interface UserItem {
  id: string;
  membershipId: string;
  name: string;
  email: string;
  role: Role;
  isActive: boolean;
  createdAt: string | null;
  permissionCount: number;
  isSelf: boolean;
}

export interface PermissionDetail {
  user: { id: string; name: string; email: string; isActive: boolean };
  role: Role;
  accounts: Array<{
    id: string;
    login: string;
    broker: string;
    server: string;
    currency: string;
    vpsName: string | null;
    grantedCapabilities: Capability[];
    effectiveCapabilities: Capability[];
  }>;
}

export interface AuditItem {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  metadata: unknown;
  actor: { name: string; email: string } | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string | null;
}

export interface TeamSettings {
  vpsOnlineThresholdSeconds: number;
  vpsDelayedThresholdSeconds: number;
  agentHeartbeatIntervalSeconds: number;
  botHeartbeatIntervalSeconds: number;
  telemetryRetentionDays: number;
  agentLogRetentionDays: number;
}

export interface RealtimeToken {
  token: string;
  expiresInSeconds: number;
  gatewayUrl: string;
}

export interface EnrollmentToken {
  token: string;
  expiresAt: string;
  vpsId: string;
  vpsName: string;
  note: string;
}
