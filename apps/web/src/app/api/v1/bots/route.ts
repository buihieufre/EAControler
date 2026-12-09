import { apiRoute, jsonCreated, jsonOk, parseJsonBody, parseQuery, requireApiContext } from "@/lib/api";
import { botListQuerySchema, createBotSchema } from "@mt5/validation";
import { createBot, listBots } from "@/modules/bots/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const query = parseQuery(request, botListQuerySchema);
  return jsonOk(
    await listBots(ctx, {
      page: query.page,
      pageSize: query.pageSize,
      accountId: query.accountId,
      terminalId: query.terminalId,
      state: query.state,
      search: query.search,
    }),
  );
});

export const POST = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const input = await parseJsonBody(request, createBotSchema);
  return jsonCreated(await createBot(ctx, input));
});
