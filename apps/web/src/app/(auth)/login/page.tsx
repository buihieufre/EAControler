import { redirect } from "next/navigation";
import { ShieldCheck, TerminalSquare, Activity, Lock } from "lucide-react";
import { getAuthContext } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export const metadata = { title: "Sign in" };

const FEATURES = [
  {
    icon: Activity,
    title: "Live fleet visibility",
    body: "VPS health, terminals, accounts and bot state in one operational view.",
  },
  {
    icon: TerminalSquare,
    title: "Verified command delivery",
    body: "Commands are tracked end-to-end. Success is reported only after the EA verifies it.",
  },
  {
    icon: Lock,
    title: "Scoped by account",
    body: "Every action is enforced server-side against per-account capabilities.",
  },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const ctx = await getAuthContext();
  if (ctx) redirect("/");
  const { next } = await searchParams;
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-border/60 p-10 lg:flex">
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            backgroundImage:
              "radial-gradient(600px 400px at 20% 20%, hsl(199 89% 55% / 0.12), transparent 60%), radial-gradient(500px 400px at 90% 80%, hsl(152 64% 44% / 0.08), transparent 60%)",
          }}
        />
        <div className="relative">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/15 text-sm font-bold text-primary ring-1 ring-primary/30">
              M5
            </span>
            <div>
              <p className="text-sm font-semibold tracking-wide">MT5 Control</p>
              <p className="text-xs text-muted-foreground">Internal bot management platform</p>
            </div>
          </div>

          <div className="mt-20 max-w-lg space-y-4">
            <h1 className="text-3xl font-semibold leading-tight tracking-tight">
              Operate your MT5 fleet with evidence, not assumptions.
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              PostgreSQL is the source of truth. The gateway only notifies; every screen reads
              authoritative state. Commands leave an auditable trail from request to verified
              completion.
            </p>
          </div>

          <div className="mt-12 grid gap-4">
            {FEATURES.map((feature) => (
              <div key={feature.title} className="flex gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/50 text-muted-foreground">
                  <feature.icon className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-medium">{feature.title}</p>
                  <p className="text-sm text-muted-foreground">{feature.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4" />
          Access is restricted to authorised team members. Sessions are audited.
        </div>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-1.5 lg:hidden">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/15 text-xs font-bold text-primary ring-1 ring-primary/30">
                M5
              </span>
              <span className="text-sm font-semibold">MT5 Control</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
            <p className="text-sm text-muted-foreground">
              Use the account provided by your platform administrator.
            </p>
          </div>
          <LoginForm next={target} />
          <p className="text-xs leading-relaxed text-muted-foreground">
            If you do not have access, contact an administrator. Repeated failed attempts are rate
            limited.
          </p>
        </div>
      </div>
    </div>
  );
}
