import { apiRoute, jsonOk, requireApiContext } from "@/lib/api";
import { listAuditActions } from "@/modules/audit/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  return jsonOk({ items: await listAuditActions(ctx) });
});
