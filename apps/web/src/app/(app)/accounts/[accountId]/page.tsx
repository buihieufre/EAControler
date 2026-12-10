"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Bot as BotIcon, RefreshCw, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { PageHeader } from "@/components/app/page-header";
import { StatCard } from "@/components/app/stat-card";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState, ErrorState } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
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
import { apiDelete, apiGet, errorMessage } from "@/lib/client/api";
import {
  formatDateShort,
  formatMoney,
  formatNumber,
  formatPrice,
  orderTypeLabel,
  plClass,
  relativeTime,
  sideLabel,
} from "@/lib/client/format";
import { useMe } from "@/lib/client/hooks";
import type { AccountDetail } from "@/lib/client/types";

export default function AccountDetailPage() {
  const { accountId } = useParams<{ accountId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();
  const isAdmin = me.data?.role === "ADMIN";
  const query = useQuery<AccountDetail>({
    queryKey: ["account", accountId],
    queryFn: () => apiGet(`/accounts/${accountId}`),
    refetchInterval: 30_000,
  });

  async function deleteAccount() {
    await apiDelete(`/accounts/${accountId}`);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["accounts"] }),
      queryClient.invalidateQueries({ queryKey: ["bots"] }),
    ]);
    toast.success("Đã xoá tài khoản và các bot gắn kèm");
    router.push("/accounts");
  }

  async function deleteBot(botId: string, name: string) {
    await apiDelete(`/bots/${botId}`);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["account", accountId] }),
      queryClient.invalidateQueries({ queryKey: ["accounts"] }),
      queryClient.invalidateQueries({ queryKey: ["bots"] }),
    ]);
    toast.success(`Đã xoá bot ${name}`);
  }

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Tài khoản" backHref="/accounts" />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const account = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Tài khoản ${account.login}`}
        backHref="/accounts"
        backLabel="Tất cả tài khoản"
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>
              {account.broker} · {account.server} · {account.currency} · 1:{account.leverage}
            </span>
            <span>· Cập nhật {relativeTime(account.lastUpdateAt)}</span>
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
              <ConfirmDialog
                trigger={
                  <Button variant="outline" size="sm" className="text-red-400">
                    <Trash2 />
                    Xoá tài khoản
                  </Button>
                }
                title="Xoá tài khoản này?"
                description={
                  <span>
                    Tài khoản {account.login} ({account.broker} · {account.server}) cùng mọi bot gắn
                    với tài khoản sẽ bị xoá vĩnh viễn khỏi nền tảng
                    {account.bots.length > 0
                      ? `: ${account.bots.map((bot) => bot.name).join(", ")}. `
                      : ". "}
                    Lịch sử vị thế và lệnh đã đóng của tài khoản cũng bị xoá. Lệnh đang mở trên MT5
                    không bị đóng — hãy gỡ EA hoặc đóng lệnh trước nếu cần. Hành động này không hoàn
                    tác được.
                  </span>
                }
                confirmLabel="Xoá tài khoản"
                destructive
                onConfirm={deleteAccount}
              />
            ) : null}
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Số dư"
          value={formatMoney(account.balance, account.currency)}
          hint={`Margin ${formatMoney(account.margin, account.currency, { compact: true })}`}
          icon={Wallet}
        />
        <StatCard
          label="Equity"
          value={formatMoney(account.equity, account.currency)}
          hint={`Free margin ${formatMoney(account.freeMargin, account.currency, { compact: true })}`}
          icon={Activity}
        />
        <StatCard
          label="Lãi/lỗ thả nổi"
          value={
            <span className={plClass(account.floatingPl)}>
              {formatMoney(account.floatingPl, account.currency, { signed: true })}
            </span>
          }
          hint={`${account.positions.length} vị thế đang mở`}
          icon={Activity}
          tone={account.floatingPl >= 0 ? "success" : "destructive"}
        />
        <StatCard
          label="Bot"
          value={account.bots.length}
          hint={`${account.recentTrades.length} lệnh đã đóng gần đây`}
          icon={BotIcon}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Quyền hiệu lực</CardTitle>
          <CardDescription>
            Đây là quyền của bạn trên tài khoản này sau khi áp quy tắc theo vai trò. Mọi lệnh đều
            được kiểm tra theo danh sách này ở server.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-1.5">
          {account.capabilities.map((capability) => (
            <Badge key={capability} variant="secondary">
              {capability}
            </Badge>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Bot trên tài khoản này</CardTitle>
          <CardDescription>Mỗi bot gắn với một ký hiệu và một magic number duy nhất.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {account.bots.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState icon={BotIcon} title="Chưa có bot" description="Chưa cấu hình bot nào cho tài khoản này." />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tên</TableHead>
                  <TableHead>Ký hiệu</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="text-right">Magic</TableHead>
                  {isAdmin ? <TableHead className="text-right">Thao tác</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {account.bots.map((bot) => (
                  <TableRow key={bot.id}>
                    <TableCell>
                      <Link href={`/bots/${bot.id}`} className="font-medium hover:text-primary">
                        {bot.name}
                      </Link>
                    </TableCell>
                    <TableCell>{bot.symbol}</TableCell>
                    <TableCell>
                      <StatusBadge status={bot.actualState} />
                    </TableCell>
                    <TableCell className="numeric text-right font-mono text-xs">{bot.magicNumber}</TableCell>
                    {isAdmin ? (
                      <TableCell className="text-right">
                        <ConfirmDialog
                          trigger={
                            <Button variant="ghost" size="sm" className="text-red-400">
                              <Trash2 />
                              Xoá
                            </Button>
                          }
                          title="Xoá bot này?"
                          description={
                            <span>
                              Bot {bot.name} ({bot.symbol} · magic {bot.magicNumber}) sẽ bị xoá vĩnh
                              viễn khỏi nền tảng. Tài khoản {account.login} vẫn còn. Lệnh đang mở trên
                              MT5 của bot này không bị đóng — hãy gỡ EA hoặc đóng lệnh trước nếu cần.
                              Hành động này không hoàn tác được.
                            </span>
                          }
                          confirmLabel="Xoá bot"
                          destructive
                          onConfirm={() => deleteBot(bot.id, bot.name)}
                        />
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Vị thế đang mở</CardTitle>
            <CardDescription>Snapshot từ báo cáo mới nhất của agent.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-0">
            {account.positions.length === 0 ? (
              <div className="px-5 pb-5">
                <EmptyState title="Không có vị thế đang mở" description="Tài khoản này không có vị thế mở." />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mã lệnh</TableHead>
                    <TableHead>Ký hiệu</TableHead>
                    <TableHead>Chiều</TableHead>
                    <TableHead className="text-right">Khối lượng</TableHead>
                    <TableHead className="text-right">Giá mở</TableHead>
                    <TableHead className="text-right">Hiện tại</TableHead>
                    <TableHead className="text-right">P&L</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {account.positions.map((position) => (
                    <TableRow key={position.id}>
                      <TableCell className="numeric font-mono text-xs">{position.ticket}</TableCell>
                      <TableCell className="font-medium">{position.symbol}</TableCell>
                      <TableCell>
                        <Badge variant={position.side === "BUY" ? "success" : "destructive"}>
                          {sideLabel(position.side)}
                        </Badge>
                      </TableCell>
                      <TableCell className="numeric text-right">{formatNumber(position.volume)}</TableCell>
                      <TableCell className="numeric text-right">{formatPrice(position.openPrice)}</TableCell>
                      <TableCell className="numeric text-right">{formatPrice(position.currentPrice)}</TableCell>
                      <TableCell className={`numeric text-right ${plClass(position.profit)}`}>
                        {formatMoney(position.profit, account.currency, { signed: true })}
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
            <CardDescription>Các lệnh chờ do terminal báo cáo.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-0">
            {account.pendingOrders.length === 0 ? (
              <div className="px-5 pb-5">
                <EmptyState title="Không có lệnh chờ" />
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Mã lệnh</TableHead>
                    <TableHead>Ký hiệu</TableHead>
                    <TableHead>Loại</TableHead>
                    <TableHead className="text-right">Khối lượng</TableHead>
                    <TableHead className="text-right">Giá</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {account.pendingOrders.map((order) => (
                    <TableRow key={order.id}>
                      <TableCell className="numeric font-mono text-xs">{order.ticket}</TableCell>
                      <TableCell>{order.symbol}</TableCell>
                      <TableCell className="text-xs">{orderTypeLabel(order.orderType).replaceAll("_", " ")}</TableCell>
                      <TableCell className="numeric text-right">{formatNumber(order.volume)}</TableCell>
                      <TableCell className="numeric text-right">{formatPrice(order.price)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Lệnh đã đóng gần đây</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {account.recentTrades.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState title="Không có lệnh đã đóng" />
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
                  <TableHead>Bot</TableHead>
                  <TableHead className="text-right">Thời gian đóng</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {account.recentTrades.map((trade) => (
                  <TableRow key={trade.id}>
                    <TableCell className="numeric font-mono text-xs">{trade.ticket}</TableCell>
                    <TableCell>{trade.symbol}</TableCell>
                    <TableCell>
                      <Badge variant={trade.side === "BUY" ? "success" : "destructive"}>{sideLabel(trade.side)}</Badge>
                    </TableCell>
                    <TableCell className="numeric text-right">{formatNumber(trade.volume)}</TableCell>
                    <TableCell className={`numeric text-right ${plClass(trade.profit)}`}>
                      {formatMoney(trade.profit, account.currency, { signed: true })}
                    </TableCell>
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
