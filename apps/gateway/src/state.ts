import type { Namespace, Socket } from "socket.io";
import type {
  AgentToServerEvents,
  BrowserToServerEvents,
  ServerToAgentEvents,
  ServerToBrowserEvents,
  SocketData,
} from "./types.js";

export type AgentSocket = Socket<
  AgentToServerEvents,
  ServerToAgentEvents,
  Record<string, never>,
  SocketData
>;

export type BrowserSocket = Socket<
  BrowserToServerEvents,
  ServerToBrowserEvents,
  Record<string, never>,
  SocketData
>;

export type AgentNamespace = Namespace<
  AgentToServerEvents,
  ServerToAgentEvents,
  Record<string, never>,
  SocketData
>;

export type BrowserNamespace = Namespace<
  BrowserToServerEvents,
  ServerToBrowserEvents,
  Record<string, never>,
  SocketData
>;

let agentNsp: AgentNamespace | null = null;
let browserNsp: BrowserNamespace | null = null;

const agentSocketsByVps = new Map<string, AgentSocket>();

export function setNamespaces(agent: AgentNamespace, browser: BrowserNamespace): void {
  agentNsp = agent;
  browserNsp = browser;
}

export function getAgentNamespace(): AgentNamespace {
  if (!agentNsp) throw new Error("Agent namespace is not initialized");
  return agentNsp;
}

export function getBrowserNamespace(): BrowserNamespace {
  if (!browserNsp) throw new Error("Browser namespace is not initialized");
  return browserNsp;
}

export function registerAgentSocket(vpsId: string, socket: AgentSocket): void {
  const existing = agentSocketsByVps.get(vpsId);
  if (existing && existing.id !== socket.id) {
    // A reconnect replaced the previous socket. The old socket is closed so
    // stale listeners cannot keep receiving commands.
    existing.disconnect(true);
  }
  agentSocketsByVps.set(vpsId, socket);
}

export function unregisterAgentSocket(vpsId: string, socket: AgentSocket): void {
  const current = agentSocketsByVps.get(vpsId);
  if (current?.id === socket.id) agentSocketsByVps.delete(vpsId);
}

export function getAgentSocket(vpsId: string): AgentSocket | undefined {
  return agentSocketsByVps.get(vpsId);
}

export function connectedAgentCount(): number {
  return agentSocketsByVps.size;
}
