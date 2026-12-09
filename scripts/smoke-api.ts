/**
 * Read-only HTTP smoke test against a running web app.
 *
 * Usage:
 *   pnpm smoke
 *   SMOKE_BASE_URL=http://localhost:3000 SMOKE_EMAIL=... SMOKE_PASSWORD=... pnpm smoke
 *
 * It signs in, exercises the read APIs used by the UI, verifies the realtime
 * token endpoint, and exits non-zero on the first failure. It never mutates
 * operational data.
 */
import { config as loadEnv } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(dir, "../.env") });

const BASE = (process.env.SMOKE_BASE_URL ?? process.env.APP_URL ?? "http://localhost:3000").replace(
  /\/+$/,
  "",
);
const EMAIL = process.env.SMOKE_EMAIL ?? process.env.SEED_ADMIN_EMAIL ?? "admin@example.com";
const PASSWORD = process.env.SMOKE_PASSWORD ?? process.env.SEED_ADMIN_PASSWORD ?? "";

const cookies = new Map<string, string>();

function updateCookies(response: Response): void {
  const values =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [response.headers.get("set-cookie") ?? ""];
  for (const value of values) {
    if (!value) continue;
    const [pair] = value.split(";");
    const equals = pair.indexOf("=");
    if (equals <= 0) continue;
    const name = pair.slice(0, equals).trim();
    const cookieValue = pair.slice(equals + 1).trim();
    if (cookieValue) cookies.set(name, cookieValue);
    else cookies.delete(name);
  }
}

function cookieHeader(): string {
  return Array.from(cookies.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

async function call(
  name: string,
  method: "GET" | "POST",
  endpoint: string,
  body?: unknown,
): Promise<unknown> {
  const headers: Record<string, string> = {
    accept: "application/json",
    origin: BASE,
    cookie: cookieHeader(),
  };
  if (body !== undefined) headers["content-type"] = "application/json";
  const csrf = cookies.get("mt5_csrf");
  if (method === "POST" && csrf) headers["x-csrf-token"] = csrf;

  const response = await fetch(`${BASE}/api/v1${endpoint}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  updateCookies(response);

  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }

  if (!response.ok) {
    console.error(`FAIL ${name} — HTTP ${response.status}`);
    console.error(JSON.stringify(json, null, 2));
    process.exit(1);
  }
  console.log(`ok   ${name} (${response.status})`);
  return json;
}

async function main() {
  if (!PASSWORD) {
    console.error("SMOKE_PASSWORD is required (or set SEED_ADMIN_PASSWORD).");
    process.exit(2);
  }

  console.log(`Smoke target: ${BASE}`);
  const login = (await call("auth/login", "POST", "/auth/login", {
    email: EMAIL,
    password: PASSWORD,
  })) as { data?: { user?: { email?: string } } };
  if (!cookies.get("mt5_session") || !cookies.get("mt5_csrf")) {
    console.error("FAIL auth/login — session or CSRF cookie missing");
    process.exit(1);
  }

  const me = (await call("auth/me", "GET", "/auth/me")) as {
    data?: { role?: string; user?: { email?: string } };
  };
  console.log(`     signed in as ${me.data?.user?.email ?? EMAIL} (${me.data?.role ?? "?"})`);

  await call("health", "GET", "/health");
  await call("dashboard", "GET", "/dashboard");
  await call("vps list", "GET", "/vps?page=1&pageSize=10");
  await call("terminals list", "GET", "/terminals?page=1&pageSize=10");
  await call("accounts list", "GET", "/accounts?page=1&pageSize=10");
  const bots = (await call("bots list", "GET", "/bots?page=1&pageSize=10")) as {
    data?: { items?: Array<{ id: string }> };
  };
  await call("positions", "GET", "/positions");
  await call("trades", "GET", "/trades?page=1&pageSize=10");

  if (me.data?.role === "ADMIN") {
    await call("users", "GET", "/users");
    await call("audit", "GET", "/audit?page=1&pageSize=10");
    await call("settings", "GET", "/settings");
  }

  const botId = bots.data?.items?.[0]?.id;
  if (botId) {
    await call("bot detail", "GET", `/bots/${botId}`);
    await call("bot configuration", "GET", `/bots/${botId}/configuration`);
    await call("bot commands", "GET", `/bots/${botId}/commands?page=1&pageSize=10`);
  }

  await call("realtime token", "POST", "/realtime/token");
  await call("auth/logout", "POST", "/auth/logout");

  console.log("\nSmoke test passed.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
