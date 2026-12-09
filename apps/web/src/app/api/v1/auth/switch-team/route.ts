import { apiRoute, jsonOk, parseJsonBody, requireApiContext } from "@/lib/api";
import { switchTeam } from "@/lib/auth";
import { z } from "zod";

const schema = z.object({ teamId: z.string().min(1).max(128) });

export const POST = apiRoute(async (request) => {
  const ctx = await requireApiContext(request);
  const input = await parseJsonBody(request, schema);
  await switchTeam(ctx, input.teamId);
  return jsonOk({ teamId: input.teamId });
});
