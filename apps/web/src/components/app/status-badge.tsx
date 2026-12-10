import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

type Tone = "success" | "warning" | "destructive" | "muted" | "default" | "outline";

const STATUS_MAP: Record<string, { tone: Tone; label: string; pulse?: boolean }> = {
  ONLINE: { tone: "success", label: "Trực tuyến", pulse: true },
  DELAYED: { tone: "warning", label: "Kết nối chậm" },
  OFFLINE: { tone: "muted", label: "Ngoại tuyến" },
  ERROR: { tone: "destructive", label: "Lỗi" },
  UNKNOWN: { tone: "muted", label: "Không rõ" },
  RUNNING: { tone: "success", label: "Đang chạy", pulse: true },
  PAUSED: { tone: "warning", label: "Tạm dừng" },
  STOPPED: { tone: "muted", label: "Đã dừng" },
  CLOSING: { tone: "default", label: "Đang đóng lệnh" },
  PENDING: { tone: "muted", label: "Đang chờ" },
  DISPATCHED: { tone: "default", label: "Đã gửi" },
  ACKNOWLEDGED: { tone: "default", label: "Đã xác nhận" },
  EXECUTING: { tone: "warning", label: "Đang thực thi" },
  COMPLETED: { tone: "success", label: "Hoàn thành" },
  FAILED: { tone: "destructive", label: "Thất bại" },
  EXPIRED: { tone: "muted", label: "Hết hạn" },
  ACTIVE: { tone: "success", label: "Hoạt động" },
  REVOKED: { tone: "destructive", label: "Đã thu hồi" },
  DISABLED: { tone: "muted", label: "Đã tắt" },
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
  if (role === "ADMIN") return <Badge variant="default">Quản trị viên</Badge>;
  if (role === "USER") return <Badge variant="secondary">Người dùng</Badge>;
  return <Badge variant="outline">Người xem</Badge>;
}
