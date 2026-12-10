import "./env.js";

import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import express from "express";
import { Server } from "socket.io";
import { PROTOCOL_VERSION, browserSubscribeSchema } from "@mt5/protocol";
import { prisma, env } from "./config.js";
import { logger } from "./logger.js";
import { authenticateAgent, authenticateBrowser, sessionStillValid } from "./auth.js";
import { processAgentEvent } from "./event-processor.js";
import { pumpOutbox, syncInFlightCommands } from "./dispatcher.js";
import { startSweeper } from "./sweeper.js";
import { getTeamSettings, invalidateTeamSettings } from "./settings.js";
import {
  accountRoom,
  adminRoom,
  emitBrowserEvent,
  userRoom,
  vpsRoom,
} from "./notifications.js";
import {
  connectedAgentCount,
  registerAgentSocket,
  setNamespaces,
  unregisterAgentSocket,
  type AgentNamespace,
  type AgentSocket,
  type BrowserNamespace,
  type BrowserSocket,
} from "./state.js";
import type {
  AgentToServerEvents,
  BrowserToServerEvents,
  ServerToAgentEvents,
  ServerToBrowserEvents,
  SocketData,
} from "./types.js";

const OUTBOX_POLL_MS = 200;
const RATE_WINDOW_MS = 10_000;
const RATE_MAX_EVENTS = 500;
const BROWSER_LIVENESS_MS = 60_000;

// ─────────────────────────── HTTP (health + internal wake) ───────────────────────────

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));

app.get("/health", (_request, response) => {
  response.status(200).json({
    status: "ok",
    service: "mt5-gateway",
    protocolVersion: PROTOCOL_VERSION,
    uptimeSeconds: Math.floor(process.uptime()),
    agents: connectedAgentCount(),
    timestamp: new Date().toISOString(),
  });
});

function internalSecretValid(header: unknown): boolean {
  if (typeof header !== "string") return false;
  const provided = Buffer.from(header);
  const expected = Buffer.from(env.INTERNAL_API_SECRET);
  if (provided.length !== expected.length) return false;
  return timingSafeEqual(provided, expected);
}

app.post("/internal/wake", (request, response) => {
  if (!internalSecretValid(request.headers["x-internal-secret"])) {
    response.status(401).json({ error: "unauthorized" });
    return;
  }
  void pumpOutbox();
  response.status(202).json({ accepted: true });
});

app.post("/internal/settings-invalidate", (request, response) => {
  if (!internalSecretValid(request.headers["x-internal-secret"])) {
    response.status(401).json({ error: "unauthorized" });
    return;
  }
  const teamId = (request.body as { teamId?: unknown } | undefined)?.teamId;
  if (typeof teamId !== "string" || teamId.length === 0 || teamId.length > 128) {
    response.status(400).json({ error: "invalid_team" });
    return;
  }
  invalidateTeamSettings(teamId);
  response.status(200).json({ invalidated: true });
});

app.use((_request, response) => {
  response.status(404).json({ error: "not_found" });
});

const httpServer = createServer(app);

// ─────────────────────────── Socket.IO ───────────────────────────

const io = new Server(httpServer, {
  cors: {
    origin: env.GATEWAY_CORS_ORIGIN,
    credentials: true,
  },
  maxHttpBufferSize: 4 * 1024 * 1024,
  pingInterval: 25_000,
  pingTimeout: 20_000,
  allowRequest: (request, callback) => {
    const origin = request.headers.origin;
    // Non-browser clients (the Windows agent) do not send Origin.
    if (!origin || origin === env.GATEWAY_CORS_ORIGIN) {
      callback(null, true);
      return;
    }
    callback("origin_not_allowed", false);
  },
});

const agentNsp = io.of("/agent") as unknown as AgentNamespace;
const browserNsp = io.of("/browser") as unknown as BrowserNamespace;

setNamespaces(agentNsp, browserNsp);

function consumeEventBudget(socket: { data: SocketData }): boolean {
  const now = Date.now();
  const rate = socket.data.rate;
  if (!rate || rate.resetAt <= now) {
    socket.data.rate = { count: 1, resetAt: now + RATE_WINDOW_MS };
    return true;
  }
  rate.count += 1;
  return rate.count <= RATE_MAX_EVENTS;
}

// ── Agent namespace ──────────────────────────────────────────────

agentNsp.use(async (socket, next) => {
  try {
    const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
    const identity = await authenticateAgent(auth.agentId, auth.token);
    if (!identity) {
      next(new Error("unauthorized"));
      return;
    }
    socket.data.kind = "agent";
    socket.data.agent = identity;
    next();
  } catch (error) {
    logger.error("agent_auth_failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    next(new Error("unauthorized"));
  }
});

agentNsp.on("connection", (socket: AgentSocket) => {
  const identity = socket.data.agent;
  if (!identity) {
    socket.disconnect(true);
    return;
  }

  registerAgentSocket(identity.vpsId, socket);
  const ip = socket.handshake.address ?? null;

  logger.info("agent_connected", {
    agentId: identity.agentId,
    vpsId: identity.vpsId,
    ip,
  });

  void (async () => {
    try {
      const now = new Date();
      await prisma.agent.update({
        where: { id: identity.agentId },
        data: { lastSeenAt: now, ...(ip ? { lastIp: ip } : {}) },
      });
      await prisma.vps.update({
        where: { id: identity.vpsId },
        data: { status: "ONLINE", lastSeenAt: now },
      });
      emitBrowserEvent(
        { teamId: identity.teamId, vpsId: identity.vpsId },
        "VPS_STATUS",
        { vpsId: identity.vpsId, status: "ONLINE", reason: "AGENT_CONNECTED" },
      );

      const settings = await getTeamSettings(identity.teamId);
      socket.emit("server:hello", {
        serverTime: new Date().toISOString(),
        protocolVersion: PROTOCOL_VERSION,
        heartbeatIntervalSeconds: settings.agentHeartbeatIntervalSeconds,
      });

      await syncInFlightCommands(identity.vpsId, socket);
      void pumpOutbox();
    } catch (error) {
      logger.error("agent_connect_setup_failed", {
        agentId: identity.agentId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  })();

  socket.on("agent:event", (event, ack) => {
    if (!consumeEventBudget(socket)) {
      ack?.({ ok: false, error: "RATE_LIMITED" });
      logger.warn("agent_rate_limited", { agentId: identity.agentId });
      socket.disconnect(true);
      return;
    }

    void processAgentEvent(identity, event, ip)
      .then((result) => {
        ack?.(result);
      })
      .catch((error) => {
        logger.error("agent_event_unhandled", {
          agentId: identity.agentId,
          error: error instanceof Error ? error.message : String(error),
        });
        ack?.({ ok: false, error: "INTERNAL_ERROR" });
      });
  });

  socket.on("disconnect", (reason) => {
    unregisterAgentSocket(identity.vpsId, socket);
    logger.info("agent_disconnected", {
      agentId: identity.agentId,
      vpsId: identity.vpsId,
      reason,
    });
  });
});

// ── Browser namespace ────────────────────────────────────────────

async function authorizedAccountIds(
  userId: string,
  teamId: string,
  role: string,
): Promise<string[]> {
  if (role === "ADMIN") {
    const all = await prisma.tradingAccount.findMany({
      where: { teamId, deletedAt: null },
      select: { id: true },
      take: 5_000,
    });
    return all.map((row) => row.id);
  }
  const permissions = await prisma.accountPermission.findMany({
    where: {
      userId,
      teamId,
      account: { deletedAt: null },
    },
    select: { accountId: true },
    take: 5_000,
  });
  return permissions.map((row) => row.accountId);
}

async function authorizedVpsIds(teamId: string, accountIds: string[]): Promise<string[]> {
  if (accountIds.length === 0) return [];
  const [terminals, bots] = await Promise.all([
    prisma.terminal.findMany({
      where: { teamId, currentAccountId: { in: accountIds } },
      select: { vpsId: true },
      take: 5_000,
    }),
    prisma.bot.findMany({
      where: { teamId, accountId: { in: accountIds }, deletedAt: null },
      select: { terminal: { select: { vpsId: true } } },
      take: 5_000,
    }),
  ]);
  return Array.from(
    new Set([
      ...terminals.map((terminal) => terminal.vpsId),
      ...bots.map((bot) => bot.terminal.vpsId),
    ]),
  );
}

async function joinAuthorizedRooms(socket: BrowserSocket, accountIds: string[], vpsIds: string[]): Promise<void> {
  const teamId = socket.data.browser?.teamId;
  if (!teamId) return;
  for (const accountId of accountIds) {
    await socket.join(accountRoom(teamId, accountId));
  }
  for (const vpsId of vpsIds) {
    await socket.join(vpsRoom(teamId, vpsId));
  }
}

browserNsp.use(async (socket, next) => {
  try {
    const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
    const identity = await authenticateBrowser(auth.token);
    if (!identity) {
      next(new Error("unauthorized"));
      return;
    }
    socket.data.kind = "browser";
    socket.data.browser = identity;
    next();
  } catch (error) {
    logger.error("browser_auth_failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    next(new Error("unauthorized"));
  }
});

browserNsp.on("connection", (socket: BrowserSocket) => {
  const identity = socket.data.browser;
  if (!identity) {
    socket.disconnect(true);
    return;
  }

  void (async () => {
    try {
      socket.join(userRoom(identity.userId));
      if (identity.role === "ADMIN") {
        await socket.join(adminRoom(identity.teamId));
      }
      const accounts = await authorizedAccountIds(
        identity.userId,
        identity.teamId,
        identity.role,
      );
      const vpsIds = await authorizedVpsIds(identity.teamId, accounts);
      socket.data.allowedAccountIds = accounts;
      socket.data.allowedVpsIds = vpsIds;
      await joinAuthorizedRooms(socket, accounts, vpsIds);
      logger.info("browser_connected", {
        userId: identity.userId,
        role: identity.role,
        accounts: accounts.length,
      });
    } catch (error) {
      logger.error("browser_connect_setup_failed", {
        userId: identity.userId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  })();

  socket.on("browser:subscribe", (payload, ack) => {
    void (async () => {
      const parsed = browserSubscribeSchema.safeParse(payload ?? {});
      if (!parsed.success) {
        ack?.({ ok: false, error: "INVALID_SUBSCRIPTION" });
        return;
      }
      const allowed = socket.data.allowedAccountIds ?? [];
      const requested = parsed.data.accountIds;
      if (requested && requested.some((id) => !allowed.includes(id))) {
        ack?.({ ok: false, error: "FORBIDDEN_ACCOUNT" });
        return;
      }
      const accounts = requested ?? allowed;
      const vpsIds = await authorizedVpsIds(identity.teamId, accounts);
      await joinAuthorizedRooms(socket, accounts, vpsIds);
      ack?.({ ok: true, accounts: accounts.length, vps: vpsIds.length });
    })().catch(() => {
      ack?.({ ok: false, error: "SUBSCRIBE_FAILED" });
    });
  });

  socket.on("browser:unsubscribe", (payload, ack) => {
    void (async () => {
      const parsed = browserSubscribeSchema.safeParse(payload ?? {});
      if (!parsed.success) {
        ack?.({ ok: false, error: "INVALID_SUBSCRIPTION" });
        return;
      }
      const accounts = parsed.data.accountIds ?? [];
      for (const accountId of accounts) {
        await socket.leave(accountRoom(identity.teamId, accountId));
      }
      ack?.({ ok: true, accounts: accounts.length });
    })().catch(() => {
      ack?.({ ok: false, error: "UNSUBSCRIBE_FAILED" });
    });
  });

  const liveness = setInterval(() => {
    void sessionStillValid(identity)
      .then((valid) => {
        if (!valid) {
          emitBrowserEvent(
            { teamId: identity.teamId },
            "SESSION_EXPIRED",
            { userId: identity.userId },
          );
          socket.disconnect(true);
        }
      })
      .catch(() => undefined);
  }, BROWSER_LIVENESS_MS);
  liveness.unref?.();

  socket.on("disconnect", () => {
    clearInterval(liveness);
  });
});

// ─────────────────────────── Bootstrap ───────────────────────────

const outboxTimer = setInterval(() => {
  void pumpOutbox();
}, OUTBOX_POLL_MS);
outboxTimer.unref?.();

const stopSweeper = startSweeper();

httpServer.listen(env.GATEWAY_PORT, () => {
  logger.info("gateway_listening", {
    port: env.GATEWAY_PORT,
    corsOrigin: env.GATEWAY_CORS_ORIGIN,
  });
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("gateway_shutting_down", { signal });
  clearInterval(outboxTimer);
  stopSweeper();
  io.close();
  httpServer.close();
  await prisma.$disconnect().catch(() => undefined);
  process.exit(0);
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => {
  logger.error("unhandled_rejection", {
    error: reason instanceof Error ? reason.message : String(reason),
  });
});
