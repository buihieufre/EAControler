/**
 * Shared Origin validation for unsafe requests (login + CSRF checks).
 *
 * A request is allowed when its Origin header:
 *   1. matches the configured APP_URL origin, OR
 *   2. has the same host as the request itself (Host header, or
 *      X-Forwarded-Host when behind a proxy such as Render's).
 *
 * Branch 2 is what makes login work on any deployed domain even when
 * APP_URL is missing or stale in the hosting dashboard: the browser only
 * sends an Origin equal to the page's own host for genuine same-origin
 * calls, while a cross-site attacker page sends its own (foreign) host and
 * is still rejected. Requests without an Origin header (curl, health
 * probes, same-origin GETs) keep the previous allow behaviour; state
 * changing authenticated routes additionally require the CSRF token.
 */

export type OriginVerdict = "allow" | "invalid" | "cross-origin";

function stripQuotes(value: string): string {
  return value.trim().replace(/^["']+|["']+$/g, "");
}

function firstForwarded(value: string | null): string | undefined {
  const first = value?.split(",")[0]?.trim();
  return first ? first : undefined;
}

function requestHost(request: Request): string | undefined {
  const forwarded = firstForwarded(request.headers.get("x-forwarded-host"));
  if (forwarded) return forwarded.toLowerCase();
  const host = request.headers.get("host");
  if (host) return host.toLowerCase();
  try {
    return new URL(request.url).host.toLowerCase();
  } catch {
    return undefined;
  }
}

export function evaluateOrigin(request: Request): OriginVerdict {
  const origin = request.headers.get("origin");
  if (!origin) return "allow";

  let originUrl: URL;
  try {
    originUrl = new URL(stripQuotes(origin));
  } catch {
    return "invalid";
  }
  // Serialized opaque origins ("null") and non-http(s) schemes never pass.
  if (originUrl.origin === "null") return "invalid";
  if (originUrl.protocol !== "http:" && originUrl.protocol !== "https:") return "invalid";

  const configured = process.env.APP_URL;
  if (configured) {
    try {
      if (new URL(stripQuotes(configured)).origin === originUrl.origin) {
        return "allow";
      }
    } catch {
      // A malformed APP_URL must not lock everyone out; the same-host
      // branch below still protects against genuine cross-origin calls.
    }
  }

  const host = requestHost(request);
  if (host && originUrl.host.toLowerCase() === host) {
    return "allow";
  }

  return "cross-origin";
}
