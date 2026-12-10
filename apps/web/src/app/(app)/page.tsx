"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import {
  Activity,
  Bot as BotIcon,
  RefreshCw,
  Server,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PageHeader } from "@/components/app/page-header";
import { StatCard } from "@/components/app/stat-card";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState, ErrorState, LoadingCards } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { apiGet, errorMessage } from "@/lib/client/api";
import {
  formatDateShort,
  formatMoney,
  formatNumber,
  plClass,
  relativeTime,
  sideLabel,
} from "@/lib/client/format";
import type { DashboardData } from "@/lib/client/types";

export default function DashboardPage() {
  const query = useQuery<DashboardData>({
    queryKey: ["dashboard"],
    queryFn: () => apiGet("/dashboard"),
    refetchInterval: 30_000,
  });

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <PageHeader title="Tổng quan" description="Sức khoẻ hệ thống và tổng quan giao dịch." />
        <LoadingCards count={4} />
        <Skeleton className="h-[320px] w-full" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Tổng quan" />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const data = query.data;
  const daily = data.accounts.dailyPl;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tổng quan"
        description="Sức khoẻ hệ thống và tổng quan giao dịch. Số liệu lấy từ PostgreSQL và tự cập nhật khi gateway báo thay đổi."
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="VPS trực tuyến"
          value={`${data.vps.online}/${data.vps.total}`}
          hint={
            <span>
              {data.vps.delayed} kết nối chậm · {data.vps.offline} ngoại tuyến
            </span>
          }
          icon={Server}
          tone={data.vps.offline > 0 ? "warning" : "success"}
        />
        <StatCard
          label="Equity tài khoản"
          value={formatMoney(data.accounts.equity, "USD", { compact: true })}
          hint={
            <span className={plClass(daily)}>
              Hôm nay {formatMoney(daily, "USD", { signed: true })}
              {data.accounts.currencies.length > 1
                ? ` · ${data.accounts.currencies.join(" + ")} → USD`
                : null}
            </span>
          }
          icon={Wallet}
        />
        <StatCard
          label="Bot đang chạy"
          value={`${data.bots.running}/${data.bots.total}`}
          hint={
            <span>
              {data.bots.paused} tạm dừng · {data.bots.stopped} đã dừng · {data.bots.offline} ngoại tuyến
            </span>
          }
          icon={BotIcon}
          tone={data.bots.error > 0 ? "destructive" : "default"}
        />
        <StatCard
          label="Lãi/lỗ thả nổi"
          value={
            <span className={plClass(data.accounts.floatingPl)}>
              {formatMoney(data.accounts.floatingPl, "USD", { signed: true })}
            </span>
          }
          hint={`Ký quỹ ${formatMoney(data.accounts.margin, "USD", { compact: true })} · Khả dụng ${formatMoney(
            data.accounts.freeMargin,
            "USD",
            { compact: true },
          )}`}
          icon={data.accounts.floatingPl >= 0 ? TrendingUp : TrendingDown}
          tone={data.accounts.floatingPl >= 0 ? "success" : "destructive"}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Lãi/lỗ đã chốt</CardTitle>
            <CardDescription>Kết quả thực lãi/lỗ ròng theo ngày, 14 ngày qua.</CardDescription>
          </CardHeader>
          <CardContent className="h-[280px] pt-1">
            {data.chart.length === 0 ? (
              <EmptyState title="Chưa có lệnh đã đóng" description="Biểu đồ sẽ hiện khi có lệnh được ghi nhận." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="pnlFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="hsl(199 89% 55%)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="hsl(199 89% 55%)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(217 33% 18%)" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(value: string) => value.slice(5)}
                    tick={{ fill: "hsl(215 20% 62%)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: "hsl(215 20% 62%)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={60}
                    tickFormatter={(value: number) => formatMoney(value, "USD", { compact: true })}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "hsl(222 45% 9%)",
                      border: "1px solid hsl(217 33% 18%)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                    labelStyle={{ color: "hsl(215 20% 62%)" }}
                    formatter={(value: number | string) => [
                      formatMoney(Number(value), "USD", { signed: true }),
                      "Lãi/lỗ ròng",
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="profit"
                    stroke="hsl(199 89% 55%)"
                    strokeWidth={2}
                    fill="url(#pnlFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Hoạt động gần đây</CardTitle>
            <CardDescription>Các sự kiện nhật ký và lệnh mới nhất trong phạm vi của bạn.</CardDescription>
          </CardHeader>
          <CardContent>
            {data.recentEvents.length === 0 ? (
              <EmptyState title="Chưa có hoạt động gần đây" description="Thao tác và lệnh sẽ xuất hiện tại đây." />
            ) : (
              <ul className="space-y-3">
                {data.recentEvents.map((event) => (
                  <li key={`${event.type}-${event.id}`} className="flex items-start gap-3">
                    <span className="mt-1 rounded-md border border-border bg-muted/50 p-1.5 text-muted-foreground">
                      <Activity className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">
                        <span className="font-medium">{event.title}</span>
                        <span className="text-muted-foreground"> · {event.detail}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {event.actor} · {relativeTime(event.createdAt)}
                      </p>
                    </div>
                    <StatusBadge status={event.type === "AUDIT" ? "COMPLETED" : "PENDING"} label={event.type === "AUDIT" ? "Nhật ký" : "Lệnh"} />
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle>Lệnh đã đóng gần đây</CardTitle>
            <CardDescription>Kết quả mới nhất trên các tài khoản bạn truy cập được.</CardDescription>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/trades">Xem lịch sử</Link>
          </Button>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {data.recentTrades.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState title="Chưa ghi nhận lệnh" description="Các lệnh đã đóng sẽ xuất hiện tại đây." />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mã lệnh</TableHead>
                  <TableHead>Ký hiệu</TableHead>
                  <TableHead>Chiều</TableHead>
                  <TableHead className="text-right">Khối lượng</TableHead>
                  <TableHead className="text-right">Lãi/lỗ</TableHead>
                  <TableHead>Tài khoản</TableHead>
                  <TableHead>Bot</TableHead>
                  <TableHead className="text-right">Thời gian đóng</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.recentTrades.map((trade) => (
                  <TableRow key={trade.id}>
                    <TableCell className="numeric font-mono text-xs">{trade.ticket}</TableCell>
                    <TableCell className="font-medium">{trade.symbol}</TableCell>
                    <TableCell>
                      <StatusBadge
                        status={trade.side === "BUY" ? "COMPLETED" : "ERROR"}
                        label={sideLabel(trade.side)}
                      />
                    </TableCell>
                    <TableCell className="numeric text-right">{formatNumber(trade.volume)}</TableCell>
                    <TableCell className={`numeric text-right ${plClass(trade.profit)}`}>
                      {formatMoney(trade.profit, trade.currency, { signed: true })}
                    </TableCell>
                    <TableCell className="numeric text-xs">{trade.accountLogin}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{trade.botName ?? "—"}</TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">
                      {formatDateShort(trade.closedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
