import { apiRoute } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { getEnv } from "@/lib/env";

async function checkGateway(): Promise<{ ok: boolean; latencyMs: number }> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const response = await fetch(`${getEnv().GATEWAY_INTERNAL_URL}/health`, {
      signal: controller.signal,
      headers: { "x-internal-secret": getEnv().INTERNAL_API_SECRET },
      cache: "no-store",
    });
    return { ok: response.ok, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, latencyMs: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

export const GET = apiRoute(async () => {
  const dbStarted = Date.now();
  let databaseOk = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    databaseOk = true;
  } catch {
    databaseOk = false;
  }
  const database = { ok: databaseOk, latencyMs: Date.now() - dbStarted };
  const gateway = await checkGateway();

  const status = !databaseOk ? "unhealthy" : gateway.ok ? "ok" : "degraded";
  return Response.json(
    {
      status,
      service: "mt5-platform-web",
      timestamp: new Date().toISOString(),
      checks: {
        database: { status: database.ok ? "up" : "down", latencyMs: database.latencyMs },
        gateway: { status: gateway.ok ? "up" : "down", latencyMs: gateway.latencyMs },
      },
    },
    {
      status: databaseOk ? 200 : 503,
      headers: { "Cache-Control": "no-store" },
    },
  );
});
