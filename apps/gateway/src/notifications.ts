import { randomUUID } from "node:crypto";
import { PROTOCOL_VERSION, type NotificationEnvelope } from "@mt5/protocol";
import { getBrowserNamespace } from "./state.js";
import { logger } from "./logger.js";

export function adminRoom(teamId: string): string {
  return `team:${teamId}:admin`;
}

export function accountRoom(teamId: string, accountId: string): string {
  return `team:${teamId}:account:${accountId}`;
}

export function vpsRoom(teamId: string, vpsId: string): string {
  return `team:${teamId}:vps:${vpsId}`;
}

export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export interface BrowserEventTarget {
  teamId: string;
  accountId?: string | null;
  vpsId?: string | null;
}

/**
 * Realtime events are notifications only. The browser always refetches the
 * authoritative state from PostgreSQL after receiving one.
 */
export function emitBrowserEvent(
  target: BrowserEventTarget,
  eventType: string,
  payload: Record<string, unknown>,
): void {
  const envelope: NotificationEnvelope = {
    eventId: randomUUID(),
    timestamp: new Date().toISOString(),
    schemaVersion: PROTOCOL_VERSION,
    sourceId: "gateway",
    eventType,
    payload,
  };
  try {
    const namespace = getBrowserNamespace();
    let emitter = namespace.to(adminRoom(target.teamId));
    if (target.vpsId) emitter = emitter.to(vpsRoom(target.teamId, target.vpsId));
    if (target.accountId) emitter = emitter.to(accountRoom(target.teamId, target.accountId));
    emitter.emit("browser:event", envelope);
  } catch (error) {
    logger.warn("browser_event_dropped", {
      eventType,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
