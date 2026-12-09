import { getEnv } from "./env";
import { logger } from "./logger";

const INTERNAL_TIMEOUT_MS = 3000;

/** Best-effort revocation signal. Authorization is still enforced on reconnect. */
export async function notifyGatewayAgentDisconnect(agentId: string): Promise<void> {
  const env = getEnv();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), INTERNAL_TIMEOUT_MS);
  try {
    const response = await fetch(
      `${env.GATEWAY_INTERNAL_URL}/internal/agents/${encodeURIComponent(agentId)}/disconnect`,
      {
        method: "POST",
        headers: { "x-internal-secret": env.INTERNAL_API_SECRET },
        signal: controller.signal,
      },
    );
    if (!response.ok) {
      logger.warn("gateway_disconnect_failed", { status: response.status, agentId });
    }
  } catch (error) {
    logger.warn("gateway_unreachable_for_disconnect", { agentId, error: String(error) });
  } finally {
    clearTimeout(timer);
  }
}
