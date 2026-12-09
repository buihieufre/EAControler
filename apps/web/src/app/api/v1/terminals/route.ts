import { apiRoute, jsonOk, parseQuery, requireApiContext } from "@/lib/api";
import { terminalListQuerySchema } from "@mt5/validation";
import { listTerminals } from "@/modules/terminals/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const query = parseQuery(request, terminalListQuerySchema);
  return jsonOk(
    await listTerminals(ctx, {
      page: query.page,
      pageSize: query.pageSize,
      vpsId: query.vpsId,
      status: query.status,
    }),
  );
});
