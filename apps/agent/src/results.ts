import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { AgentEvent } from "@mt5/protocol";
import type { GatewayClient } from "./gateway-client.js";
import { logger } from "./logger.js";

/**
 * Durable queue for command results. Results must survive a gateway outage:
 * the same event id is retried until the gateway acknowledges it.
 */
export class ResultQueue {
  private readonly file: string;
  private readonly items = new Map<string, AgentEvent>();
  private flushing = false;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.file = path.join(dataDir, "pending-results.json");
    this.load();
  }

  private load(): void {
    if (!existsSync(this.file)) return;
    try {
      const raw = JSON.parse(readFileSync(this.file, "utf8")) as unknown;
      if (!Array.isArray(raw)) return;
      for (const candidate of raw) {
        if (
          candidate &&
          typeof candidate === "object" &&
          typeof (candidate as { eventId?: unknown }).eventId === "string" &&
          typeof (candidate as { eventType?: unknown }).eventType === "string"
        ) {
          const event = candidate as AgentEvent;
          this.items.set(event.eventId, event);
        }
      }
    } catch (error) {
      logger.warn("result_queue_load_failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private persist(): void {
    const temp = `${this.file}.tmp`;
    try {
      writeFileSync(temp, `${JSON.stringify(Array.from(this.items.values()), null, 2)}\n`, {
        mode: 0o600,
      });
      renameSync(temp, this.file);
    } catch (error) {
      logger.warn("result_queue_persist_failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  add(event: AgentEvent): void {
    this.items.set(event.eventId, event);
    this.persist();
  }

  remove(eventId: string): void {
    if (this.items.delete(eventId)) this.persist();
  }

  size(): number {
    return this.items.size;
  }

  async flush(gateway: GatewayClient, timeoutMs = 8_000): Promise<void> {
    if (this.flushing || this.items.size === 0) return;
    if (!gateway.connected) return;
    this.flushing = true;
    try {
      for (const [eventId, event] of Array.from(this.items.entries())) {
        const ack = await gateway.sendEvent(event, timeoutMs);
        if (ack?.ok) {
          this.remove(eventId);
        } else {
          // Ordering matters: stop at the first failure and retry later.
          break;
        }
      }
    } finally {
      this.flushing = false;
    }
  }
}
