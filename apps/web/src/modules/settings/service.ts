import type { AuthContext } from "@/lib/auth";
import { auditFromContext } from "@/lib/audit";
import { requireAdmin } from "@/lib/scope";
import { getTeamSettings, saveTeamSettings } from "@/lib/settings";
import type { TeamSettingsInput } from "@mt5/validation";

export async function readSettings(ctx: AuthContext) {
  return getTeamSettings(ctx.team.id);
}

export async function updateSettings(ctx: AuthContext, input: TeamSettingsInput) {
  requireAdmin(ctx);
  const saved = await saveTeamSettings(ctx.team.id, input);
  await auditFromContext(ctx, "settings.update", "team", ctx.team.id, input);
  return saved;
}
