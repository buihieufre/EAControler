import { apiRoute, jsonOk, parseQuery, requireApiContext } from "@/lib/api";
import { tradeQuerySchema } from "@mt5/validation";
import { listTrades } from "@/modules/trades/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const query = parseQuery(request, tradeQuerySchema);
  return jsonOk(await listTrades(ctx, query));
});
