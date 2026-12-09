import { apiRoute, jsonOk, parseJsonBody, requireApiContext } from "@/lib/api";
import { updateVpsSchema } from "@mt5/validation";
import { deleteVps, getVpsDetail, updateVps } from "@/modules/vps/service";

type Params = { params: Promise<{ vpsId: string }> };

export const GET = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { vpsId } = await context.params;
  return jsonOk(await getVpsDetail(ctx, vpsId));
});

export const PATCH = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { vpsId } = await context.params;
  const input = await parseJsonBody(request, updateVpsSchema);
  return jsonOk(await updateVps(ctx, vpsId, input));
});

export const DELETE = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { vpsId } = await context.params;
  await deleteVps(ctx, vpsId);
  return new Response(null, { status: 204 });
});
