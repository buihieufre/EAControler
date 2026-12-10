import { apiRoute, jsonOk, requireApiContext } from "@/lib/api";
import { deleteAccount, getAccountDetail } from "@/modules/accounts/service";

type Params = { params: Promise<{ accountId: string }> };

export const GET = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { accountId } = await context.params;
  return jsonOk(await getAccountDetail(ctx, accountId));
});

export const DELETE = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { accountId } = await context.params;
  return jsonOk(await deleteAccount(ctx, accountId));
});
