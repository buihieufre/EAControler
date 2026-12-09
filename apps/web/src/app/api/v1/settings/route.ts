import { apiRoute, jsonOk, parseJsonBody, requireApiContext } from "@/lib/api";
import { teamSettingsSchema } from "@mt5/validation";
import { readSettings, updateSettings } from "@/modules/settings/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  return jsonOk(await readSettings(ctx));
});

export const PUT = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const input = await parseJsonBody(request, teamSettingsSchema);
  return jsonOk(await updateSettings(ctx, input));
});
