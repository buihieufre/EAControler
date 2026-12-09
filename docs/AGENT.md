# Windows Bridge Agent

The agent (`apps/agent`) runs as a Windows service on the trading VPS. It is the
only component allowed to talk to the local MT5 EA.

## 1. Deployment model

- **WinSW** wrapper (`.wsx` / service config) around the compiled agent binary.
- Data dir: `C:\ProgramData\MT5PlatformAgent` (or `AGENT_DATA_DIR`).
- Credentials: `AGENT_CREDENTIALS_FILE` under DPAPI protection
  (`C:\Users\<user>\AppData\Local\...` scope by default, or ProgramData).
- Local IPC port: `AGENT_LOCAL_PORT` (default `47831`), token
  (`AGENT_LOCAL_TOKEN`, min 32 chars) — random per install.
- Agent config JSON: gateway URL, app URL, data dir, local port/token,
  configured terminals, scan roots, heartbeat/terminal-discovery intervals.

## 2. Local HTTP IPC (loopback only)

All routes are bound to `127.0.0.1` and token gated via `x-agent-token`
(SHA-256 timing-safe comparison).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | agent liveness, gateway connection, pending results |
| POST | `/api/v1/ea/register` | register EA instance (botKey, eaInstanceId, terminalKey, account, magic, symbol) |
| POST | `/api/v1/ea/heartbeat` | heartbeat with EA state + account metrics + positions/pending orders |
| GET | `/api/v1/ea/poll?eaInstanceId=...` | poll inbound commands for an EA instance, ack them |
| POST | `/api/v1/ea/command-result` | submit EA command result (COMPLETED/FAILED + verification) |

Loopback enforcement rejects any non-loopback peer with `403 loopback_only`.

## 3. Agent ↔ Gateway protocol

Namespaces:

- `/agent` — agent connects with `auth: { agentId, token }` (enrollment token
  exchange → DPAPI-stored agent credentials).
- `/browser` — browser connects with short-lived JWT.

Agent→gateway: `agent:event` (`AGENT_HEARTBEAT`, `TERMINAL_DISCOVERED`,
`TERMINAL_STATUS`, `ACCOUNT_UPDATE`, `BOT_REGISTER`, `BOT_STATUS`, `BOT_HEARTBEAT`,
`TRADE_UPDATE`, `COMMAND_ACK`, `COMMAND_RESULT`, `ERROR_EVENT`, `AGENT_LOG`).

Gateway→agent: `server:hello`, `server:command.dispatch`, `server:command.sync`.

## 4. Security properties

- Credentials encrypted with Windows DPAPI; no plaintext secrets on disk.
- Local API only loopback; no arbitrary process execution (no shell).
- Command dedup in local queue; events deduped via `ProcessedEvent.eventId`
  (same transaction as state update).
- Reconnect with backoff; in-flight commands replayed on reconnect.

## 5. Operations

- `pnpm dev:agent` (dev, `-- --console`), `pnpm --filter @mt5/agent build`,
  `pnpm --filter @mt5/agent typecheck`.
- CLI: `mt5-agent init --gateway <url>`, `mt5-agent enroll --token ...`.
