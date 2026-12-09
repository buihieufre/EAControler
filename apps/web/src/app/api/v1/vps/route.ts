import { apiRoute, jsonCreated, jsonOk, parseJsonBody, parseQuery, requireApiContext } from "@/lib/api";
import { createVpsSchema, vpsListQuerySchema } from "@mt5/validation";
import { createVps, listVps } from "@/modules/vps/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const query = parseQuery(request, vpsListQuerySchema);
  return jsonOk(
    await listVps(ctx, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: query.status,
    }),
  );
});

export const POST = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const input = await parseJsonBody(request, createVpsSchema);
  return jsonCreated(await createVps(ctx, input));
});
