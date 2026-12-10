"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Activity, Clock, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { StatCard } from "@/components/app/stat-card";
import { EmptyState, ErrorState, LoadingRows } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  formatMoney,
  formatNumber,
  formatPrice,
  orderTypeLabel,
  plClass,
  relativeTime,
  sideLabel,
} from "@/lib/client/format";
import type { AccountListItem, ExposureData, Paginated } from "@/lib/client/types";

export default function MonitorPage() {
  const [accountId, setAccountId] = useState("ALL");

  const accountsQuery = useQuery<Paginated<AccountListItem>>({
    queryKey: ["accounts", "options"],
    queryFn: () => apiGet("/accounts?page=1&pageSize=100"),
    staleTime: 60_000,
  });

  const query = useQuery<ExposureData>({
    queryKey: ["exposure", accountId],
    queryFn: () =>
      apiGet(`/positions${accountId !== "ALL" ? `?accountId=${encodeURIComponent(accountId)}` : ""}`),
    refetchInterval: 20_000,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Giám sát lệnh"
        description="Mọi vị thế đang mở và lệnh chờ trên các tài khoản bạn giám sát được. Mỗi snapshot đến từ terminal và được giới hạn theo quyền tài khoản."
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
            <Select
              value={accountId}
              onValueChange={setAccountId}
            >
              <SelectTrigger className="w-full sm:w-72">
                <SelectValue placeholder="Tài khoản" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Tất cả tài khoản truy cập được</SelectItem>
                {accountsQuery.data?.items.map((account) => (
                  <SelectItem key={account.id} value={account.id}>
                    {account.login} · {account.server}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">
              Snapshot được làm mới bởi báo cáo của agent và khi yêu cầu.
            </span>
          </div>

          {query.isPending ? (
            <LoadingRows rows={8} cols={7} />
          ) : query.isError ? (
            <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard
                  label="Vị thế đang mở"
                  value={query.data.summary.positionCount}
                  icon={Activity}
                />
                <StatCard
                  label="Lệnh chờ"
                  value={query.data.summary.pendingOrderCount}
                  icon={Clock}
                />
                <StatCard
                  label="Lãi/lỗ thả nổi"
                  value={
                    <span className={plClass(query.data.summary.floatingPl)}>
                      {formatMoney(query.data.summary.floatingPl, "USD", { signed: true })}
                    </span>
                  }
                  hint="Các loại tiền được cộng theo số terminal báo cáo"
                  tone={query.data.summary.floatingPl >= 0 ? "success" : "destructive"}
                />
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>Vị thế đang mở</CardTitle>
                  <CardDescription>Giới hạn theo phạm vi tài khoản đã chọn.</CardDescription>
                </CardHeader>
                <CardContent className="px-0 pb-0">
                  {query.data.positions.length === 0 ? (
                    <div className="px-5 pb-5">
                      <EmptyState title="Không có vị thế đang mở" description="Không tài khoản nào trong phạm vi đang có vị thế mở." />
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Tài khoản</TableHead>
                          <TableHead>Mã lệnh</TableHead>
                          <TableHead>Ký hiệu</TableHead>
                          <TableHead>Bot</TableHead>
                          <TableHead>Chiều</TableHead>
                          <TableHead className="text-right">Khối lượng</TableHead>
                          <TableHead className="text-right">Giá mở</TableHead>
                          <TableHead className="text-right">Giá hiện tại</TableHead>
                          <TableHead className="text-right">P&L</TableHead>
                          <TableHead className="text-right">Thời gian mở</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {query.data.positions.map((position) => (
                          <TableRow key={position.id}>
                            <TableCell className="numeric text-xs">{position.accountLogin ?? "—"}</TableCell>
                            <TableCell className="numeric font-mono text-xs">{position.ticket}</TableCell>
                            <TableCell className="font-medium">{position.symbol}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {position.botName ?? "Chưa gắn bot"}
                            </TableCell>
                            <TableCell>
                              <Badge variant={position.side === "BUY" ? "success" : "destructive"}>
                                {sideLabel(position.side)}
                              </Badge>
                            </TableCell>
                            <TableCell className="numeric text-right">{formatNumber(position.volume)}</TableCell>
                            <TableCell className="numeric text-right">{formatPrice(position.openPrice)}</TableCell>
                            <TableCell className="numeric text-right">{formatPrice(position.currentPrice)}</TableCell>
                            <TableCell className={`numeric text-right ${plClass(position.profit)}`}>
                              {formatMoney(position.profit, position.currency ?? "USD", { signed: true })}
                            </TableCell>
                            <TableCell className="text-right text-xs text-muted-foreground">
                              {relativeTime(position.openedAt)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Lệnh chờ</CardTitle>
                  <CardDescription>Các lệnh đang chờ khớp.</CardDescription>
                </CardHeader>
                <CardContent className="px-0 pb-0">
                  {query.data.pendingOrders.length === 0 ? (
                    <div className="px-5 pb-5">
                      <EmptyState title="Không có lệnh chờ" />
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Tài khoản</TableHead>
                          <TableHead>Mã lệnh</TableHead>
                          <TableHead>Ký hiệu</TableHead>
                          <TableHead>Bot</TableHead>
                          <TableHead>Loại</TableHead>
                          <TableHead className="text-right">Khối lượng</TableHead>
                          <TableHead className="text-right">Giá</TableHead>
                          <TableHead className="text-right">Thời gian đặt</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {query.data.pendingOrders.map((order) => (
                          <TableRow key={order.id}>
                            <TableCell className="numeric text-xs">
                              {order.accountLogin ?? "—"}
                            </TableCell>
                            <TableCell className="numeric font-mono text-xs">{order.ticket}</TableCell>
                            <TableCell>{order.symbol}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {order.botName ?? "Chưa gắn bot"}
                            </TableCell>
                            <TableCell className="text-xs">{orderTypeLabel(order.orderType).replaceAll("_", " ")}</TableCell>
                            <TableCell className="numeric text-right">{formatNumber(order.volume)}</TableCell>
                            <TableCell className="numeric text-right">{formatPrice(order.price)}</TableCell>
                            <TableCell className="text-right text-xs text-muted-foreground">
                              {relativeTime(order.placedAt)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>

              <p className="text-xs text-muted-foreground">
                Cần điều khiển từng bot? Mở một bot trong{" "}
                <Link href="/bots" className="text-primary hover:underline">
                  Bot
                </Link>
                .
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
