import {
  apiRoute,
  jsonAccepted,
  jsonOk,
  parseJsonBody,
  parseQuery,
  requireApiContext,
} from "@/lib/api";
import { commandListQuerySchema, createCommandSchema } from "@mt5/validation";
import { createBotCommand, listCommandsForBot } from "@/modules/commands/service";

type Params = { params: Promise<{ botId: string }> };

export const GET = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { botId } = await context.params;
  const query = parseQuery(request, commandListQuerySchema);
  return jsonOk(await listCommandsForBot(ctx, botId, query.page, query.pageSize));
});

export const POST = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { botId } = await context.params;
  const input = await parseJsonBody(request, createCommandSchema);
  const result = await createBotCommand(ctx, botId, input);
  return jsonAccepted(result);
});
