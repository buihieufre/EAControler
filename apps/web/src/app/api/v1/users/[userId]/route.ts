import { apiRoute, jsonOk, parseJsonBody, requireApiContext } from "@/lib/api";
import { updateUserSchema } from "@mt5/validation";
import { updateUser } from "@/modules/users/service";

type Params = { params: Promise<{ userId: string }> };

export const PATCH = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { userId } = await context.params;
  const input = await parseJsonBody(request, updateUserSchema);
  return jsonOk(await updateUser(ctx, userId, input));
});
