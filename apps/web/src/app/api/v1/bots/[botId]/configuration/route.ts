import { apiRoute, jsonOk, requireApiContext } from "@/lib/api";
import { getBotConfiguration } from "@/modules/configuration/service";

type Params = { params: Promise<{ botId: string }> };

export const GET = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { botId } = await context.params;
  return jsonOk(await getBotConfiguration(ctx, botId));
});
