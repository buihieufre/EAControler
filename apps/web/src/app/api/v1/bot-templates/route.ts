import { apiRoute, jsonCreated, jsonOk, parseJsonBody, requireApiContext } from "@/lib/api";
import { createBotTemplateSchema } from "@mt5/validation";
import { createBotTemplate, listBotTemplates } from "@/modules/bot-templates/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  return jsonOk(await listBotTemplates(ctx));
});

export const POST = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const input = await parseJsonBody(request, createBotTemplateSchema);
  return jsonCreated(await createBotTemplate(ctx, input));
});
