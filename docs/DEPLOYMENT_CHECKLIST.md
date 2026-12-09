# Deployment Checklist

Use this checklist for every deployment of the MT5 Bot Management Platform.

## Pre-deployment

- [ ] `pnpm --filter @mt5/web build` passes.
- [ ] `pnpm --filter @mt5/gateway build` passes.
- [ ] `pnpm --filter @mt5/agent build` passes.
- [ ] `pnpm --filter @mt5/web typecheck` passes.
- [ ] `pnpm --filter @mt5/gateway typecheck` passes.
- [ ] `pnpm --filter @mt5/agent typecheck` passes.
- [ ] `pnpm test` passes (unit).
- [ ] `pnpm test:integration` passes (RBAC + commands).
- [ ] `pnpm smoke` passes against staging.
- [ ] Migrations reviewed & applied to production DB (`pnpm db:deploy`).
- [ ] Secrets rotated (`AUTH_SECRET`, `REALTIME_JWT_SECRET`, `INTERNAL_API_SECRET`).
- [ ] `COOKIE_SECURE=true`, `SESSION_TTL_HOURS` appropriate.
- [ ] Backup snapshot of production DB taken.

## Web

- [ ] `NEXT_PUBLIC_GATEWAY_URL` points to reachable gateway.
- [ ] `GATEWAY_CORS_ORIGIN` allows web origin.
- [ ] Reverse proxy terminates TLS; HSTS enabled.
- [ ] Health check path `/api/v1/health` verified.

## Gateway

- [ ] `GATEWAY_PORT` reachable; firewall allows browser origin + agent IPs.
- [ ] `INTERNAL_API_SECRET` set; internal endpoints not exposed publicly.
- [ ] `x-internal-secret` header required on wake/settings-invalidate.

## Agent (Windows VPS)

- [ ] Agent service installed via WinSW, running as service.
- [ ] DPAPI credentials file present and protected.
- [ ] Local IPC port `47831` bound to `127.0.0.1` only.
- [ ] Terminal discovered / configured.
- [ ] EA compiled and inputs set (`AgentBaseUrl`, `LocalToken`, `BotKey`,
      `TerminalKey`, `MagicNumber`, …).
- [ ] Agent online in web UI.

## Post-deployment

- [ ] Login flow verified.
- [ ] Realtime connect verified (browser token + `/browser`).
- [ ] Agent heartbeat visible (`VPS_STATUS` / `AGENT_HEARTBEAT`).
- [ ] Bot start command round-trip verified (PENDING→…→COMPLETED).
- [ ] Close command verification verified.
- [ ] Audit logging verified for admin actions.

## Rollback

- [ ] Previous web/gateway/agent images retained.
- [ ] DB migration rollback plan (migrations are forward-only; restore backup).
