import { apiRoute, jsonCreated, parseJsonBody, requireApiContext } from "@/lib/api";
import { configurationDraftSchema } from "@mt5/validation";
import { saveConfigurationDraft } from "@/modules/configuration/service";

type Params = { params: Promise<{ botId: string }> };

export const POST = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { botId } = await context.params;
  const input = await parseJsonBody(request, configurationDraftSchema);
  return jsonCreated(await saveConfigurationDraft(ctx, botId, input));
});
