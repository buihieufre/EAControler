import { apiRoute, jsonAccepted, parseJsonBody, requireApiContext } from "@/lib/api";
import { publishConfigurationSchema } from "@mt5/validation";
import { publishConfiguration } from "@/modules/configuration/service";

type Params = { params: Promise<{ botId: string }> };

export const POST = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { botId } = await context.params;
  const input = await parseJsonBody(request, publishConfigurationSchema);
  return jsonAccepted(await publishConfiguration(ctx, botId, input));
});
