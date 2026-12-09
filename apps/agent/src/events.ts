import { randomUUID } from "node:crypto";
import { PROTOCOL_VERSION, type AgentEvent } from "@mt5/protocol";

/**
 * Builds a protocol event with a stable unique id. Event ids are the gateway's
 * deduplication key, so retries of the same logical event must reuse the id.
 */
export function makeEvent<T extends AgentEvent["eventType"]>(
  sourceId: string,
  eventType: T,
  payload: Extract<AgentEvent, { eventType: T }>["payload"],
): Extract<AgentEvent, { eventType: T }> {
  return {
    eventId: randomUUID(),
    timestamp: new Date().toISOString(),
    schemaVersion: PROTOCOL_VERSION,
    sourceId,
    eventType,
    payload,
  } as Extract<AgentEvent, { eventType: T }>;
}
