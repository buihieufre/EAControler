# REST API

Base path: `/api/v1`. Responses are `{ "data": ... }` on success and
`{ "error": { "code", "message", "details" } }` on failure. Mutations require a
valid `mt5_csrf` cookie (double-submit) and send `x-csrf-token`.

## 1. Health

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | none | Web liveness incl. DB + gateway checks |

## 2. Auth

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/auth/login` | email/password → session cookie |
| POST | `/auth/logout` | destroy session |
| GET | `/auth/me` | current user/team/role |
| POST | `/auth/switch-team` | switch current team membership |

## 3. Realtime

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/realtime/token` | mint short-lived JWT for Socket.IO `/browser` |

## 4. Dashboard & monitoring

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/dashboard` | team KPIs |
| GET | `/positions` | open positions |
| GET | `/trades` | trade history (`?page&pageSize&from&to&accountId&botId`) |
| GET | `/vps` | VPS list (`?page&pageSize`) |
| GET | `/terminals` | terminal list |
| GET | `/accounts` | trading accounts |
| GET | `/bots` | bot list |
| GET | `/users` | user list (admin) |
| GET | `/audit` | audit log |
| GET | `/settings` | team settings (admin) |
| GET | `/permissions/accounts` | account permission matrix |

## 5. VPS

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/vps/:vpsId` | VPS detail |
| POST | `/vps/:vpsId/revoke-agent` | revoke agent enrollment |
| GET | `/vps/:vpsId/enrollment-token` | issue enrollment token (admin) |
| GET | `/vps/:vpsId/logs` | agent logs |

## 6. Bots

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/bots` | bot list |
| POST | `/bots` | create bot (two-step: account + magic) |
| GET | `/bots/:botId` | bot detail (tabs: overview/exposure/trades/configuration/commands/logs) |
| PATCH | `/bots/:botId` | edit bot |
| DELETE | `/bots/:botId` | delete bot |
| GET | `/bots/:botId/commands` | command history (`?page&pageSize`) |
| POST | `/bots/:botId/commands` | issue command (`START/PAUSE/RESUME/STOP/FORCE_STOP/SET_MODE/CLOSE_*/UPDATE_CONFIG`) |
| GET | `/bots/:botId/configuration` | current + drafts |
| POST | `/bots/:botId/configuration/drafts` | create draft |
| POST | `/bots/:botId/configuration/publish` | publish draft → UPDATE_CONFIG command |
| POST | `/bots/:botId/configuration/rollback` | rollback → new version + publish |

## 7. Commands

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/commands` | command list (scoped) |
|GET | `/commands/:commandId` | command detail |

## 8. Users / permissions

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/users` | user list (admin) |
| POST | `/users` | create user |
| PATCH | `/users/:userId` | update user |
| DELETE | `/users/:userId` | delete/deactivate |
| GET | `/users/:userId/permissions` | user permission matrix |
| PUT | `/users/:userId/permissions` | update permissions |

## 9. Agent enrollment

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/agent/enroll` | agent enrolls with token → credentials |

## 10. Error codes

`UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR`, `CONFLICT`,
`RATE_LIMITED`, `CSRF_FAILED`, `BAD_REQUEST`, `INTERNAL_ERROR`, `GATEWAY_UNAVAILABLE`.

`NOT_FOUND` (404) is intentionally used for out-of-scope resources.
