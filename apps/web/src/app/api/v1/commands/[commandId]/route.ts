import { apiRoute, jsonOk, requireApiContext } from "@/lib/api";
import { getCommandDetail } from "@/modules/commands/service";

type Params = { params: Promise<{ commandId: string }> };

export const GET = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { commandId } = await context.params;
  return jsonOk(await getCommandDetail(ctx, commandId));
});
