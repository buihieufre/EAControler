import { apiRoute, jsonOk, parseQuery, requireApiContext } from "@/lib/api";
import { openExposureQuerySchema } from "@mt5/validation";
import { listOpenExposure } from "@/modules/trades/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const query = parseQuery(request, openExposureQuerySchema);
  return jsonOk(await listOpenExposure(ctx, query.accountId, query.botId));
});
