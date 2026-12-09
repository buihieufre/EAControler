import type { ReactNode } from "react";
import { AppShell } from "@/components/app/app-shell";
import { requirePageAuth } from "@/lib/page-auth";
import { getMe } from "@/modules/auth/service";
import type { Me } from "@/lib/client/types";

// All authenticated pages render client-side data (React Query) and read the
// session via server-side auth helpers, so they must not be statically prerendered.
export const dynamic = "force-dynamic";

export default async function AuthenticatedLayout({ children }: { children: ReactNode }) {
  const ctx = await requirePageAuth();
  const me = (await getMe(ctx)) as Me;
  return <AppShell me={me}>{children}</AppShell>;
}
