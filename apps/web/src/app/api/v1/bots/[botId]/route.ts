import { apiRoute, jsonOk, parseJsonBody, requireApiContext } from "@/lib/api";
import { updateBotSchema } from "@mt5/validation";
import { deleteBot, getBotDetail, updateBot } from "@/modules/bots/service";

type Params = { params: Promise<{ botId: string }> };

export const GET = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { botId } = await context.params;
  return jsonOk(await getBotDetail(ctx, botId));
});

export const PATCH = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { botId } = await context.params;
  const input = await parseJsonBody(request, updateBotSchema);
  return jsonOk(await updateBot(ctx, botId, input));
});

export const DELETE = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { botId } = await context.params;
  return jsonOk(await deleteBot(ctx, botId));
});
