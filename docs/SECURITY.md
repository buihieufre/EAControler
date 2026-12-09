# Security

## 1. Authentication

- Custom session auth: bcrypt password hash (cost 12), opaque session token
  stored as HMAC-SHA256 hash (`AUTH_SECRET`), httpOnly + SameSite=Lax cookie,
  TTL configurable (`SESSION_TTL_HOURS`).
- CSRF: double-submit token via `mt5_csrf` cookie + `x-csrf-token` header.
- Same-origin assertion (`assertSameOrigin`) on mutating routes.
- Rate limits on login endpoints.

## 2. Realtime authorization

- Browser connects with short-lived JWT (`REALTIME_JWT_SECRET`, 5 min TTL).
- Gateway rechecks session validity in PostgreSQL on connect and every 60 s.
- Room-level authorization: `team:{id}:admin`, `team:{id}:account:{id}`,
  `team:{id}:vps:{id}`, `user:{userId}`.
- `browser:subscribe` validated against caller's allowed accounts (RBAC).

## 3. RBAC

- Roles: ADMIN / USER / VIEWER.
- Capabilities: MONITOR / START / PAUSE / STOP / CONFIG / CLOSE.
- VIEWER capped to MONITOR; USER gets implicit MONITOR + granted controls;
  ADMIN has all.
- Server-side enforcement in `apps/web/src/lib/scope.ts` for every API call and
  capability check for commands.

## 4. Data isolation

- Access scopes resolved per user/team/account.
- Non-admin VPS/terminal access derived from accessible accounts.
- Inaccessible resources return `404 NOT_FOUND` (no existence leak).

## 5. Secrets handling

- `.env` is the source of local secrets; `.env.example` is the template.
- Agent tokens hashed at rest (SHA-256).
- Session tokens HMAC-hashed; never stored plaintext.
- Audit logs redact token/secret/password fields.

## 6. Network isolation

- Agent local IPC binds `127.0.0.1` only.
- Agent gateway URL internal; browser never connects to MT5/agent directly.

## 7. Out of scope / known hardening

- DPAPI scope tuning for service accounts.
- Production secret management (Vault/Key Vault) for non-dev deployments.
