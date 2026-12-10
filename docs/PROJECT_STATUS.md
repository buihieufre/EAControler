# Project Status

> Last updated: 2026-12-10 (production verification)

This document is the canonical, always-honest status of the MT5 Bot Management
Platform. It is updated as part of the final delivery and must never claim
deployment, compilation or runtime success without recorded evidence.

## 1. Current state

| Area | Status | Evidence |
| --- | --- | --- |
| Monorepo scaffold (pnpm + Next 15 + Prisma + Socket.IO + agent) | ✅ Complete | `pnpm install` clean |
| Prisma schema + migrations (`init`, `bot_instance_runtime_config`, `bot_modes_and_stop_commands`) | ✅ Applied | `prisma migrate deploy` clean against `mt5_platform` / `mt5_platform_test` and production Supabase |
| Shared packages (`@mt5/protocol`, `@mt5/shared-types`, `@mt5/validation`, `@mt5/config`) | ✅ Complete | unit tests pass |
| Web app (API + pages) | ✅ Complete | typecheck + build pass |
| Gateway (Socket.IO + dispatcher + sweeper) | ✅ Complete | typecheck passes |
| Windows Agent (DPAPI, IPC, gateway client) | ✅ Complete | typecheck passes |
| MQL5 EA (`mql5/PlatformBridgeEA.mq5`) | ✅ Compiled | MetaEditor64: `BotThePincer_Platform.mq5` 0 errors / 0 warnings |
| PostgreSQL via Docker Compose | ✅ Running | `localhost:5433`, container `mt5-platform-postgres` |
| Seed script | ✅ Working | `pnpm db:seed` ok, seeded team `operations` |
| Unit tests | ✅ 41/41 passing | `pnpm test` |
| Integration tests (RBAC + commands) | ✅ 14/14 passing | `pnpm test:integration` vs `mt5_platform_test` |
| HTTP smoke script | ✅ Passing | `pnpm smoke` (login → me → dashboard → lists → bot detail → realtime token → logout) |
| Web production build | ✅ Passing | `pnpm --filter @mt5/web build` |
| Gateway dev runtime | ✅ Healthy | `GET :4001/health` → `status: ok` |
| Web runtime | ✅ Healthy | `GET :3000/api/v1/health` → `status: ok` |
| Agent runtime on real VPS | ⚠️ Agent connected | Gateway health reports `agents: 1` (2026-12-10); host/VPS identity not verified from here |
| Production web (Render) | ✅ Live | `https://eacontroler.onrender.com/api/v1/health` → `status: ok`, database `up`, gateway `up` (2026-12-10) |
| Production gateway (Render) | ✅ Live | `https://eacontroler-gateway.onrender.com/health` → `service: mt5-gateway`, `agents: 1` (2026-12-10) |
| Bot creation flow (UI + API) | ✅ Fixed in `09de77b` | Form now wires `terminalId`/`vpsId` via `setValue` (previously resolver blocked submit silently) and supports pre-creating an OFFLINE terminal by VPS + terminalKey; typecheck + 39/39 unit tests + web build pass |
| Graceful vs force stop, AUTO / HALF_MANUAL mode, profit-scoped closes | ✅ In `9042272` | `STOP` finishes the active cycle; `FORCE_STOP` closes positions + pendings immediately; `SET_MODE` switches AUTO ↔ HALF_MANUAL (one cycle per START, persisted across EA restarts via MQL5 global variable); `CLOSE_PROFITABLE` / `CLOSE_LOSING` scoped to bot magic + symbol; EA compiles 0/0 |

## 2. Phase completion

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Scaffold, DB, shared packages, env | ✅ Done |
| 2 | Web security core, auth, RBAC foundations | ✅ Done |
| 3 | REST API modules | ✅ Done |
| 4 | Gateway + realtime | ✅ Done |
| 5 | Agent + MQL5 EA | ⚠️ Code complete, EA compile + agent deploy unverified |
| 6 | UI pages | ✅ Done |
| 7 | Feature components/dialogs | ✅ Done |
| 8 | Tests, seed, smoke, docs, deployment configs | ✅ Done (this delivery) |
| 9 | Final readiness report & close-out | ✅ Done — see `docs/READINESS.md` |

## 3. Honest readiness assessment (final)

**Verified in this environment:**

- Full typecheck chain green for web, gateway and agent.
- Web production build succeeds; running server serves authenticated APIs.
- Unit + integration suites green against a migrated test database.
- Seed executes cleanly; smoke suite passes end-to-end (auth, RBAC-listed
  resources, bot detail, realtime token issuance, logout).
- Gateway and web health endpoints return `ok`.

**Not verifiable here:**

- MQL5 EA compilation (requires Windows + MetaTrader 5 terminal + MetaEditor).
- Agent installation, enrollment, real MT5 terminal discovery on a Windows VPS.
- Real production deployment (no credentials / infra access available).

**Conclusion:** The platform source, database schema, API, realtime gateway,
agent and web app are complete and internally verified to the extent possible on
this Linux/WSL host. Remaining human steps are enumerated in
`docs/DEPLOYMENT_CHECKLIST.md`.

## 4. Quick start (current dev state)

```bash
pnpm docker:up        # or: docker compose up -d postgres
pnpm db:migrate
pnpm db:seed
pnpm dev               # web :3000, gateway :4001
pnpm smoke             # against http://localhost:3000
pnpm test             # unit
pnpm test:integration # vs mt5_platform_test
```

Seed sign-in: `admin@example.com` / `ChangeMe123!ChangeMe` (change immediately).

## 5. Runtime entry points

- Web app: `http://localhost:3000`
- Gateway health: `http://localhost:4001/health`
- Agent local IPC: `http://127.0.0.1:47831` (loopback only, token gated)
- PostgreSQL: `localhost:5433` (db `mt5_platform` / `mt5_platform_test`)
