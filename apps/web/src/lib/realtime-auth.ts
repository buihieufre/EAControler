import { SignJWT } from "jose";
import type { AuthContext } from "./auth";
import { getEnv } from "./env";

const TOKEN_TTL_SECONDS = 60 * 5;

/**
 * Short-lived realtime token. The gateway re-checks the session and membership
 * in PostgreSQL on every handshake; the JWT only carries identity pointers.
 */
export async function signRealtimeToken(ctx: AuthContext): Promise<string> {
  const secret = new TextEncoder().encode(getEnv().REALTIME_JWT_SECRET);
  return new SignJWT({
    sid: ctx.sessionId,
    tid: ctx.team.id,
    role: ctx.role,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(ctx.user.id)
    .setIssuer("mt5-web")
    .setAudience("mt5-realtime")
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_TTL_SECONDS}s`)
    .sign(secret);
}

export { TOKEN_TTL_SECONDS };
