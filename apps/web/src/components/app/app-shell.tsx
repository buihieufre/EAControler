"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  Bot,
  ChevronDown,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorSmartphone,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RealtimeIndicator, RealtimeProvider } from "@/components/app/realtime";
import { apiPost, errorMessage } from "@/lib/client/api";
import { initials } from "@/lib/client/format";
import type { Me } from "@/lib/client/types";
import { cn } from "@/lib/utils";

interface NavItem {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
}

const OPERATIONS: NavItem[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/vps", label: "VPS Servers", icon: Server },
  { href: "/terminals", label: "Terminals", icon: MonitorSmartphone },
];

const TRADING: NavItem[] = [
  { href: "/accounts", label: "Accounts", icon: Wallet },
  { href: "/bots", label: "Bots", icon: Bot },
  { href: "/monitor", label: "Live Exposure", icon: Activity },
  { href: "/trades", label: "Trade History", icon: History },
];

const ADMIN: NavItem[] = [
  { href: "/users", label: "Users", icon: Users },
  { href: "/audit", label: "Audit Log", icon: ScrollText },
  { href: "/settings", label: "Settings", icon: Settings },
];

function activeFor(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function pageTitle(pathname: string): string {
  const all = [...OPERATIONS, ...TRADING, ...ADMIN];
  if (pathname === "/") return "Dashboard";
  const match = all
    .filter((item) => item.href !== "/" && activeFor(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return match?.label ?? "MT5 Control";
}

function SidebarNav({ me, onNavigate }: { me: Me; onNavigate?: () => void }) {
  const pathname = usePathname();
  const groups: Array<{ label: string; items: NavItem[] }> = [
    { label: "Operations", items: OPERATIONS },
    { label: "Trading", items: TRADING },
    ...(me.role === "ADMIN" ? [{ label: "Administration", items: ADMIN }] : []),
  ];

  return (
    <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-4 scrollbar-thin">
      {groups.map((group) => (
        <div key={group.label} className="space-y-1">
          <p className="px-2 text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70">
            {group.label}
          </p>
          {group.items.map((item) => {
            const active = activeFor(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors",
                  active
                    ? "bg-primary/10 font-medium text-primary"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <item.icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 px-5 py-5">
      <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/15 text-sm font-bold text-primary ring-1 ring-primary/30">
        M5
      </span>
      <span className="leading-tight">
        <span className="block text-sm font-semibold tracking-wide">MT5 Control</span>
        <span className="block text-[10px] uppercase tracking-widest text-muted-foreground">
          Bot operations
        </span>
      </span>
    </Link>
  );
}

export function AppShell({ me, children }: { me: Me; children: React.ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const pathname = usePathname();

  async function switchTeam(teamId: string) {
    if (teamId === me.team.id || switching) return;
    setSwitching(true);
    try {
      await apiPost("/auth/switch-team", { teamId });
      window.location.href = "/";
    } catch (error) {
      toast.error("Could not switch team", { description: errorMessage(error) });
      setSwitching(false);
    }
  }

  async function logout() {
    try {
      await apiPost("/auth/logout");
    } catch {
      // Even if the API call fails, clear the browser view.
    }
    window.location.href = "/login";
  }

  return (
    <RealtimeProvider>
      <div className="flex min-h-screen">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border/70 bg-card/50 backdrop-blur lg:flex">
          <Brand />
          <SidebarNav me={me} />
          <div className="border-t border-border/70 p-3">
            <div className="rounded-md bg-muted/50 p-3">
              <p className="text-xs font-medium text-foreground">{me.team.name}</p>
              <p className="text-[11px] text-muted-foreground">
                {me.role === "ADMIN" ? "Administrator" : me.role === "USER" ? "Operator" : "Viewer"}
              </p>
            </div>
          </div>
        </aside>

        {mobileOpen ? (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div
              className="absolute inset-0 bg-black/70 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
            />
            <aside className="relative flex h-full w-64 flex-col border-r border-border bg-popover">
              <div className="flex items-center justify-between pr-3">
                <Brand />
                <Button variant="ghost" size="icon-sm" onClick={() => setMobileOpen(false)}>
                  <X className="h-4 w-4" />
                  <span className="sr-only">Close navigation</span>
                </Button>
              </div>
              <SidebarNav me={me} onNavigate={() => setMobileOpen(false)} />
            </aside>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
          <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border/70 bg-background/80 px-4 backdrop-blur sm:px-6">
            <Button
              variant="ghost"
              size="icon-sm"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
            >
              <Menu className="h-4 w-4" />
              <span className="sr-only">Open navigation</span>
            </Button>
            <span className="truncate text-sm font-medium">{pageTitle(pathname)}</span>
            <div className="ml-auto flex items-center gap-3">
              <RealtimeIndicator />
              {me.memberships.length > 1 ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" disabled={switching} className="hidden sm:flex">
                      {me.team.name}
                      <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    <DropdownMenuLabel>Switch team</DropdownMenuLabel>
                    {me.memberships.map((membership) => (
                      <DropdownMenuItem
                        key={membership.teamId}
                        onSelect={() => void switchTeam(membership.teamId)}
                        className={membership.teamId === me.team.id ? "bg-accent/60" : undefined}
                      >
                        <span className="flex-1 truncate">{membership.teamName}</span>
                        <span className="text-[10px] uppercase text-muted-foreground">
                          {membership.role}
                        </span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="flex items-center gap-2 rounded-full border border-border bg-muted/40 py-1 pl-1 pr-2 text-left transition-colors hover:bg-accent">
                    <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-[11px] font-semibold text-primary">
                      {initials(me.user.name)}
                    </span>
                    <span className="hidden text-xs leading-tight sm:block">
                      <span className="block font-medium">{me.user.name}</span>
                      <span className="block text-muted-foreground">{me.user.email}</span>
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuLabel className="space-y-0.5">
                    <span className="block text-sm">{me.user.name}</span>
                    <span className="block truncate text-xs font-normal text-muted-foreground">
                      {me.user.email}
                    </span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled>
                    <ShieldCheck className="h-4 w-4" />
                    Role: {me.role === "ADMIN" ? "Administrator" : me.role === "USER" ? "Operator" : "Viewer"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void logout()}>
                    <LogOut className="h-4 w-4" />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto w-full max-w-[1400px] space-y-6">{children}</div>
          </main>
        </div>
      </div>
    </RealtimeProvider>
  );
}
