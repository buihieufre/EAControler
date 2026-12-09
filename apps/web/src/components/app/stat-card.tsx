import type { LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
  className,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: LucideIcon;
  tone?: "default" | "success" | "warning" | "destructive";
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardContent className="flex items-start justify-between gap-3 p-5">
        <div className="space-y-1.5">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
          <div className="numeric text-2xl font-semibold leading-tight">{value}</div>
          {hint ? <div className="text-xs text-muted-foreground">{hint}</div> : null}
        </div>
        {Icon ? (
          <span
            className={cn(
              "rounded-md border p-2",
              tone === "default" && "border-border bg-muted/60 text-muted-foreground",
              tone === "success" && "border-emerald-500/20 bg-emerald-500/10 text-emerald-400",
              tone === "warning" && "border-amber-500/20 bg-amber-500/10 text-amber-400",
              tone === "destructive" && "border-red-500/20 bg-red-500/10 text-red-400",
            )}
          >
            <Icon className="h-4 w-4" />
          </span>
        ) : null}
      </CardContent>
    </Card>
  );
}
