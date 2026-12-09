import { apiRoute, jsonOk, parseJsonBody, requireApiContext } from "@/lib/api";
import { updatePermissionsSchema } from "@mt5/validation";
import { getPermissionsForUser, updatePermissions } from "@/modules/users/service";

type Params = { params: Promise<{ userId: string }> };

export const GET = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { userId } = await context.params;
  return jsonOk(await getPermissionsForUser(ctx, userId));
});

export const PUT = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { userId } = await context.params;
  const input = await parseJsonBody(request, updatePermissionsSchema);
  return jsonOk(await updatePermissions(ctx, userId, input));
});
