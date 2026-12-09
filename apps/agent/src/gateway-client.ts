import { io, type Socket } from "socket.io-client";
import {
  commandMessageSchema,
  type AgentAck,
  type AgentEvent,
  type CommandMessage,
} from "@mt5/protocol";
import { logger } from "./logger.js";

export interface HelloPayload {
  serverTime: string;
  protocolVersion: number;
  heartbeatIntervalSeconds: number;
}

export interface GatewayClientOptions {
  gatewayUrl: string;
  agentId: string;
  token: string;
  onCommand: (command: CommandMessage) => void;
  onConnected: () => void;
  onDisconnected: (reason: string) => void;
  onHello: (payload: HelloPayload) => void;
}

export class GatewayClient {
  private socket: Socket | null = null;
  private readonly options: GatewayClientOptions;
  connected = false;
  heartbeatIntervalSeconds = 10;

  constructor(options: GatewayClientOptions) {
    this.options = options;
  }

  start(): void {
    if (this.socket) return;
    const base = this.options.gatewayUrl.replace(/\/+$/, "");
    const socket = io(`${base}/agent`, {
      auth: {
        agentId: this.options.agentId,
        token: this.options.token,
      },
      transports: ["websocket"],
      reconnection: true,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 30_000,
      randomizationFactor: 0.4,
      timeout: 10_000,
    });
    this.socket = socket;

    socket.on("connect", () => {
      this.connected = true;
      logger.info("gateway_connected", { gatewayUrl: base, socketId: socket.id });
      this.options.onConnected();
    });

    socket.on("disconnect", (reason) => {
      this.connected = false;
      logger.warn("gateway_disconnected", { reason });
      this.options.onDisconnected(reason);
    });

    socket.on("connect_error", (error) => {
      this.connected = false;
      logger.warn("gateway_connect_error", { error: error.message });
    });

    socket.on("server:hello", (payload: HelloPayload) => {
      if (typeof payload?.heartbeatIntervalSeconds === "number") {
        this.heartbeatIntervalSeconds = Math.max(5, Math.min(300, payload.heartbeatIntervalSeconds));
      }
      logger.info("gateway_hello", {
        protocolVersion: payload?.protocolVersion,
        heartbeatIntervalSeconds: this.heartbeatIntervalSeconds,
      });
      this.options.onHello(payload);
    });

    socket.on(
      "server:command.dispatch",
      (raw: unknown, ack?: (response: { received: boolean; error?: string }) => void) => {
        const parsed = commandMessageSchema.safeParse(raw);
        if (!parsed.success) {
          ack?.({ received: false, error: "INVALID_COMMAND" });
          logger.warn("command_rejected_invalid");
          return;
        }
        ack?.({ received: true });
        this.options.onCommand(parsed.data);
      },
    );

    socket.on(
      "server:command.sync",
      (payload: { commands?: unknown[] }, ack?: (response: { received: boolean }) => void) => {
        const commands = Array.isArray(payload?.commands) ? payload.commands : [];
        let accepted = 0;
        for (const raw of commands) {
          const parsed = commandMessageSchema.safeParse(raw);
          if (!parsed.success) continue;
          this.options.onCommand(parsed.data);
          accepted += 1;
        }
        ack?.({ received: true });
        logger.info("commands_synced", { accepted, received: commands.length });
      },
    );
  }

  async sendEvent(event: AgentEvent, timeoutMs = 8_000): Promise<AgentAck | null> {
    const socket = this.socket;
    if (!socket || !socket.connected) return null;

    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve(null);
      }, timeoutMs);

      try {
        socket.emit("agent:event", event, (ack: AgentAck | undefined) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(ack ?? null);
        });
      } catch (error) {
        clearTimeout(timer);
        settled = true;
        logger.warn("event_emit_failed", {
          eventType: event.eventType,
          error: error instanceof Error ? error.message : String(error),
        });
        resolve(null);
      }
    });
  }

  stop(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.connected = false;
  }
}
