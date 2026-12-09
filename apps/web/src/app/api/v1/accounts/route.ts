import { apiRoute, jsonOk, parseQuery, requireApiContext } from "@/lib/api";
import { accountListQuerySchema } from "@mt5/validation";
import { listAccounts } from "@/modules/accounts/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const query = parseQuery(request, accountListQuerySchema);
  return jsonOk(
    await listAccounts(ctx, {
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
    }),
  );
});
