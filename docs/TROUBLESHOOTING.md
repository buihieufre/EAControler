# Troubleshooting

## 1. Gateway

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Browser cannot connect to `/browser` | JWT expired / secret mismatch | Re-request token; check `REALTIME_JWT_SECRET` shared between web and gateway. |
| Agent cannot connect | token invalid / team mismatch / gateway down | Check agent status, gateway logs, enrollment state. |
| Outbox growing | agent disconnected | Agent reconnects with backoff; outbox retries every 500 ms. |
| Commands stuck `PENDING`/`DISPATCHED` | agent unreachable | `POST /internal/wake` (internal secret) to force pump; check agent online. |
| `GATEWAY_UNAVAILABLE` on EA register | gateway not running | Start gateway. |

## 2. Agent

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Local IPC `403 loopback_only` | non-loopback caller | Only browser/server on same host may call. |
| `401` local | token mismatch | Agent restart re-reads token from config. |
| `REGISTER_REQUIRED` | EA instance not registered | Call `/v1/ea/register` first. |
| Agent offline in UI | heartbeat stale | Check agent process/service; VPS status `DELAYED`/`OFFLINE`. |

## 3. Commands

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Command `EXPIRED` | TTL 2 min, agent busy | Retry (idempotent key may differ). |
| Command `FAILED` with `POSITIONS_REMAIN` | close verification mismatch | Inspect positions; re-issue scoped close. |
| Command `FAILED` `VERIFICATION_MISSING` | EA did not confirm | Check EA logs / heartbeat. |
| Duplicate command accepted | idempotency key reuse across teams | Keys are unique per team; same key + different command → `409 CONFLICT`. |

## 4. Web

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| CSRF errors | missing/wrong cookie | `mt5_csrf` cookie must be sent; double-submit header. |
| `401` on API | session expired | Re-login; watch `SESSION_TTL_HOURS`. |
| `404` on resources | out of scope for user | Expected behavior for cross-user access. |
| Rate limit | login attempts | Wait; rate limits in-memory. |

## 5. EA / MT5

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| EA inputs not read | EA compiled with different input names | Recompile EA against current `PlatformBridgeEA.mq5`. |
| No heartbeats | MT5 terminal not running / EA not attached | Attach EA to terminal; check `HeartbeatSeconds`. |

## 6. Database

| Symptom | Fix |
| --- | --- |
| Migration drift | `pnpm db:migrate` / `prisma migrate dev`; never hand-edit `_prisma_migrations`. |
| Test DB dirty | `pnpm db:reset` (resets dev DB too — use with care). |

## 7. Useful commands

```bash
pnpm typecheck
pnpm build
pnpm test
pnpm test:integration
pnpm db:seed
pnpm smoke
```
