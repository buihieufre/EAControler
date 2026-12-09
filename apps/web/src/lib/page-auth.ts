import { redirect } from "next/navigation";
import { getAuthContext, type AuthContext } from "./auth";

/** Page guard: unauthenticated visitors are redirected to /login. */
export async function requirePageAuth(): Promise<AuthContext> {
  const ctx = await getAuthContext();
  if (!ctx) redirect("/login");
  return ctx;
}

export async function requireAdminPage(): Promise<AuthContext> {
  const ctx = await requirePageAuth();
  if (ctx.role !== "ADMIN") redirect("/");
  return ctx;
}
