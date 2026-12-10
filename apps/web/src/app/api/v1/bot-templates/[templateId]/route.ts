import { apiRoute, jsonNoContent, jsonOk, parseJsonBody, requireApiContext } from "@/lib/api";
import { updateBotTemplateSchema } from "@mt5/validation";
import { deleteBotTemplate, updateBotTemplate } from "@/modules/bot-templates/service";

type Params = { params: Promise<{ templateId: string }> };

export const PATCH = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { templateId } = await context.params;
  const input = await parseJsonBody(request, updateBotTemplateSchema);
  return jsonOk(await updateBotTemplate(ctx, templateId, input));
});

export const DELETE = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { templateId } = await context.params;
  await deleteBotTemplate(ctx, templateId);
  return jsonNoContent();
});
