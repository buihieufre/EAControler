"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, MonitorSmartphone, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState, ErrorState, LoadingRows } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiGet, errorMessage } from "@/lib/client/api";
import { formatMoney, relativeTime } from "@/lib/client/format";
import type { Paginated, TerminalItem, VpsListItem } from "@/lib/client/types";

const PAGE_SIZE = 25;

export default function TerminalsPage() {
  const [page, setPage] = useState(1);
  const [vpsId, setVpsId] = useState("ALL");
  const [status, setStatus] = useState("ALL");

  const vpsQuery = useQuery<Paginated<VpsListItem>>({
    queryKey: ["vps", "options"],
    queryFn: () => apiGet("/vps?page=1&pageSize=100"),
    staleTime: 60_000,
  });

  const query = useQuery<Paginated<TerminalItem>>({
    queryKey: ["terminals", page, vpsId, status],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (vpsId !== "ALL") params.set("vpsId", vpsId);
      if (status !== "ALL") params.set("status", status);
      return apiGet(`/terminals?${params.toString()}`);
    },
    placeholderData: (previous) => previous,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Terminals"
        description="MetaTrader 5 terminals discovered by agents and linked to trading accounts. Terminals are read-only here; account assignment happens through bot creation."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw className={query.isFetching ? "animate-spin" : undefined} />
            Refresh
          </Button>
        }
      />

      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Select
              value={vpsId}
              onValueChange={(value) => {
                setVpsId(value);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-full sm:w-60">
                <SelectValue placeholder="VPS" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All VPS servers</SelectItem>
                {vpsQuery.data?.items.map((vps) => (
                  <SelectItem key={vps.id} value={vps.id}>
                    {vps.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={status}
              onValueChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-full sm:w-40">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All statuses</SelectItem>
                <SelectItem value="ONLINE">Online</SelectItem>
                <SelectItem value="OFFLINE">Offline</SelectItem>
                <SelectItem value="ERROR">Error</SelectItem>
              </SelectContent>
            </Select>
            <span className="numeric ml-auto text-xs text-muted-foreground">
              {query.data ? `${query.data.total} terminal(s)` : null}
            </span>
          </div>

          {query.isPending ? (
            <LoadingRows rows={6} cols={6} />
          ) : query.isError ? (
            <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
          ) : query.data.items.length === 0 ? (
            <EmptyState
              icon={MonitorSmartphone}
              title="No terminals discovered"
              description="Install MetaTrader 5 on an enrolled VPS. The agent reports terminals from known install locations."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Terminal</TableHead>
                    <TableHead>VPS</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Current account</TableHead>
                    <TableHead className="text-right">Bots</TableHead>
                    <TableHead>Last seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {query.data.items.map((terminal) => (
                    <TableRow key={terminal.id}>
                      <TableCell>
                        <div className="font-mono text-xs">{terminal.terminalKey}</div>
                        <div className="max-w-[340px] truncate text-xs text-muted-foreground" title={terminal.path}>
                          {terminal.path}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Link
                          href={`/vps/${terminal.vps.id}`}
                          className="inline-flex items-center gap-1 text-sm hover:text-primary"
                        >
                          {terminal.vps.name}
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={terminal.status} />
                      </TableCell>
                      <TableCell className="text-xs">
                        {terminal.currentAccount ? (
                          <>
                            <div className="numeric font-medium">{terminal.currentAccount.login}</div>
                            <div className="text-muted-foreground">
                              {terminal.currentAccount.server} ·{" "}
                              {formatMoney(terminal.currentAccount.balance, terminal.currentAccount.currency)}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted-foreground">No account attached</span>
                        )}
                      </TableCell>
                      <TableCell className="numeric text-right">{terminal.botCount}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {relativeTime(terminal.lastSeenAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pagination
                page={page}
                pageSize={PAGE_SIZE}
                total={query.data.total}
                onPageChange={setPage}
                disabled={query.isFetching}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
