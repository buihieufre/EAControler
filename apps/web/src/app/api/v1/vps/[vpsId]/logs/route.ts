import { apiRoute, jsonOk, parseQuery, requireApiContext } from "@/lib/api";
import { vpsLogsQuerySchema } from "@mt5/validation";
import { listVpsLogs } from "@/modules/vps/service";

type Params = { params: Promise<{ vpsId: string }> };

export const GET = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { vpsId } = await context.params;
  const query = parseQuery(request, vpsLogsQuerySchema);
  return jsonOk(
    await listVpsLogs(ctx, vpsId, query.page, query.pageSize, query.level),
  );
});
