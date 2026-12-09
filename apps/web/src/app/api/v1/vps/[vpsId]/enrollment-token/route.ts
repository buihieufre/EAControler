import { apiRoute, jsonCreated, requireApiContext } from "@/lib/api";
import { createEnrollmentToken } from "@/modules/vps/service";

type Params = { params: Promise<{ vpsId: string }> };

export const POST = apiRoute<Params>(async (request, context) => {
  const ctx = await requireApiContext(request);
  const { vpsId } = await context.params;
  return jsonCreated(await createEnrollmentToken(ctx, vpsId));
});
