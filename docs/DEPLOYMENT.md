# Deployment

## 1. Local development

```bash
pnpm docker:up      # or: docker compose up -d postgres
pnpm db:migrate
pnpm db:seed
pnpm dev             # web :3000 + gateway :4001
pnpm smoke
```

## 2. Production topology (target)

```
Browser ──HTTPS──▶ Next.js (web) ──REST──▶ Postgres
Browser ──WSS──▶ Gateway (:4001) ──Socket──▶ Agent (Windows VPS)
Agent ──HTTP(loopback)──▶ MQL5 EA (local MT5 terminal)
```

## 3. Web deployment

- Build: `pnpm --filter @mt5/web build` (Next.js standalone output configured).
  The build runs `prisma generate` first, and the root `postinstall` also does,
  so a cached `node_modules` can never leave a stale Prisma client.
- Deploy: `prisma migrate deploy` must run before/with the new release.
- Env: all vars from `.env.example`, with production values
  (`COOKIE_SECURE=true`, real `AUTH_SECRET`, `REALTIME_JWT_SECRET`,
  `INTERNAL_API_SECRET`).
- Run behind reverse proxy with TLS; keep gateway URL in `NEXT_PUBLIC_GATEWAY_URL`.

## 4. Gateway deployment

- Build: `pnpm --filter @mt5/gateway build` (tsup → `dist/index.js`).
- Env: `GATEWAY_PORT`, `GATEWAY_INTERNAL_URL`, `GATEWAY_CORS_ORIGIN`,
  `INTERNAL_API_SECRET`, DB vars.
- Start: `pnpm --filter @mt5/gateway start` or run as a service.

## 5. Windows agent deployment (VPS)

1. Build agent: `pnpm --filter @mt5/agent build` → dist.
2. Copy dist + runtime data dir to VPS.
3. Create WinSW service (`deploy/windows/agent/winsw.conf`):
   - binary: `mt5-agent.exe` (or wrapper exe)
   - args: `run`
   - env: `AGENT_DATA_DIR`, `AGENT_CONFIG_PATH` as needed.
4. Agent `init`: `mt5-agent init --gateway http://<gateway-host>:4001 --app <web-url> --data-dir <dir> --local-port 47831`.
5. Agent `enroll`: `mt5-agent enroll --token <token> --app <web-url> --data-dir <dir>`.
6. Put local token + bot key into EA inputs (versioned runtime config).

## 6. PostgreSQL

- Production: managed Postgres (or self-hosted) with the two migrations applied.
- Backups: routine snapshots of schema + data; retention of audit logs 365 days.

## 7. Environment summary

| Variable | Service | Notes |
| --- | --- | --- |
| `DATABASE_URL` | web, gateway, agent (shared) | |
| `DATABASE_URL_TEST` | tests | disposable DB |
| `AUTH_SECRET` | web | session HMAC |
| `REALTIME_JWT_SECRET` | web + gateway | browser realtime JWT |
| `INTERNAL_API_SECRET` | gateway | internal wake/settings calls |
| `GATEWAY_PORT` | gateway | 4001 |
| `GATEWAY_CORS_ORIGIN` | gateway | browser origin |
| `NEXT_PUBLIC_GATEWAY_URL` | web | browser → gateway |
| `SESSION_TTL_HOURS` | web | |
| `AGENT_LOCAL_PORT` / `AGENT_LOCAL_TOKEN` / `AGENT_DATA_DIR` / `AGENT_CREDENTIALS_FILE` | agent | |

Full template: `.env.example`. Secrets: `pnpm --filter ... generate-dev-env`? Use
`node scripts/generate-dev-env.mjs --force` (repo root) for dev secrets.
