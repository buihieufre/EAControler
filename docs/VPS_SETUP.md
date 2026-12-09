# VPS Setup Guide

Step-by-step setup of the MT5 Bot Management Platform on a VPS.

## 1. Architecture recap (what talks to what)

```
Browser (user machine) --WSS--> Gateway (:4001) --WS--> Agent (Windows VPS)
                                      |                    |
                                      +--> Postgres (:5433 or managed)
                                      +--> Web API via Next.js (:3000)
Agent --HTTP loopback (127.0.0.1:47831)--> MQL5 EA (local MT5 terminal)
```

## 2. VPS roles

| Component | Host | Notes |
| --- | --- | --- |
| Web (Next.js) | VPS / any host | Public origin `https://mt5.example.com` |
| Gateway (Socket.IO) | VPS / any host | Public origin `wss://mt5-gw.example.com` |
| PostgreSQL | managed or same host | |
| Agent (Windows) | **Windows VPS** | MT5 terminal, outbound WSS to gateway |

## 2.1. Specific VPS (103.180.135.138)

For the VPS at `103.180.135.138`:

- Agent → Gateway: `ws://103.180.135.138:4001/agent` (hoặc `wss://` nếu có TLS termination ở host này).
- Firewall: chỉ cần cho VPS **outbound** tới gateway (cổng 4001 hoặc 443). Loopback IPC không qua firewall.
- Gateway phải lắng nghe trên interface reachable từ VPS (0.0.0.0 hoặc IP public).

## 3. Web + Gateway deployment (Linux VPS example)

1. Build:

   ```bash
   pnpm --filter @mt5/web build
   pnpm --filter @mt5/gateway build
   ```

2. Copy `.next/standalone`-style deployment (or run via `next start`) + gateway `dist/`.

3. Set env (production):

   ```env
   APP_URL="https://mt5.example.com"
   DATABASE_URL="postgresql://.../mt5_platform"
   AUTH_SECRET="<64+ chars>"
   REALTIME_JWT_SECRET="<64+ chars>"
   INTERNAL_API_SECRET="<64+ chars>"
   GATEWAY_PORT=4001
   GATEWAY_CORS_ORIGIN="https://mt5.example.com"
   NEXT_PUBLIC_GATEWAY_URL="wss://mt5-gw.example.com"
   COOKIE_SECURE="true"
   ```

4. Run gateway:

   ```bash
   pnpm --filter @mt5/gateway start
   ```

5. Reverse proxy (nginx example):

   ```nginx
   # /api and static -> Next.js :3000
   # /socket.io -> Gateway :4001 (Upgrade headers)
   ```

6. Run migrations: `pnpm db:deploy`.

7. Smoke: `pnpm smoke` with `SMOKE_BASE_URL=https://mt5.example.com`.

## 4. Windows agent VPS setup

1. Install MetaTrader 5 terminal, ensure terminal is running.
2. Copy agent build to VPS, e.g. `C:\Program Files\MT5Platform\agent`.
3. Install WinSW service (see `deploy/windows/winsw.conf`, command `run`).
4. Agent init:

   ```powershell
   mt5-agent init --gateway wss://mt5-gw.example.com --app https://mt5.example.com \
     --data-dir C:\ProgramData\MT5PlatformAgent --local-port 47831
   ```

5. Agent enroll (token from web UI → VPS):

   ```powershell
   mt5-agent enroll --token <token> --app https://mt5.example.com --data-dir C:\ProgramData\MT5PlatformAgent
   ```

6. Configure EA init-only inputs:

   - `AgentBaseUrl` = `http://127.0.0.1:47831`
   - `LocalToken` = agent local token
   - `BotKey` = bot key from web
   - `TerminalKey`, `MagicNumber`, …

7. Start service, verify: `mt5-agent status`.

## 5. Network / firewall

- VPS → gateway: outbound WSS (443).
- Browser → gateway: outbound WSS (443) via reverse proxy.
- Agent ↔ EA: loopback only (no firewall).
- Postgres: private access.

## 6. Post-setup verification

1. `GET /health` on web and gateway.
2. Browser login → realtime WS upgrade OK.
3. Agent online in web UI (VPS_STATUS / AGENT_HEARTBEAT).
4. Bot START command round-trip.

See also: `docs/DEPLOYMENT.md`, `docs/AGENT.md`, `docs/TROUBLESHOOTING.md`.
