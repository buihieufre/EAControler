import { apiRoute, jsonOk, requireApiContext } from "@/lib/api";
import { listTeamAccountsForAdmin } from "@/modules/users/service";

export const GET = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  return jsonOk({ items: await listTeamAccountsForAdmin(ctx) });
});
