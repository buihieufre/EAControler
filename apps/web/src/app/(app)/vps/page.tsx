"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Eye, RefreshCw, Server, Search } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState, ErrorState, LoadingRows } from "@/components/app/states";
import { CreateVpsDialog } from "@/components/features/vps/create-vps-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { apiGet } from "@/lib/client/api";
import { relativeTime } from "@/lib/client/format";
import { useDebounced, useMe } from "@/lib/client/hooks";
import type { Paginated, VpsListItem } from "@/lib/client/types";

const PAGE_SIZE = 25;

export default function VpsPage() {
  const me = useMe();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const debouncedSearch = useDebounced(search);

  const query = useQuery<Paginated<VpsListItem>>({
    queryKey: ["vps", page, debouncedSearch, status],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (status !== "ALL") params.set("status", status);
      return apiGet(`/vps?${params.toString()}`);
    },
    placeholderData: (previous) => previous,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="VPS servers"
        description="Windows servers running the outbound bridge agent. Status is derived from the last agent heartbeat; stored ERROR state is preserved."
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
            {me.data?.role === "ADMIN" ? <CreateVpsDialog /> : null}
          </>
        }
      />

      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-xs">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Search name or hostname…"
                className="pl-8"
              />
            </div>
            <Select
              value={status}
              onValueChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-full sm:w-44">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All statuses</SelectItem>
                <SelectItem value="ONLINE">Online</SelectItem>
                <SelectItem value="DELAYED">Delayed</SelectItem>
                <SelectItem value="OFFLINE">Offline</SelectItem>
                <SelectItem value="ERROR">Error</SelectItem>
              </SelectContent>
            </Select>
            <span className="numeric ml-auto text-xs text-muted-foreground">
              {query.data ? `${query.data.total} server(s)` : null}
            </span>
          </div>

          {query.isPending ? (
            <LoadingRows rows={6} cols={6} />
          ) : query.isError ? (
            <ErrorState
              message={query.error instanceof Error ? query.error.message : undefined}
              onRetry={() => void query.refetch()}
            />
          ) : query.data.items.length === 0 ? (
            <EmptyState
              icon={Server}
              title="No VPS servers"
              description={
                me.data?.role === "ADMIN"
                  ? "Add a VPS, then generate an enrollment token for its agent."
                  : "No VPS is linked to the accounts you can access."
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Agent</TableHead>
                    <TableHead className="text-right">Terminals</TableHead>
                    <TableHead className="text-right">Accounts</TableHead>
                    <TableHead>Last seen</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {query.data.items.map((vps) => (
                    <TableRow key={vps.id}>
                      <TableCell>
                        <div className="font-medium">{vps.name}</div>
                        <div className="text-xs text-muted-foreground">{vps.hostname ?? "No hostname"}</div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={vps.status} />
                      </TableCell>
                      <TableCell>
                        {vps.agent ? (
                          <div className="text-xs">
                            <div className="font-mono">v{vps.agent.version ?? "?"}</div>
                            <div className="text-muted-foreground">{vps.agent.status}</div>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Not enrolled</span>
                        )}
                      </TableCell>
                      <TableCell className="numeric text-right">
                        {vps.connectedTerminalCount}/{vps.terminalCount}
                      </TableCell>
                      <TableCell className="numeric text-right">{vps.accountCount}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {relativeTime(vps.lastSeenAt)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/vps/${vps.id}`}>
                            <Eye />
                            View
                          </Link>
                        </Button>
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
