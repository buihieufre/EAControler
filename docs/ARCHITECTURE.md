# Architecture

## 1. High-level components

```
┌─────────────┐   HTTPS REST    ┌─────────────┐   SQL    ┌──────────┐
│  Browser    │ ──────────────▶ │ Next.js web │ ───────▶ │ Postgres │
│ (operator)  │                 │ (App Router)│           │          │
└──────┬──────┘                 └──────┬──────┘           └──────────┘
       │ realtime REST                          │ Socket.IO /agent      ▲
       │ token + WS                             │                     │
       ▼                                        │                     │
┌─────────────┐   Socket.IO    ┌─────────────┐                 │ EA
│ Gateway     │ ◀───────────── │ Agent       │ ◀────────────┘
│ :4001       │   events/acks │ :47831 IPC  │  local HTTP → MT5
└──────┬──────┘                └──────┬──────┘
       │                                │
       └────────── outbox ────────────┘
```

Detailed flow:

1. Browser calls Next.js REST (`/api/v1/*`) for data and mutations.
2. Mutations write Prisma records + `OutboxEvent` transactionally.
3. Gateway polls outbox every 500 ms and emits `server:command.dispatch` to the
   agent socket on the `/agent` namespace.
4. Agent delivers commands over its local loopback HTTP API
   (`POST /api/v1/ea/poll`, `POST /api/v1/ea/command-result`, …) to the MQL5 EA.
5. EA executes the command and posts results; agent persists events in
   `ProcessedEvent` (dedup) and flushes `COMMAND_RESULT` back to gateway.
6. Gateway updates command state machine and emits `browser:event` notifications.
7. Browser invalidates TanStack Query keys → refetch authoritative state.

## 2. Runtime topology

| Component | Dev | Production |
| --- | --- | --- |
| Next.js web | `localhost:3000` | same (standalone output recommended) |
| Gateway | `localhost:4001` | same |
| Agent local IPC | `127.0.0.1:47831` | same on target VPS |
| PostgreSQL | `localhost:5433` (compose) | managed / self-hosted |

Browser never talks to the agent or EA. Agent never calls public backend beyond
gateway. EA only talks to `127.0.0.1:<AGENT_LOCAL_PORT>` with the local token.

## 3. Trust boundaries

```
Browser (untrusted) ──▶ Next.js API (auth/CSRF/RBAC) ──▶ Postgres (source of truth)
Browser (untrusted) ──▶ Gateway (JWT + membership re-check) ──▶ Postgres
Agent (semi-trusted, DPAPI + token) ──▶ Gateway ──▶ Postgres
EA (trusted local) ──▶ Agent local IPC (loopback + token) ──▶ Agent
```

## 4. Key modules

- `apps/web/src/modules/*` — REST business logic (auth, bots, commands,
  configuration, accounts, vps, terminals, users, permissions, audit, settings,
  dashboard, trades, positions, telemetry).
- `apps/web/src/app/api/v1/*` — Next.js route handlers.
- `apps/gateway/src/*` — Socket.IO server, dispatcher, sweeper, event processor,
  notifications, auth, state.
- `apps/agent/src/*` — Windows service agent, DPAPI, IPC server, gateway client,
  enrollment, CLI.
- `packages/protocol` — Zod schemas + constants shared by all four runtimes.
- `packages/validation` — REST request validation schemas.
- `packages/shared-types` — RBAC domain helpers (pure).
- `packages/config` — env schemas.

## 5. Failure handling

- Gateway outbox retry while agent disconnected / ack timeout → in-flight
  commands replayed via `server:command.sync` on reconnect.
- Command TTL 2 min → sweeper marks `EXPIRED`.
- Close verification mismatch → command `FAILED` with typed error code.
- Browser session expiry → gateway disconnects and emits `SESSION_EXPIRED`.
