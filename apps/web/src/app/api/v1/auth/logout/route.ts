import { apiRoute, jsonOk, requireApiContext } from "@/lib/api";
import { logoutUser } from "@/modules/auth/service";

export const POST = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  await logoutUser(ctx);
  return jsonOk({ loggedOut: true });
});
