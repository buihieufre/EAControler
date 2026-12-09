# Database

Prisma schema is the canonical source of truth. Migrations live in
`prisma/migrations`.

## 1. Migrations

| Migration | Content |
| --- | --- |
| `20261209114302_init` | Core schema: teams, users, memberships, roles, VPS, terminals, agents, enrollment tokens, trading accounts, account sessions, permissions, bots, bot instances, commands, executions, outbox, snapshots, trades, telemetry, audit, agent logs, settings, config versions. |
| `20261209115817_bot_instance_runtime_config` | Adds `runtimeConfigVersion` to `BotInstance` + config version history models. |

Apply with `pnpm db:migrate` (dev) / `pnpm db:deploy` (prod).

## 2. Key models

- **Team** — multi-tenant root. Slug unique.
- **User** / **TeamMembership** — role ADMIN / USER / VIEWER per team.
- **AccountPermission** — per user+account capability grants
  (MONITOR/START/PAUSE/STOP/CONFIG/CLOSE).
- **Vps** / **Terminal** / **Agent** — infrastructure; terminal↔vps↔account
  links. Agent token stored hashed (SHA-256).
- **TradingAccount** — broker login/server, balances, floating P&L, status.
- **Bot** / **BotInstance** — trading bot identity (`botId`, `eaInstanceId`,
  `botKey`); desired vs actual state.
- **BotConfiguration** / **BotConfigurationVersion** — immutable draft versions,
  current published version.
- **Command** / **CommandExecution** / **OutboxEvent** / **ProcessedEvent** —
  command state machine, executions, dispatch outbox, event dedup.
- **PositionSnapshot** / **PendingOrderSnapshot** / **Trade** / **Telemetry** /
  **AgentLog** / **AuditLog** / **TeamSetting**.

## 3. Databases

- `mt5_platform` — development / runtime.
- `mt5_platform_test` — disposable integration-test database.

## 4. Seed

`pnpm db:seed` (Prisma seed hook) recreates the `operations` team and its
operational data: admin/operator/viewer users, VPS, terminal, account, bot,
config version, snapshots, trades, sample command, audit + agent log entries.

Seed credentials (dev only — **change before any real use**):

- `admin@example.com` / `ChangeMe123!ChangeMe`
- `operator@example.com` / `Operator123!Operator`
- `viewer@example.com` / `Viewer123!ViewerPass`

The seeded agent is a placeholder and cannot connect.
