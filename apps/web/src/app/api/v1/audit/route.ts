import { apiRoute, jsonOk, parseQuery, requireApiContext } from "@/lib/api";
import { auditQuerySchema } from "@mt5/validation";
import { listAuditLogs } from "@/modules/audit/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const query = parseQuery(request, auditQuerySchema);
  return jsonOk(await listAuditLogs(ctx, query));
});
