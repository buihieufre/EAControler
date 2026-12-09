import { apiRoute, jsonOk, parseJsonBody } from "@/lib/api";
import { enrollAgentSchema } from "@mt5/validation";
import { enrollAgent } from "@/modules/agents/enrollment";
import { getClientIp } from "@/lib/request";

export const POST = apiRoute(async (request) => {
  const input = await parseJsonBody(request, enrollAgentSchema);
  const result = await enrollAgent(input, getClientIp(request));
  return jsonOk(result);
});
