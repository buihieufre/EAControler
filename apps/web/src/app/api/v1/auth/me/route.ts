import { apiRoute, jsonOk, requireApiContext } from "@/lib/api";
import { getMe } from "@/modules/auth/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  return jsonOk({ ...(await getMe(ctx)), csrfTokenFromCookie: null, role: ctx.role });
});
