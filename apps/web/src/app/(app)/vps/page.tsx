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
        title="VPS"
        description="Các máy chủ Windows chạy agent cầu nối kết nối ra ngoài. Trạng thái suy từ heartbeat gần nhất của agent; trạng thái ERROR đã lưu được giữ nguyên."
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
                placeholder="Tìm tên hoặc hostname…"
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
                <SelectValue placeholder="Trạng thái" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Tất cả trạng thái</SelectItem>
                <SelectItem value="ONLINE">Trực tuyến</SelectItem>
                <SelectItem value="DELAYED">Kết nối chậm</SelectItem>
                <SelectItem value="OFFLINE">Ngoại tuyến</SelectItem>
                <SelectItem value="ERROR">Lỗi</SelectItem>
              </SelectContent>
            </Select>
            <span className="numeric ml-auto text-xs text-muted-foreground">
              {query.data ? `${query.data.total} VPS` : null}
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
              title="Chưa có VPS"
              description={
                me.data?.role === "ADMIN"
                  ? "Thêm một VPS, rồi tạo token enrol cho agent của nó."
                  : "Chưa có VPS nào gắn với các tài khoản bạn truy cập được."
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tên</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Agent</TableHead>
                    <TableHead className="text-right">Terminal</TableHead>
                    <TableHead className="text-right">Tài khoản</TableHead>
                    <TableHead>Hoạt động gần nhất</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {query.data.items.map((vps) => (
                    <TableRow key={vps.id}>
                      <TableCell>
                        <div className="font-medium">{vps.name}</div>
                        <div className="text-xs text-muted-foreground">{vps.hostname ?? "Chưa có hostname"}</div>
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
                          <span className="text-xs text-muted-foreground">Chưa enrol</span>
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
                            Xem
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
