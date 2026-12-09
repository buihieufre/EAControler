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
    toast.success("Agent revoked", { description: "The agent token can no longer connect." });
  }

  async function deleteVps() {
    await apiDelete(`/vps/${vpsId}`);
    await queryClient.invalidateQueries({ queryKey: ["vps"] });
    toast.success("VPS removed");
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
        backLabel="All VPS servers"
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={vps.status} />
            <span>{vps.hostname ?? "No hostname"}</span>
            <span>· Last seen {relativeTime(vps.lastSeenAt)}</span>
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
              Refresh
            </Button>
            {isAdmin ? (
              <>
                <EnrollmentDialog vpsId={vps.id} vpsName={vps.name} />
                {vps.agent && vps.agent.status === "ACTIVE" ? (
                  <ConfirmDialog
                    trigger={
                      <Button variant="outline" size="sm">
                        <ShieldOff />
                        Revoke agent
                      </Button>
                    }
                    title="Revoke this agent?"
                    description="The agent credential stops working immediately. The VPS and its terminals remain in the platform. Re-enrollment is required to reconnect."
                    confirmLabel="Revoke agent"
                    destructive
                    onConfirm={revokeAgent}
                  />
                ) : null}
                <ConfirmDialog
                  trigger={
                    <Button variant="outline" size="sm" className="text-red-400">
                      <Trash2 />
                      Delete
                    </Button>
                  }
                  title="Delete this VPS?"
                  description="The VPS is soft-deleted, its agent is revoked, and it is removed from operational views. Historical commands and audit records are retained."
                  confirmLabel="Delete VPS"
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
          value={vps.agent ? (vps.agent.status === "ACTIVE" ? "Active" : vps.agent.status) : "Not enrolled"}
          hint={vps.agent?.version ? `Version ${vps.agent.version}` : "No agent has enrolled yet"}
          icon={KeyRound}
          tone={vps.agent?.status === "ACTIVE" ? "success" : "warning"}
        />
        <StatCard
          label="Terminals"
          value={vps.terminals.length}
          hint={`${vps.terminals.filter((terminal) => terminal.status === "ONLINE").length} online`}
          icon={Terminal}
        />
        <StatCard
          label="CPU"
          value={vps.cpuPercent === null ? "—" : `${formatNumber(vps.cpuPercent, 1)}%`}
          hint={vps.os ?? "OS not reported"}
          icon={Cpu}
        />
        <StatCard
          label="Memory"
          value={vps.memoryPercent === null ? "—" : `${formatNumber(vps.memoryPercent, 1)}%`}
          hint={vps.agent?.lastIp ?? "No IP recorded"}
          icon={MemoryStick}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Agent details</CardTitle>
            <CardDescription>Outbound connection metadata and enrollment state.</CardDescription>
          </CardHeader>
          <CardContent>
            {vps.agent ? (
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <Detail label="Agent name" value={vps.agent.name} />
                <Detail label="Status" value={<StatusBadge status={vps.agent.status} />} />
                <Detail label="Version" value={vps.agent.version ?? "—"} />
                <Detail label="Protocol" value={vps.agent.protocolVersion ? `v${vps.agent.protocolVersion}` : "—"} />
                <Detail label="Last IP" value={vps.agent.lastIp ?? "—"} />
                <Detail label="Last heartbeat" value={relativeTime(vps.agent.lastSeenAt)} />
                <Detail label="Enrolled" value={formatDate(vps.agent.enrolledAt)} />
                <Detail label="Revoked" value={vps.agent.revokedAt ? formatDate(vps.agent.revokedAt) : "—"} />
              </dl>
            ) : (
              <EmptyState
                icon={ServerOff}
                title="No agent enrolled"
                description="Generate an enrollment token and run the agent on this VPS."
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>VPS notes</CardTitle>
            <CardDescription>Created {formatDate(vps.createdAt)}</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">
              {vps.notes?.trim() || "No notes have been added."}
            </p>
            <div className="mt-4 space-y-1 text-xs text-muted-foreground">
              <p>OS: {vps.os ?? "not reported"}</p>
              <p>VPS ID: <span className="font-mono">{vps.id}</span></p>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Terminals on this VPS</CardTitle>
          <CardDescription>
            Discovered by the agent. A terminal becomes usable after it is approved or linked to an
            account.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {vps.terminals.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState
                icon={Terminal}
                title="No terminals discovered"
                description="The agent scans known install locations and reports what it finds."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Terminal key</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Version</TableHead>
                  <TableHead className="text-right">Bots</TableHead>
                  <TableHead>Last seen</TableHead>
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
                        <span className="text-muted-foreground">None</span>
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
            <CardTitle>Recent commands</CardTitle>
            <CardDescription>Commands routed through this VPS.</CardDescription>
          </CardHeader>
          <CardContent>
            {vps.recentCommands.length === 0 ? (
              <EmptyState title="No commands yet" description="Commands issued to bots on this VPS appear here." />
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
            <CardTitle>Recent agent logs</CardTitle>
            <CardDescription>Warnings and errors reported by the agent.</CardDescription>
          </CardHeader>
          <CardContent>
            {vps.logs.length === 0 ? (
              <EmptyState title="No logs" description="Agent diagnostics will appear here." />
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
