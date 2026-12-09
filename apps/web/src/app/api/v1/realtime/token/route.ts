import { apiRoute, jsonOk, requireApiContext } from "@/lib/api";
import { signRealtimeToken, TOKEN_TTL_SECONDS } from "@/lib/realtime-auth";
import { getGatewayPublicUrl } from "@/lib/env";

export const POST = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const token = await signRealtimeToken(ctx);
  return jsonOk({
    token,
    expiresInSeconds: TOKEN_TTL_SECONDS,
    gatewayUrl: getGatewayPublicUrl(),
  });
});
