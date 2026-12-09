import { apiRoute, jsonCreated, jsonOk, parseJsonBody, requireApiContext } from "@/lib/api";
import { createUserSchema } from "@mt5/validation";
import { createUser, listUsers } from "@/modules/users/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  return jsonOk({ items: await listUsers(ctx) });
});

export const POST = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const input = await parseJsonBody(request, createUserSchema);
  return jsonCreated(await createUser(ctx, input));
});
