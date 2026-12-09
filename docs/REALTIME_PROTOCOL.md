# Realtime Protocol

Socket.IO namespaces: `/agent` (agent → server) and `/browser` (browser → server).

## 1. Browser connection

1. Browser calls `POST /api/v1/realtime/token` → `{ token, expiresInSeconds, gatewayUrl }`.
2. Connects to `wss://<gateway>` /browser with `auth: { token }`.
3. Gateway verifies JWT (5 min TTL) then rechecks the session + team membership
   against PostgreSQL (`sessionStillValid`).
4. On connect the socket joins `user:{userId}`, `team:{teamId}:admin`
   (ADMIN), and account/VPS rooms derived from the caller's accessible accounts.

### Subscriptions

- Client emits `browser:subscribe` with `{ accountIds?: string[], vpsIds?: string[] }`.
- Server validates via `browserSubscribeSchema` and rejects accounts outside the
  caller's allowed set (`FORBIDDEN_ACCOUNT`).
- Server emits ack `{ ok: true, accounts, vps }`.

## 2. Event names

Gateway → browser: `VPS_STATUS`, `AGENT_HEARTBEAT`, `AGENT_REGISTER`,
`TERMINAL_DISCOVERED`, `TERMINAL_STATUS`, `ACCOUNT_UPDATE`, `BOT_REGISTER`,
`BOT_STATUS`, `BOT_HEARTBEAT`, `TELEMETRY_UPDATE`, `COMMAND_DISPATCH`,
`COMMAND_STATE`, `COMMAND_RESULT`, `TRADE_UPDATE`, `ERROR_EVENT`.

Browser → gateway: `browser:subscribe`, `browser:unsubscribe`.

Agent → gateway: `agent:event` (with event type discriminator), plus
`server:hello` (gateway → agent), `server:command.dispatch`,
`server:command.sync` (gateway → agent).

## 3. Command flow (realtime-assisted)

1. Web issues command → persisted `PENDING` + outbox event.
2. Gateway pumps outbox → agent receives `server:command.dispatch`.
3. Agent forwards to local IPC / EA; emits `COMMAND_ACK` and later
   `COMMAND_RESULT`.
4. Gateway marks command terminal state and emits `browser:event`
   (`COMMAND_STATE` / `COMMAND_RESULT`).

## 4. Liveness

- Browser session check every 60 s (`SESSION_EXPIRED` → disconnect).
- Agent heartbeat interval from team settings (default 10 s); bot heartbeat stale
  threshold configurable.
- Event rate limit: 500 events / 10 s per socket.

## 5. Protocol versioning

`PROTOCOL_VERSION = 1`, `COMMAND_SCHEMA_VERSION = 1`. Strict Zod validation.
Bump version for breaking changes; additive optional fields allowed within version.
