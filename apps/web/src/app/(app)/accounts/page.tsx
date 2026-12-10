"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Eye, RefreshCw, Search, Wallet } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState, ErrorState, LoadingRows } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiGet, errorMessage } from "@/lib/client/api";
import { formatMoney, plClass } from "@/lib/client/format";
import { useDebounced } from "@/lib/client/hooks";
import type { AccountListItem, Paginated } from "@/lib/client/types";

const PAGE_SIZE = 25;

export default function AccountsPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounced(search);

  const query = useQuery<Paginated<AccountListItem>>({
    queryKey: ["accounts", page, debouncedSearch],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (debouncedSearch) params.set("search", debouncedSearch);
      return apiGet(`/accounts?${params.toString()}`);
    },
    placeholderData: (previous) => previous,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tài khoản giao dịch"
        description="Tài khoản được tạo khi cấu hình bot đầu tiên. Quyền truy cập và năng lực của bạn được kiểm tra ở server theo từng tài khoản."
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
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-xs">
              <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Tìm login, broker hoặc server…"
                className="pl-8"
              />
            </div>
            <span className="numeric ml-auto text-xs text-muted-foreground">
              {query.data ? `${query.data.total} tài khoản` : null}
            </span>
          </div>

          {query.isPending ? (
            <LoadingRows rows={6} cols={7} />
          ) : query.isError ? (
            <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
          ) : query.data.items.length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="Chưa có tài khoản giao dịch"
              description="Tạo bot để gắn một tài khoản MT5; tài khoản sẽ xuất hiện sau khi cấu hình bot đầu tiên."
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tài khoản</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead className="text-right">Số dư</TableHead>
                    <TableHead className="text-right">Equity</TableHead>
                    <TableHead className="text-right">Thả nổi</TableHead>
                    <TableHead>Terminal</TableHead>
                    <TableHead>Quyền</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {query.data.items.map((account) => (
                    <TableRow key={account.id}>
                      <TableCell>
                        <div className="numeric font-medium">{account.login}</div>
                        <div className="text-xs text-muted-foreground">
                          {account.broker} · {account.server}
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={account.status} />
                      </TableCell>
                      <TableCell className="numeric text-right">
                        {formatMoney(account.balance, account.currency)}
                      </TableCell>
                      <TableCell className="numeric text-right">
                        {formatMoney(account.equity, account.currency)}
                      </TableCell>
                      <TableCell className={`numeric text-right ${plClass(account.floatingPl)}`}>
                        {formatMoney(account.floatingPl, account.currency, { signed: true })}
                      </TableCell>
                      <TableCell className="text-xs">
                        {account.terminal ? (
                          <>
                            <div>{account.terminal.vpsName}</div>
                            <div className="font-mono text-muted-foreground">
                              {account.terminal.terminalKey}
                            </div>
                          </>
                        ) : (
                          <span className="text-muted-foreground">Chưa gắn</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex max-w-[220px] flex-wrap gap-1">
                          {account.capabilities.map((capability) => (
                            <Badge key={capability} variant="outline" className="text-[10px]">
                              {capability}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/accounts/${account.id}`}>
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
