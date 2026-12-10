import { createHash, timingSafeEqual } from "node:crypto";
import type { Server } from "node:http";
import express, { type NextFunction, type Request, type Response } from "express";
import { z, ZodError } from "zod";
import {
  eaCommandResultSchema,
  eaHeartbeatSchema,
  eaRegistrationSchema,
  type CommandMessage,
} from "@mt5/protocol";
import type { AgentRuntimeConfig } from "./config.js";
import { makeEvent } from "./events.js";
import type { GatewayClient } from "./gateway-client.js";
import { logger } from "./logger.js";
import { ResultQueue } from "./results.js";
import {
  applyAck,
  completeCommand,
  getChannel,
  registerChannel,
  takeCommands,
  touchHeartbeat,
} from "./runtime.js";
import { AGENT_VERSION, LOCAL_API_PREFIX } from "./version.js";

export interface LocalServerDeps {
  config: AgentRuntimeConfig;
  gateway: GatewayClient;
  results: ResultQueue;
}

const pollQuerySchema = z.object({ eaInstanceId: z.string().min(1).max(128) }).strict();

function sha256(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function safeTokenEqual(provided: string, expected: string): boolean {
  return timingSafeEqual(sha256(provided), sha256(expected));
}

function isLoopback(address: string | undefined): boolean {
  if (!address) return false;
  return (
    address === "127.0.0.1" ||
    address === "::1" ||
    address === "::ffff:127.0.0.1" ||
    address.startsWith("127.")
  );
}

function asyncHandler(
  handler: (request: Request, response: Response) => Promise<void>,
): (request: Request, response: Response, next: NextFunction) => void {
  return (request, response, next) => {
    handler(request, response).catch(next);
  };
}

export function startLocalServer(deps: LocalServerDeps): Promise<Server> {
  const { config, gateway, results } = deps;

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "8mb" }));

  // Hard requirement: the IPC surface is only reachable from the local host.
  app.use((request, response, next) => {
    if (!isLoopback(request.socket.remoteAddress)) {
      response.status(403).json({ error: "loopback_only" });
      return;
    }
    response.setHeader("Cache-Control", "no-store");
    next();
  });

  app.get("/health", (_request, response) => {
    response.json({
      status: "ok",
      service: "mt5-agent",
      version: AGENT_VERSION,
      gatewayConnected: gateway.connected,
      pendingResults: results.size(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use(`${LOCAL_API_PREFIX}`, (request, response, next) => {
    const token = request.header("x-agent-token");
    if (typeof token !== "string" || !safeTokenEqual(token, config.local.token)) {
      logger.warn("local_auth_failed", { path: request.path, ip: request.socket.remoteAddress });
      response.status(401).json({ error: "unauthorized" });
      return;
    }
    next();
  });

  async function takeAndAcknowledge(eaInstanceId: string): Promise<CommandMessage[]> {
    const commands = takeCommands(eaInstanceId);
    // Confirm to the gateway that the EA is taking these commands (phase EA)
    // BEFORE handing them over, so the web UI shows EXECUTING as soon as the
    // EA starts working — ack first, execution right behind it.
    await Promise.all(
      commands.map((command) =>
        gateway.sendEvent(
          makeEvent(config.agentId, "COMMAND_ACK", {
            commandId: command.commandId,
            phase: "EA",
            receivedAt: new Date().toISOString(),
          }),
          2_000,
        ),
      ),
    );
    return commands;
  }

  async function sendPollPayload(response: Response, eaInstanceId: string): Promise<void> {
    const channel = getChannel(eaInstanceId);
    if (!channel) {
      response.status(409).json({ error: "REGISTER_REQUIRED" });
      return;
    }
    response.json({
      ok: true,
      serverTime: new Date().toISOString(),
      desiredState: channel.desiredState,
      configVersion: channel.configVersion,
      runtimeConfig: channel.runtimeConfig,
      tradingMode: channel.tradingMode,
      commands: await takeAndAcknowledge(eaInstanceId),
    });
  }

  app.post(
    `${LOCAL_API_PREFIX}/ea/register`,
    asyncHandler(async (request, response) => {
      const registration = eaRegistrationSchema.parse(request.body);

      const event = makeEvent(config.agentId, "BOT_REGISTER", {
        bot: {
          botKey: registration.botKey,
          eaInstanceId: registration.eaInstanceId,
          terminalKey: registration.terminalKey,
          accountLogin: registration.account.login,
          accountServer: registration.account.server,
          magicNumber: registration.magicNumber,
          symbol: registration.symbol,
          eaVersion: registration.eaVersion,
        },
        account: registration.account,
      });

      const ack = await gateway.sendEvent(event);
      if (!ack) {
        response.status(503).json({ error: "GATEWAY_UNAVAILABLE" });
        return;
      }
      if (!ack.ok) {
        logger.warn("ea_registration_rejected", { reason: ack.error });
        response.status(409).json({ error: ack.error ?? "REGISTRATION_REJECTED" });
        return;
      }

      const channel = registerChannel(registration, ack);
      if (!channel) {
        response.status(500).json({ error: "AGENT_STATE_ERROR" });
        return;
      }

      void gateway.sendEvent(
        makeEvent(config.agentId, "TERMINAL_STATUS", {
          terminalKey: registration.terminalKey,
          status: "ONLINE",
          version: null,
        }),
      );

      logger.info("ea_registered", {
        eaInstanceId: registration.eaInstanceId,
        botId: channel.botId,
        symbol: registration.symbol,
      });

      response.json({
        ok: true,
        serverTime: new Date().toISOString(),
        botId: channel.botId,
        desiredState: channel.desiredState,
        configVersion: channel.configVersion,
        runtimeConfig: channel.runtimeConfig,
        tradingMode: channel.tradingMode,
        commands: await takeAndAcknowledge(registration.eaInstanceId),
      });
    }),
  );

  app.post(
    `${LOCAL_API_PREFIX}/ea/heartbeat`,
    asyncHandler(async (request, response) => {
      const heartbeat = eaHeartbeatSchema.parse(request.body);
      const channel = touchHeartbeat(heartbeat.eaInstanceId, {
        state: heartbeat.state,
        runtimeConfigVersion: heartbeat.runtimeConfigVersion,
      });
      if (!channel) {
        response.status(409).json({ error: "REGISTER_REQUIRED" });
        return;
      }

      const statusEvent = makeEvent(config.agentId, "BOT_HEARTBEAT", {
        botKey: channel.botKey,
        eaInstanceId: channel.eaInstanceId,
        terminalKey: channel.terminalKey,
        accountLogin: channel.accountLogin,
        accountServer: channel.accountServer,
        magicNumber: channel.magicNumber,
        symbol: channel.symbol,
        state: heartbeat.state,
        runtimeConfigVersion: heartbeat.runtimeConfigVersion,
        lastError: heartbeat.lastError ?? null,
        eaVersion: channel.eaVersion,
        dailyPl: heartbeat.metric?.dailyPl,
        floatingPl: heartbeat.metric?.floatingPl ?? heartbeat.account.floatingPl,
        openPositions: heartbeat.positions.length,
      });

      // Wait for the gateway ack (bounded) so desiredState/config/mode in the
      // payload below are the DB truth at this moment — not last heartbeat's
      // values. A stale STOPPED here used to undo a just-executed START (and
      // a stale RUNNING could re-arm a bot right after FORCE_STOP).
      const ack = await gateway.sendEvent(statusEvent, 2_500);
      if (ack?.ok) applyAck(channel, ack);

      // Full account snapshots are heavier; send them at a lower cadence.
      if (channel.heartbeatCount % 3 === 0) {
        void gateway.sendEvent(
          makeEvent(config.agentId, "ACCOUNT_UPDATE", {
            terminalKey: channel.terminalKey,
            account: heartbeat.account,
            positions: heartbeat.positions,
            pendingOrders: heartbeat.pendingOrders,
          }),
        );
      }

      if (heartbeat.closedTrades && heartbeat.closedTrades.length > 0) {
        void gateway.sendEvent(
          makeEvent(config.agentId, "TRADE_UPDATE", {
            accountLogin: channel.accountLogin,
            accountServer: channel.accountServer,
            trades: heartbeat.closedTrades,
          }),
        );
      }

      await sendPollPayload(response, heartbeat.eaInstanceId);
    }),
  );

  app.get(
    `${LOCAL_API_PREFIX}/ea/poll`,
    asyncHandler(async (request, response) => {
      const parsed = pollQuerySchema.safeParse(request.query);
      if (!parsed.success) {
        response.status(400).json({ error: "INVALID_QUERY" });
        return;
      }
      await sendPollPayload(response, parsed.data.eaInstanceId);
    }),
  );

  // The EA polls via POST (same transport as heartbeat/result). Lightweight:
  // no snapshot, no heartbeat side effects — just commands + last known state.
  app.post(
    `${LOCAL_API_PREFIX}/ea/poll`,
    asyncHandler(async (request, response) => {
      const parsed = pollQuerySchema.safeParse(request.body);
      if (!parsed.success) {
        response.status(400).json({ error: "INVALID_QUERY" });
        return;
      }
      await sendPollPayload(response, parsed.data.eaInstanceId);
    }),
  );

  app.post(
    `${LOCAL_API_PREFIX}/ea/command-result`,
    asyncHandler(async (request, response) => {
      const result = eaCommandResultSchema.parse(request.body);
      if (!getChannel(result.eaInstanceId)) {
        response.status(409).json({ error: "REGISTER_REQUIRED" });
        return;
      }

      const event = makeEvent(config.agentId, "COMMAND_RESULT", {
        commandId: result.commandId,
        status: result.status,
        executedAt: new Date().toISOString(),
        detail: result.detail,
        errorCode: result.errorCode,
        errorMessage: result.errorMessage,
        remainingPositions: result.remainingPositions,
        remainingPendingOrders: result.remainingPendingOrders,
      });

      completeCommand(result.eaInstanceId, result.commandId);
      results.add(event);
      // Execution already happened in the EA; flush the result to the gateway
      // now (bounded) so the DB desired-state/mode update lands before the EA
      // moves on. The event stays in the durable queue if the gateway is
      // unreachable, and the 202 below only means "accepted durably".
      await results.flush(gateway, 2_500);
      logger.info("command_result_accepted", {
        commandId: result.commandId,
        status: result.status,
      });
      response.status(202).json({ accepted: true });
    }),
  );

  app.use((_request, response) => {
    response.status(404).json({ error: "not_found" });
  });

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (error instanceof ZodError) {
      response.status(400).json({
        error: "INVALID_PAYLOAD",
        issues: error.issues.slice(0, 10).map((issue) => `${issue.path.join(".")}: ${issue.message}`),
      });
      return;
    }
    const isTooLarge =
      typeof error === "object" &&
      error !== null &&
      "type" in error &&
      (error as { type?: string }).type === "entity.too.large";
    if (isTooLarge) {
      response.status(413).json({ error: "PAYLOAD_TOO_LARGE" });
      return;
    }
    logger.error("local_request_failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    response.status(500).json({ error: "INTERNAL_ERROR" });
  });

  return new Promise((resolve, reject) => {
    const server = app.listen(config.local.port, "127.0.0.1", () => {
      logger.info("local_api_listening", {
        port: config.local.port,
        host: "127.0.0.1",
      });
      resolve(server);
    });
    server.on("error", reject);
  });
}
