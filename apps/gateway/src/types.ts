import type { NotificationEnvelope } from "@mt5/protocol";
import type { Role } from "@mt5/shared-types";
import type { AgentAck } from "@mt5/protocol";

export type { AgentAck };

export interface AgentIdentity {
  agentId: string;
  teamId: string;
  vpsId: string;
  vpsName: string;
}

export interface BrowserIdentity {
  userId: string;
  teamId: string;
  role: Role;
  sessionId: string;
}

export interface SocketData {
  kind: "agent" | "browser";
  agent?: AgentIdentity;
  browser?: BrowserIdentity;
  rate?: { count: number; resetAt: number };
  allowedAccountIds?: string[];
  allowedVpsIds?: string[];
}

export interface SubscribeAck {
  ok: boolean;
  error?: string;
  accounts?: number;
  vps?: number;
}

export interface AgentToServerEvents {
  "agent:event": (event: unknown, ack?: (response: AgentAck) => void) => void;
}

export interface ServerToAgentEvents {
  "server:hello": (payload: {
    serverTime: string;
    protocolVersion: number;
    heartbeatIntervalSeconds: number;
  }) => void;
  "server:command.dispatch": (
    command: unknown,
    ack?: (response: { received: boolean; error?: string }) => void,
  ) => void;
  "server:command.sync": (
    payload: { commands: unknown[] },
    ack?: (response: { received: boolean }) => void,
  ) => void;
}

export interface BrowserToServerEvents {
  "browser:subscribe": (payload: unknown, ack?: (response: SubscribeAck) => void) => void;
  "browser:unsubscribe": (payload: unknown, ack?: (response: SubscribeAck) => void) => void;
}

export interface ServerToBrowserEvents {
  "browser:event": (envelope: NotificationEnvelope) => void;
}

export type ClientToServerEvents = AgentToServerEvents & BrowserToServerEvents;
export type ServerToClientEvents = ServerToAgentEvents & ServerToBrowserEvents;
