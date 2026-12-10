"use client";

import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Cpu,
  KeyRound,
  MemoryStick,
  RefreshCw,
  ServerOff,
  ShieldOff,
  Terminal,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { StatCard } from "@/components/app/stat-card";
import { StatusBadge } from "@/components/app/status-badge";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState, ErrorState } from "@/components/app/states";
import { EnrollmentDialog } from "@/components/features/vps/enrollment-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiDelete, apiGet, apiPost, errorMessage } from "@/lib/client/api";
import { formatDate, formatNumber, relativeTime } from "@/lib/client/format";
import { useMe } from "@/lib/client/hooks";
import type { VpsDetail } from "@/lib/client/types";

export default function VpsDetailPage() {
  const { vpsId } = useParams<{ vpsId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();
  const isAdmin = me.data?.role === "ADMIN";

  const query = useQuery<VpsDetail>({
    queryKey: ["vps", vpsId],
    queryFn: () => apiGet(`/vps/${vpsId}`),
    refetchInterval: 30_000,
  });

  async function revokeAgent() {
    await apiPost(`/vps/${vpsId}/revoke-agent`);
    await queryClient.invalidateQueries({ queryKey: ["vps"] });
    toast.success("Đã thu hồi agent", { description: "Token của agent không kết nối được nữa." });
  }

  async function deleteVps() {
    await apiDelete(`/vps/${vpsId}`);
    await queryClient.invalidateQueries({ queryKey: ["vps"] });
    toast.success("Đã xoá VPS");
    router.push("/vps");
  }

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="VPS" backHref="/vps" />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const vps = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={vps.name}
        backHref="/vps"
        backLabel="Tất cả VPS"
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={vps.status} />
            <span>{vps.hostname ?? "Chưa có hostname"}</span>
            <span>· Hoạt động {relativeTime(vps.lastSeenAt)}</span>
          </span>
        }
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw className={query.isFetching ? "animate-spin" : undefined} />
              Làm mới
            </Button>
            {isAdmin ? (
              <>
                <EnrollmentDialog vpsId={vps.id} vpsName={vps.name} />
                {vps.agent && vps.agent.status === "ACTIVE" ? (
                  <ConfirmDialog
                    trigger={
                      <Button variant="outline" size="sm">
                        <ShieldOff />
                        Thu hồi agent
                      </Button>
                    }
                    title="Thu hồi agent này?"
                    description="Thông tin đăng nhập của agent ngừng hoạt động ngay. VPS và các terminal vẫn còn trên nền tảng. Cần enrol lại để kết nối."
                    confirmLabel="Thu hồi agent"
                    destructive
                    onConfirm={revokeAgent}
                  />
                ) : null}
                <ConfirmDialog
                  trigger={
                    <Button variant="outline" size="sm" className="text-red-400">
                      <Trash2 />
                      Xoá
                    </Button>
                  }
                  title="Xoá VPS này?"
                  description="VPS bị xoá mềm, agent bị thu hồi và bị loại khỏi các màn hình vận hành. Lịch sử lệnh và nhật ký vẫn được giữ."
                  confirmLabel="Xoá VPS"
                  destructive
                  onConfirm={deleteVps}
                />
              </>
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Agent"
          value={vps.agent ? (vps.agent.status === "ACTIVE" ? "Hoạt động" : vps.agent.status) : "Chưa enrol"}
          hint={vps.agent?.version ? `Phiên bản ${vps.agent.version}` : "Chưa có agent nào enrol"}
          icon={KeyRound}
          tone={vps.agent?.status === "ACTIVE" ? "success" : "warning"}
        />
        <StatCard
          label="Terminal"
          value={vps.terminals.length}
          hint={`${vps.terminals.filter((terminal) => terminal.status === "ONLINE").length} trực tuyến`}
          icon={Terminal}
        />
        <StatCard
          label="CPU"
          value={vps.cpuPercent === null ? "—" : `${formatNumber(vps.cpuPercent, 1)}%`}
          hint={vps.os ?? "Chưa báo cáo OS"}
          icon={Cpu}
        />
        <StatCard
          label="Bộ nhớ"
          value={vps.memoryPercent === null ? "—" : `${formatNumber(vps.memoryPercent, 1)}%`}
          hint={vps.agent?.lastIp ?? "Chưa ghi IP"}
          icon={MemoryStick}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Chi tiết agent</CardTitle>
            <CardDescription>Thông tin kết nối ra ngoài và trạng thái enrol.</CardDescription>
          </CardHeader>
          <CardContent>
            {vps.agent ? (
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <Detail label="Tên agent" value={vps.agent.name} />
                <Detail label="Trạng thái" value={<StatusBadge status={vps.agent.status} />} />
                <Detail label="Phiên bản" value={vps.agent.version ?? "—"} />
                <Detail label="Protocol" value={vps.agent.protocolVersion ? `v${vps.agent.protocolVersion}` : "—"} />
                <Detail label="IP gần nhất" value={vps.agent.lastIp ?? "—"} />
                <Detail label="Heartbeat cuối" value={relativeTime(vps.agent.lastSeenAt)} />
                <Detail label="Enrol lúc" value={formatDate(vps.agent.enrolledAt)} />
                <Detail label="Thu hồi lúc" value={vps.agent.revokedAt ? formatDate(vps.agent.revokedAt) : "—"} />
              </dl>
            ) : (
              <EmptyState
                icon={ServerOff}
                title="Chưa enrol agent"
                description="Tạo token enrol và chạy agent trên VPS này."
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Ghi chú VPS</CardTitle>
            <CardDescription>Tạo lúc {formatDate(vps.createdAt)}</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
              {vps.notes?.trim() || "Chưa thêm ghi chú."}
            </p>
            <div className="mt-4 space-y-1 text-xs text-muted-foreground">
              <p>OS: {vps.os ?? "chưa báo cáo"}</p>
              <p>VPS ID: <span className="font-mono">{vps.id}</span></p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Terminal trên VPS này</CardTitle>
          <CardDescription>
            Do agent phát hiện. Một terminal dùng được sau khi được duyệt hoặc gắn với một tài
            khoản.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {vps.terminals.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState
                icon={Terminal}
                title="Chưa phát hiện terminal nào"
                description="Agent quét các vị trí cài đặt đã biết và báo cáo những gì tìm thấy."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Terminal key</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead>Tài khoản</TableHead>
                  <TableHead>Phiên bản</TableHead>
                  <TableHead className="text-right">Bot</TableHead>
                  <TableHead>Hoạt động gần nhất</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {vps.terminals.map((terminal) => (
                  <TableRow key={terminal.id}>
                    <TableCell className="font-mono text-xs">{terminal.terminalKey}</TableCell>
                    <TableCell>
                      <StatusBadge status={terminal.status} />
                    </TableCell>
                    <TableCell className="text-xs">
                      {terminal.currentAccount ? (
                        <>
                          <div className="numeric">{terminal.currentAccount.login}</div>
                          <div className="text-muted-foreground">{terminal.currentAccount.server}</div>
                        </>
                      ) : (
                        <span className="text-muted-foreground">Không có</span>
                      )}
                    </TableCell>
                    <TableCell className="numeric text-xs">{terminal.version ?? "—"}</TableCell>
                    <TableCell className="numeric text-right">{terminal.botCount}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {relativeTime(terminal.lastSeenAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Lệnh gần đây</CardTitle>
            <CardDescription>Các lệnh đi qua VPS này.</CardDescription>
          </CardHeader>
          <CardContent>
            {vps.recentCommands.length === 0 ? (
              <EmptyState title="Chưa có lệnh nào" description="Các lệnh gửi tới bot trên VPS này sẽ hiển thị ở đây." />
            ) : (
              <ul className="space-y-2">
                {vps.recentCommands.map((command) => (
                  <li
                    key={command.id}
                    className="flex items-center justify-between gap-3 rounded-md border border-border/60 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm">
                        {command.type.replaceAll("_", " ")}
                        <span className="text-muted-foreground"> · {command.botName ?? "Bot"}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">{relativeTime(command.createdAt)}</p>
                    </div>
                    <StatusBadge status={command.state} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Nhật ký agent gần đây</CardTitle>
            <CardDescription>Cảnh báo và lỗi do agent báo cáo.</CardDescription>
          </CardHeader>
          <CardContent>
            {vps.logs.length === 0 ? (
              <EmptyState title="Không có nhật ký" description="Chẩn đoán của agent sẽ hiển thị ở đây." />
            ) : null}
            {vps.logs.length > 0 ? (
              <ul className="max-h-72 space-y-2 overflow-y-auto pr-1 scrollbar-thin">
                {vps.logs.map((log) => (
                  <li key={log.id} className="rounded-md border border-border/60 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono uppercase text-muted-foreground">{log.level}</span>
                      <span className="text-muted-foreground">{relativeTime(log.createdAt)}</span>
                    </div>
                    <p className="mt-1 break-words text-foreground/90">{log.message}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm">{value}</dd>
    </div>
  );
}
