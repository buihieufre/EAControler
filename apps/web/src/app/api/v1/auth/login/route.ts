import { apiRoute, assertSameOrigin, jsonOk, parseJsonBody } from "@/lib/api";
import { loginSchema } from "@mt5/validation";
import { loginUser } from "@/modules/auth/service";
import { getClientIp, getUserAgent } from "@/lib/request";

export const POST = apiRoute(async (request) => {
  assertSameOrigin(request);
  const input = await parseJsonBody(request, loginSchema);
  const result = await loginUser(input, getClientIp(request), getUserAgent(request));
  return jsonOk(result);
});
