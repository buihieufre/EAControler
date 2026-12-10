import { apiRoute, jsonOk, requireApiContext } from "@/lib/api";
import { listBrokerServers } from "@/modules/bot-templates/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  return jsonOk(await listBrokerServers(ctx));
});
