"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bot as BotIcon,
  KeyRound,
  RefreshCw,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { PageHeader } from "@/components/app/page-header";
import { StatCard } from "@/components/app/stat-card";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState, ErrorState } from "@/components/app/states";
import { CommandControls } from "@/components/features/bots/command-controls";
import { ConfigEditor } from "@/components/features/bots/config-editor";
import { EditBotDialog } from "@/components/features/bots/edit-bot-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  botStateLabel,
  formatDate,
  formatMoney,
  formatNumber,
  formatPercent,
  formatPrice,
  orderTypeLabel,
  plClass,
  relativeTime,
  sideLabel,
} from "@/lib/client/format";
import { useMe } from "@/lib/client/hooks";
import type { BotDetail, ConfigurationData } from "@/lib/client/types";

export default function BotDetailPage() {
  const { botId } = useParams<{ botId: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();
  const [tab, setTab] = useState("overview");

  async function deleteBot() {
    await apiDelete(`/bots/${botId}`);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["bots"] }),
      queryClient.invalidateQueries({ queryKey: ["accounts"] }),
    ]);
    toast.success("Đã xoá bot");
    router.push("/bots");
  }

  const query = useQuery<BotDetail>({
    queryKey: ["bot", botId],
    queryFn: () => apiGet(`/bots/${botId}`),
    // Poll faster while the EA is reporting so a lost heartbeat flips the UI
    // to OFFLINE promptly even if the realtime socket is down.
    refetchInterval: (q) => (q.state.data?.actualState === "OFFLINE" ? 20_000 : 5_000),
  });

  const configQuery = useQuery<ConfigurationData>({
    queryKey: ["bot-config", botId],
    queryFn: () => apiGet(`/bots/${botId}/configuration`),
  });

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-12 w-80" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Bot" backHref="/bots" />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const bot = query.data;
  const currency = bot.account.currency;

  const pendingModeCommand = bot.commands.find(
    (command) =>
      command.type === "SET_MODE" &&
      ["PENDING", "DISPATCHED", "ACKNOWLEDGED", "EXECUTING"].includes(command.state),
  );
  const pendingPayloadMode =
    pendingModeCommand?.payload && typeof pendingModeCommand.payload === "object"
      ? (pendingModeCommand.payload as { mode?: unknown }).mode
      : null;
  const pendingTradingMode =
    pendingPayloadMode === "AUTO" || pendingPayloadMode === "HALF_MANUAL"
      ? pendingPayloadMode
      : null;

  const latestModeCommandRow = bot.commands.find((command) => command.type === "SET_MODE");
  const latestModePayload =
    latestModeCommandRow?.payload && typeof latestModeCommandRow.payload === "object"
      ? (latestModeCommandRow.payload as { mode?: unknown }).mode
      : null;
  const latestModeCommand: {
    mode: "AUTO" | "HALF_MANUAL" | null;
    state: string | null;
    createdAt: string | null;
  } | null = latestModeCommandRow
    ? {
        mode:
          latestModePayload === "AUTO" || latestModePayload === "HALF_MANUAL"
            ? latestModePayload
            : null,
        state: latestModeCommandRow.state,
        createdAt: latestModeCommandRow.createdAt,
      }
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={bot.name}
        backHref="/bots"
        backLabel="Tất cả bot"
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={bot.actualState} />
            <Badge variant="outline">
              {bot.tradingMode === "HALF_MANUAL" ? "Bán thủ công" : "Tự động"}
            </Badge>
            {bot.desiredState === "STOPPED" &&
            (bot.actualState === "RUNNING" || bot.actualState === "PAUSED") ? (
              <span className="text-xs uppercase tracking-wide text-amber-400">
                Sẽ dừng sau chu kỳ hiện tại
              </span>
            ) : bot.tradingMode === "HALF_MANUAL" && bot.actualState === "STOPPED" ? (
              <span className="text-xs uppercase tracking-wide text-muted-foreground">
                Đang chờ: Bắt đầu chạy một chu kỳ
              </span>
            ) : (
              <span className="text-xs uppercase tracking-wide text-muted-foreground">
                Mong muốn: {botStateLabel(bot.desiredState)}
              </span>
            )}
            <span>
              {bot.symbol} · {bot.account.login} @ {bot.account.server}
            </span>
            <Badge variant={bot.configInSync ? "success" : "warning"}>
              {bot.configInSync ? "Cấu hình đã đồng bộ" : "Cấu hình chưa xác nhận"}
            </Badge>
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
            {me.data?.role === "ADMIN" ? (
              <>
                <EditBotDialog
                  botId={bot.id}
                  name={bot.name}
                  strategy={bot.strategy}
                  symbol={bot.symbol}
                  magicNumber={bot.magicNumber}
                  tradingMode={bot.tradingMode}
                  account={{
                    login: bot.account.login,
                    server: bot.account.server,
                    broker: bot.account.broker,
                    currency: bot.account.currency,
                  }}
                  terminal={{
                    id: bot.terminal.id,
                    terminalKey: bot.terminal.terminalKey,
                    vpsId: bot.terminal.vpsId,
                  }}
                />
                <ConfirmDialog
                  trigger={
                    <Button variant="outline" size="sm" className="text-red-400">
                      <Trash2 />
                      Xoá bot
                    </Button>
                  }
                  title="Xoá bot này?"
                  description={
                    <span>
                      Bot {bot.name} ({bot.symbol} · magic {bot.magicNumber} · tài khoản{" "}
                      {bot.account.login} @ {bot.account.server}) sẽ bị xoá vĩnh viễn khỏi nền tảng.
                      Lệnh đang mở trên MT5 của bot này không bị đóng — hãy gỡ EA hoặc đóng lệnh trước
                      nếu cần. Hành động này không hoàn tác được.
                    </span>
                  }
                  confirmLabel="Xoá bot"
                  destructive
                  onConfirm={deleteBot}
                />
              </>
            ) : null}
            <CommandControls
              botId={bot.id}
              botName={bot.name}
              state={bot.actualState}
              tradingMode={bot.tradingMode}
              pendingTradingMode={pendingTradingMode}
              latestModeCommand={latestModeCommand}
              capabilities={bot.capabilities}
            />
          </>
        }
      />

      {bot.actualState === "OFFLINE" ? (
        <div className="flex items-start gap-3 rounded-lg border border-amber-500/25 bg-amber-500/10 p-4 text-sm text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">EA không báo cáo</p>
            <p className="text-amber-200/80">
              Lệnh bị khoá cho tới khi EA báo cáo lại, nên trang này không khẳng định trạng thái mới
              nào đã được áp dụng. Kiểm tra terminal đang chạy, EA đã gắn đúng bot key và magic, và
              agent đã kết nối. Heartbeat cuối:{" "}
              {relativeTime(bot.instance?.lastHeartbeatAt ?? null)}.
            </p>
          </div>
        </div>
      ) : null}

      {bot.instance?.lastError ? (
        <div className="flex items-start gap-3 rounded-lg border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Lỗi EA gần nhất</p>
            <p className="break-words text-red-200/90">{bot.instance.lastError}</p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Lãi/lỗ thả nổi"
          value={
            <span className={plClass(bot.performance.floatingPl)}>
              {formatMoney(bot.performance.floatingPl, currency, { signed: true })}
            </span>
          }
          hint={`${bot.positions.length} vị thế đang mở`}
          icon={TrendingUp}
          tone={bot.performance.floatingPl >= 0 ? "success" : "destructive"}
        />
        <StatCard
          label="Lãi/lỗ đã chốt"
          value={
            <span className={plClass(bot.performance.closedProfit)}>
              {formatMoney(bot.performance.closedProfit, currency, { signed: true })}
            </span>
          }
          hint={`${bot.performance.tradeCount} lệnh đã ghi nhận`}
          icon={Wallet}
          tone={bot.performance.closedProfit >= 0 ? "success" : "destructive"}
        />
        <StatCard
          label="Tỷ lệ thắng (gần đây)"
          value={bot.performance.winRate === null ? "—" : formatPercent(bot.performance.winRate)}
          hint="Tính trên 50 lệnh đã đóng gần nhất"
          icon={BotIcon}
        />
        <StatCard
          label="Cấu hình runtime"
          value={`v${bot.runtimeConfigVersion}`}
          hint={bot.instance ? `EA báo cáo v${bot.instance.runtimeConfigVersion}` : "Chưa có EA instance"}
          icon={KeyRound}
          tone={bot.configInSync ? "success" : "warning"}
        />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="overview">Tổng quan</TabsTrigger>
          <TabsTrigger value="positions">Vị thế</TabsTrigger>
          <TabsTrigger value="trades">Lịch sử lệnh</TabsTrigger>
          <TabsTrigger value="configuration">Cấu hình</TabsTrigger>
          <TabsTrigger value="commands">Lệnh</TabsTrigger>
          <TabsTrigger value="logs">Nhật ký</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Tài khoản &amp; terminal</CardTitle>
                <CardDescription>Bot này chạy ở đâu và giao dịch trên tài khoản nào.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                <Detail label="Tài khoản">
                  <Link href={`/accounts/${bot.account.id}`} className="hover:text-primary">
                    {bot.account.login}
                  </Link>
                </Detail>
                <Detail label="Broker / server" value={`${bot.account.broker} · ${bot.account.server}`} />
                <Detail label="Số dư / Equity">
                  {formatMoney(bot.account.balance, currency)} / {formatMoney(bot.account.equity, currency)}
                </Detail>
                <Detail label="Đòn bẩy" value={`1:${bot.account.leverage}`} />
                <Detail label="VPS">
                  <Link href={`/vps/${bot.terminal.vpsId}`} className="hover:text-primary">
                    {bot.terminal.vpsName}
                  </Link>
                </Detail>
                <Detail label="Terminal key" value={<span className="font-mono text-xs">{bot.terminal.terminalKey}</span>} />
                <Detail label="Trạng thái terminal" value={<StatusBadge status={bot.terminal.status} />} />
                <Detail label="Phiên bản terminal" value={bot.terminal.version ?? "—"} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>EA instance</CardTitle>
                <CardDescription>Định danh instance là EA instance ID, không chỉ dựa vào magic.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                {bot.instance ? (
                  <>
                    <Detail
                      label="EA instance ID"
                      value={<span className="break-all font-mono text-xs">{bot.instance.eaInstanceId}</span>}
                    />
                    <Detail label="Trạng thái" value={<StatusBadge status={bot.instance.status} />} />
                    <Detail label="Phiên bản EA" value={bot.instance.version ?? "—"} />
                    <Detail label="Ký hiệu EA báo cáo" value={bot.instance.symbol} />
                    <Detail label="Phiên bản config" value={`v${bot.instance.runtimeConfigVersion}`} />
                    <Detail label="Heartbeat cuối" value={relativeTime(bot.instance.lastHeartbeatAt)} />
                    <Detail label="Kết nối lúc" value={formatDate(bot.instance.connectedAt)} />
                    <Detail label="Lỗi gần nhất" value={bot.instance.lastError ?? "Không có"} />
                  </>
                ) : (
                  <div className="sm:col-span-2">
                    <EmptyState
                      icon={BotIcon}
                      title="Chưa đăng ký EA instance"
                      description="Gắn PlatformBridgeEA lên một chart trên terminal và nhập bot key + magic hiển thị bên dưới."
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Thiết lập EA</CardTitle>
              <CardDescription>
                Các input lúc khởi tạo chỉ được đọc khi EA bắt đầu. Cài đặt runtime quản lý ở tab
                Cấu hình.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
                <Detail
                  label="Bot key (nhạy cảm)"
                  value={<span className="break-all font-mono text-xs">{bot.botKey}</span>}
                />
                <Detail label="Magic number" value={<span className="numeric font-mono">{bot.magicNumber}</span>} />
                <Detail label="Ký hiệu" value={bot.symbol} />
                <Detail label="Terminal key" value={<span className="font-mono text-xs">{bot.terminal.terminalKey}</span>} />
                <Detail label="Bot ID" value={<span className="break-all font-mono text-xs">{bot.id}</span>} />
                <Detail label="URL local của agent" value={<span className="font-mono text-xs">http://127.0.0.1:&lt;agent port&gt;</span>} />
              </div>
              <div className="rounded-md border border-border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                <p className="font-medium text-foreground">Danh sách kiểm tra gắn EA</p>
                <ol className="mt-1 list-decimal space-y-1 pl-4">
                  <li>Trong MT5, cho phép WebRequest tới URL local của agent (Tools → Options → Expert Advisors).</li>
                  <li>Gắn <span className="font-mono">PlatformBridgeEA</span> lên chart của ký hiệu này.</li>
                  <li>Nhập bot key, terminal key, magic number và local token của agent.</li>
                  <li>Giữ <span className="font-mono">EaInstanceSuffix</span> duy nhất nếu cùng một bot chạy hai nơi.</li>
                  <li>Xác nhận trạng thái bot chuyển từ Ngoại tuyến sang Đã dừng và phiên bản config khớp nhau.</li>
                </ol>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="positions" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Vị thế đang mở</CardTitle>
              <CardDescription>Chỉ tính của bot này theo ký hiệu + magic. Số liệu là snapshot mới nhất.</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {bot.positions.length === 0 ? (
                <div className="px-5 pb-5">
                  <EmptyState title="Không có vị thế đang mở" />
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
                      <TableHead className="text-right">Giá hiện tại</TableHead>
                      <TableHead className="text-right">SL / TP</TableHead>
                      <TableHead className="text-right">P&L</TableHead>
                      <TableHead className="text-right">Thời gian mở</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bot.positions.map((position) => (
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
                        <TableCell className="numeric text-right text-xs">
                          {formatPrice(position.stopLoss)} / {formatPrice(position.takeProfit)}
                        </TableCell>
                        <TableCell className={`numeric text-right ${plClass(position.profit)}`}>
                          {formatMoney(position.profit, currency, { signed: true })}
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
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {bot.pendingOrders.length === 0 ? (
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
                      <TableHead className="text-right">Thời gian đặt</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bot.pendingOrders.map((order) => (
                      <TableRow key={order.id}>
                        <TableCell className="numeric font-mono text-xs">{order.ticket}</TableCell>
                        <TableCell>{order.symbol}</TableCell>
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
        </TabsContent>

        <TabsContent value="trades">
          <Card>
            <CardHeader>
              <CardTitle>Lịch sử lệnh đã đóng</CardTitle>
              <CardDescription>50 lệnh gần nhất của bot này.</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {bot.trades.length === 0 ? (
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
                      <TableHead className="text-right">Giá vào</TableHead>
                      <TableHead className="text-right">Giá ra</TableHead>
                      <TableHead className="text-right">Lãi/lỗ</TableHead>
                      <TableHead className="text-right">Thời gian đóng</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bot.trades.map((trade) => (
                      <TableRow key={trade.id}>
                        <TableCell className="numeric font-mono text-xs">{trade.ticket}</TableCell>
                        <TableCell>{trade.symbol}</TableCell>
                        <TableCell>
                          <Badge variant={trade.side === "BUY" ? "success" : "destructive"}>{sideLabel(trade.side)}</Badge>
                        </TableCell>
                        <TableCell className="numeric text-right">{formatNumber(trade.volume)}</TableCell>
                        <TableCell className="numeric text-right">{formatPrice(trade.entryPrice)}</TableCell>
                        <TableCell className="numeric text-right">{formatPrice(trade.exitPrice)}</TableCell>
                        <TableCell className={`numeric text-right ${plClass(trade.profit)}`}>
                          {formatMoney(trade.profit, currency, { signed: true })}
                        </TableCell>
                        <TableCell className="text-right text-xs text-muted-foreground">
                          {formatDate(trade.closedAt)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="configuration">
          {configQuery.isPending ? (
            <Skeleton className="h-96 w-full" />
          ) : configQuery.isError ? (
            <ErrorState message={errorMessage(configQuery.error)} onRetry={() => void configQuery.refetch()} />
          ) : (
            <ConfigEditor
              key={`${configQuery.data.latestDraft?.version ?? "none"}-${configQuery.data.published?.version ?? "none"}`}
              botId={bot.id}
              data={configQuery.data}
              capabilities={bot.capabilities}
            />
          )}
        </TabsContent>

        <TabsContent value="commands">
          <Card>
            <CardHeader>
              <CardTitle>Lệnh gần đây</CardTitle>
              <CardDescription>
                Toàn bộ vòng đời từ đang chờ tới trạng thái cuối đã xác minh. Gửi đi không có
                nghĩa là thành công.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {bot.commands.length === 0 ? (
                <div className="px-5 pb-5">
                  <EmptyState title="Chưa có lệnh nào" description="Bắt đầu, tạm dừng, dừng hoặc đóng bot này để xem vòng đời lệnh." />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Loại lệnh</TableHead>
                      <TableHead>Trạng thái</TableHead>
                      <TableHead>Người gửi</TableHead>
                      <TableHead>Thời gian tạo</TableHead>
                      <TableHead>Hoàn thành lúc</TableHead>
                      <TableHead>Chi tiết</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bot.commands.map((command) => (
                      <TableRow key={command.id}>
                        <TableCell className="text-sm">{command.type.replaceAll("_", " ")}</TableCell>
                        <TableCell>
                          <StatusBadge status={command.state} />
                        </TableCell>
                        <TableCell className="text-xs">{command.requestedBy?.name ?? "Hệ thống"}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDate(command.createdAt)}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatDate(command.completedAt)}
                        </TableCell>
                        <TableCell className="max-w-[280px] text-xs">
                          {command.errorMessage ? (
                            <span className="text-red-400">
                              {command.errorCode}: {command.errorMessage}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">
                              {command.executions.at(-1)?.status ?? "—"}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="logs">
          <Card>
            <CardHeader>
              <CardTitle>Nhật ký agent của VPS chứa terminal này</CardTitle>
              <CardDescription>Chẩn đoán do agent báo cáo, mới nhất trước.</CardDescription>
            </CardHeader>
            <CardContent>
              {bot.logs.length === 0 ? (
                <EmptyState title="Không có nhật ký" />
              ) : (
                <ul className="space-y-2">
                  {bot.logs.map((log) => (
                    <li key={log.id} className="rounded-md border border-border/60 px-3 py-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono uppercase text-muted-foreground">{log.level}</span>
                        <span className="text-muted-foreground">{relativeTime(log.createdAt)}</span>
                      </div>
                      <p className="mt-1 break-words">{log.message}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Detail({
  label,
  value,
  children,
}: {
  label: string;
  value?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <dt className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm">{value ?? children}</dd>
    </div>
  );
}
