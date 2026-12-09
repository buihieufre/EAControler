import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Tone = "success" | "warning" | "destructive" | "muted" | "default" | "outline";

const STATUS_MAP: Record<string, { tone: Tone; label: string; pulse?: boolean }> = {
  ONLINE: { tone: "success", label: "Online", pulse: true },
  DELAYED: { tone: "warning", label: "Delayed" },
  OFFLINE: { tone: "muted", label: "Offline" },
  ERROR: { tone: "destructive", label: "Error" },
  UNKNOWN: { tone: "muted", label: "Unknown" },
  RUNNING: { tone: "success", label: "Running", pulse: true },
  PAUSED: { tone: "warning", label: "Paused" },
  STOPPED: { tone: "muted", label: "Stopped" },
  CLOSING: { tone: "default", label: "Closing" },
  PENDING: { tone: "muted", label: "Pending" },
  DISPATCHED: { tone: "default", label: "Dispatched" },
  ACKNOWLEDGED: { tone: "default", label: "Acknowledged" },
  EXECUTING: { tone: "warning", label: "Executing" },
  COMPLETED: { tone: "success", label: "Completed" },
  FAILED: { tone: "destructive", label: "Failed" },
  EXPIRED: { tone: "muted", label: "Expired" },
  ACTIVE: { tone: "success", label: "Active" },
  REVOKED: { tone: "destructive", label: "Revoked" },
  DISABLED: { tone: "muted", label: "Disabled" },
};

export function StatusBadge({
  status,
  className,
  label,
}: {
  status: string | null | undefined;
  className?: string;
  label?: string;
}) {
  const key = (status ?? "UNKNOWN").toUpperCase();
  const config = STATUS_MAP[key] ?? { tone: "outline" as Tone, label: key };
  return (
    <Badge variant={config.tone} className={cn("gap-1.5 font-medium", className)}>
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          config.tone === "success" && "bg-emerald-400",
          config.tone === "warning" && "bg-amber-400",
          config.tone === "destructive" && "bg-red-400",
          config.tone === "muted" && "bg-slate-500",
          config.tone === "default" && "bg-sky-400",
          config.pulse && "animate-pulse-dot",
        )}
      />
      {label ?? config.label}
    </Badge>
  );
}

export function RoleBadge({ role }: { role: string }) {
  if (role === "ADMIN") return <Badge variant="default">Admin</Badge>;
  if (role === "USER") return <Badge variant="secondary">User</Badge>;
  return <Badge variant="outline">Viewer</Badge>;
}
