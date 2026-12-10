"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, ScrollText, Search } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { EmptyState, ErrorState, LoadingRows } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { formatDate, relativeTime } from "@/lib/client/format";
import { useDebounced } from "@/lib/client/hooks";
import type { AuditItem, Paginated } from "@/lib/client/types";

const PAGE_SIZE = 50;

export default function AuditPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("ALL");
  const [resourceType, setResourceType] = useState("");
  const debouncedResource = useDebounced(resourceType);

  const actionsQuery = useQuery<string[]>({
    queryKey: ["audit-actions"],
    queryFn: () => apiGet("/audit/actions"),
    staleTime: 120_000,
  });

  const query = useQuery<Paginated<AuditItem>>({
    queryKey: ["audit", page, action, debouncedResource],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (action !== "ALL") params.set("action", action);
      if (debouncedResource.trim()) params.set("resourceType", debouncedResource.trim());
      return apiGet(`/audit?${params.toString()}`);
    },
    placeholderData: (previous) => previous,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Nhật ký"
        description="Mọi thao tác đặc quyền đều được ghi ở server kèm người thực hiện, tài nguyên và metadata của request. Nhật ký chỉ thêm, không sửa, và giới hạn trong nhóm này."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            <RefreshCw className={query.isFetching ? "animate-spin" : undefined} />
            Làm mới
          </Button>
        }
      />

      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="w-full space-y-1.5 sm:w-64">
              <Label className="text-xs text-muted-foreground">Thao tác</Label>
              <Select
                value={action}
                onValueChange={(value) => {
                  setAction(value);
                  setPage(1);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Tất cả thao tác" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">Tất cả thao tác</SelectItem>
                  {actionsQuery.data?.map((value) => (
                    <SelectItem key={value} value={value}>
                      {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="w-full space-y-1.5 sm:w-56">
              <Label className="text-xs text-muted-foreground">Loại tài nguyên</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={resourceType}
                  onChange={(event) => {
                    setResourceType(event.target.value);
                    setPage(1);
                  }}
                  placeholder="bot, user, vps…"
                  className="pl-8"
                />
              </div>
            </div>
            <span className="numeric ml-auto text-xs text-muted-foreground">
              {query.data ? `${query.data.total} bản ghi` : null}
            </span>
          </div>

          {query.isPending ? (
            <LoadingRows rows={10} cols={6} />
          ) : query.isError ? (
            <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
          ) : query.data.items.length === 0 ? (
            <EmptyState
              icon={ScrollText}
              title="Không có bản ghi nhật ký khớp"
              description="Các thao tác như đăng nhập, đổi người dùng và phân quyền, tạo bot và lệnh đều được ghi ở đây."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Thời gian</TableHead>
                    <TableHead>Thao tác</TableHead>
                    <TableHead>Tài nguyên</TableHead>
                    <TableHead>Người thực hiện</TableHead>
                    <TableHead>Nguồn</TableHead>
                    <TableHead>Chi tiết</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {query.data.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        <div>{formatDate(item.createdAt)}</div>
                        <div>{relativeTime(item.createdAt)}</div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {item.action}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium">{item.resourceType}</div>
                        {item.resourceId ? (
                          <div className="max-w-[160px] truncate font-mono text-muted-foreground" title={item.resourceId}>
                            {item.resourceId}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs">
                        {item.actor ? (
                          <>
                            <div>{item.actor.name}</div>
                            <div className="text-muted-foreground">{item.actor.email}</div>
                          </>
                        ) : (
                          <span className="text-muted-foreground">Hệ thống</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        <div>{item.ip ?? "—"}</div>
                        {item.userAgent ? (
                          <div className="max-w-[200px] truncate" title={item.userAgent}>
                            {item.userAgent}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="max-w-[320px] text-xs">
                        {item.metadata === null || item.metadata === undefined ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <code
                            className="block max-h-16 overflow-y-auto whitespace-pre-wrap break-words rounded bg-muted/50 p-1.5 font-mono text-[10px] scrollbar-thin"
                            title={JSON.stringify(item.metadata)}
                          >
                            {JSON.stringify(item.metadata, null, 0)}
                          </code>
                        )}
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
