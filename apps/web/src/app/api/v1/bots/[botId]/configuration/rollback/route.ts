import { apiRoute, jsonAccepted, parseJsonBody, requireApiContext } from "@/lib/api";
import { rollbackConfigurationSchema } from "@mt5/validation";
import { rollbackConfiguration } from "@/modules/configuration/service";

type Params = { params: Promise<{ botId: string }> };

export const POST = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { botId } = await context.params;
  const input = await parseJsonBody(request, rollbackConfigurationSchema);
  return jsonAccepted(await rollbackConfiguration(ctx, botId, input));
});
