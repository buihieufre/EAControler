# Connectivity Detail

Detailed connection specifications between platform components.

## 1. Browser ↔ Next.js Web

| Channel | Protocol | Port | Purpose |
| --- | --- | --- | --- |
| REST | HTTPS | 3000 | Auth, data, mutations |
| Realtime | WSS | 4001 (via gateway URL) | Live events |

- Browser gets realtime token via `POST /api/v1/realtime/token`.
- Token: JWT (HS256, `REALTIME_JWT_SECRET`, TTL 5 min).
- Gateway rechecks session in Postgres on connect + every 60 s.
- Browser subscribes via `browser:subscribe` / `browser:unsubscribe`.

## 2. Next.js ↔ PostgreSQL

- Prisma client (web uses `prisma`; gateway uses its own instance).
- Source of truth; realtime events are notifications only.

## 3. Web ↔ Gateway (realtime)

- Endpoint: `ws(s)://<gateway>/browser` (Socket.IO path `/socket.io/`).
- CORS origin must equal `GATEWAY_CORS_ORIGIN`.
- Auth handshake: `auth.token` (JWT) → `authenticateBrowser`.

## 4. Gateway ↔ Agent (Windows VPS)

| Item | Detail |
| --- | --- |
| Namespace | `/agent` |
| Protocol | Socket.IO (WebSocket preferred) |
| Direction | Agent → Gateway (outbound); Gateway → Agent (dispatch) |
| Auth | `auth: { agentId, token }` |
| Agent events → gateway | `agent:event` (`AGENT_HEARTBEAT`, `TERMINAL_DISCOVERED`, `TERMINAL_STATUS`, `ACCOUNT_UPDATE`, `BOT_REGISTER`, `BOT_STATUS`, `BOT_HEARTBEAT`, `TRADE_UPDATE`, `COMMAND_ACK`, `COMMAND_RESULT`, `ERROR_EVENT`, `AGENT_LOG`) |
| Gateway → agent | `server:hello`, `server:command.dispatch`, `server:command.sync` |
| Outbound-only | Agent connects out; no inbound gateway port requirement on VPS beyond WSS |

## 5. Agent ↔ EA (local IPC)

| Item | Detail |
| --- | --- |
| Transport | HTTP (Express) on `127.0.0.1:<AGENT_LOCAL_PORT>` (default 47831) |
| Auth | `x-agent-token` (SHA-256 timing-safe) |
| Loopback guard | rejects non-loopback with `403 loopback_only` |
| Endpoints | `/health`, `/api/v1/ea/register`, `/api/v1/ea/heartbeat`, `/api/v1/ea/poll?eaInstanceId=`, `/api/v1/ea/command-result` |

## 6. End-to-end command flow

```
Web (REST) -> Postgres (PENDING + OutboxEvent)
Gateway (poll outbox 500ms) -> Agent (server:command.dispatch)
Agent -> EA (loopback poll/execute)
EA -> Agent (command-result)
Agent -> Gateway (agent:event COMMAND_RESULT)
Gateway -> Postgres (state COMPLETED/FAILED) + emit browser:event
Browser (invalidates queries, refetch)
```

## 7. Connection checklist (per environment)

- [ ] Gateway port open for browser (WSS via proxy) and agent (outbound WSS).
- [ ] Agent local port bound `127.0.0.1` only.
- [ ] Postgres reachable from web + gateway.
- [ ] Realtime JWT secret shared web ↔ gateway.
- [ ] Internal API secret set for gateway internal endpoints.

See also `docs/ARCHITECTURE.md`, `docs/REALTIME_PROTOCOL.md`, `docs/AGENT.md`, `docs/VPS_SETUP.md`.
