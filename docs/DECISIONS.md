# Architecture Decision Records

Key decisions made during delivery, with rationale. Keep this file updated as
the platform evolves.

## ADR-001: Source-first workspace packages (no build step for `@mt5/*`)

**Status:** Accepted (Phase 1)

Web imports workspace packages whose `main` points at `src/index.ts`; Next.js
uses `transpilePackages` and a webpack `resolve.extensionAlias` so `.js`
specifiers resolve to TypeScript sources during build. Gateway/agent build with
`tsup`.

Rationale: single source of truth for protocol contracts shared by four runtimes;
avoids drift between generated clients and server schemas.

## ADR-002: PostgreSQL is the source of truth; realtime is notification-only

**Status:** Accepted (Phase 4)

Browser → gateway → agent → EA flows are realtime, but the browser refetches
authoritative state from PostgreSQL after every notification
(`browser:event` → invalidate query keys). Nothing is acknowledged from a
command without a persisted result.

Rationale: realtime is UX latency, not consistency.

## ADR-003: Custom HMAC-cookie session auth (no NextAuth)

**Status:** Accepted (Phase 2)

Opaque random session token stored as an HMAC hash in an httpOnly cookie,
CSRF double-submit with SameSite=Lax, bcrypt cost 12, in-memory rate limits.

Rationale: internal tool, zero external IdP dependency, full control over audit.

## ADR-004: Two-step bot creation (account + magic, no implicit EA registration)

**Status:** Accepted (Phase 5)

Admin supplies account login/server + discovered terminal + magic + symbol.
Account record is upserted; EA registers against a pre-created `botKey`.

Rationale: no implicit infrastructure creation; EA identity is always
botId/botInstanceId keyed.

## ADR-005: Command lifecycle with outbox + idempotency

**Status:** Accepted (Phase 4/5)

Commands written transactionally with an `OutboxEvent` (`COMMAND_DISPATCH`),
gateway polls the outbox (500 ms) and dispatches over Socket.IO with ack;
agent dedups via local queue; EA persists executed command IDs.

Lifecycle: `PENDING → DISPATCHED → ACKNOWLEDGED → EXECUTING → COMPLETED/FAILED/EXPIRED`.

Rationale: at-least-once delivery with TTL and dedup; `desiredState` advances
only after a COMPLETED result with verification.

## ADR-006: Close commands are scoped and verified

**Status:** Accepted (Phase 5)

Close commands carry `scope` (`POSITIONS`/`PENDING`/`BOTH`), `symbol` and
`magicNumber`; result must report zero remaining positions/orders before the
command is COMPLETED; otherwise FAILED with `POSITIONS_REMAIN` /
`PENDING_ORDERS_REMAIN` / `VERIFICATION_MISSING`.

Rationale: never report success on send alone.

## ADR-007: Versioned runtime config with immutable drafts

**Status:** Accepted (Phase 5)

Draft versions immutable; `publish` creates an `UPDATE_CONFIG` command bound to
a `configVersion`; `rollback` creates a new version copied from history and
publishes it.

## ADR-008: Windows agent protects credentials with DPAPI, IPC loopback-only

**Status:** Accepted (Phase 5)

Agent stores enrollment credentials under DPAPI (`AGENT_CREDENTIALS_FILE`);
local HTTP API binds `127.0.0.1` only; token comparison via SHA-256
timing-safe; command queue dedups by key.

Rationale: secrets never touch plaintext on disk; agent cannot be used as a
pivot to arbitrary processes.

## ADR-009: RBAC is capability-based per account, admin supersedes

**Status:** Accepted (Phase 2/3)

`Role`: ADMIN / USER / VIEWER. Capabilities: MONITOR / START / PAUSE / STOP /
CONFIG / CLOSE. VIEWER capped to MONITOR; USER gets implicit MONITOR plus
grants; ADMIN has all.

## ADR-010: 404 instead of 403 for cross-scope reads

**Status:** Accepted (Phase 3)

Inaccessible resources return `NOT_FOUND` to avoid leaking existence.

## ADR-011: No NestJS; no SaaS/billing

**Status:** Accepted (Phase 0)

Internal team platform only; Next.js App Router route handlers hold the API.

## ADR-012: Command TTL 2 minutes, idempotency key unique per team

**Status:** Accepted (Phase 4)

## ADR-013: Integration tests run against disposable DB

**Status:** Accepted (Phase 8)

`DATABASE_URL_TEST` database `mt5_platform_test`; global setup applies pending
migrations; fixtures create isolated teams/accounts/bots per test.
