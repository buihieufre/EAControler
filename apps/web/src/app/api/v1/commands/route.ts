import { apiRoute, jsonOk, parseQuery, requireApiContext } from "@/lib/api";
import { commandListQuerySchema } from "@mt5/validation";
import { listCommands } from "@/modules/commands/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const query = parseQuery(request, commandListQuerySchema);
  return jsonOk(
    await listCommands(ctx, {
      page: query.page,
      pageSize: query.pageSize,
      botId: query.botId,
      state: query.state,
    }),
  );
});
