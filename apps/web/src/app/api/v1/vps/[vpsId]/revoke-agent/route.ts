import { apiRoute, jsonOk, requireApiContext } from "@/lib/api";
import { revokeAgent } from "@/modules/vps/service";

type Params = { params: Promise<{ vpsId: string }> };

export const POST = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { vpsId } = await context.params;
  return jsonOk(await revokeAgent(ctx, vpsId));
});
