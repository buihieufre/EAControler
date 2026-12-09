import { apiRoute, jsonOk, requireApiContext } from "@/lib/api";
import { getDashboard } from "@/modules/dashboard/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  return jsonOk(await getDashboard(ctx));
});
