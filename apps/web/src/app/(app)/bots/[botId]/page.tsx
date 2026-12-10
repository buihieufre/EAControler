"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  Bot as BotIcon,
  KeyRound,
  RefreshCw,
  TrendingUp,
  Wallet,
} from "lucide-react";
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
import { apiGet, errorMessage } from "@/lib/client/api";
import {
  formatDate,
  formatMoney,
  formatNumber,
  formatPercent,
  formatPrice,
  plClass,
  relativeTime,
} from "@/lib/client/format";
import { useMe } from "@/lib/client/hooks";
import type { BotDetail, ConfigurationData } from "@/lib/client/types";

export default function BotDetailPage() {
  const { botId } = useParams<{ botId: string }>();
  const me = useMe();
  const [tab, setTab] = useState("overview");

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
        backLabel="All bots"
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={bot.actualState} />
            <Badge variant="outline">
              {bot.tradingMode === "HALF_MANUAL" ? "Half-manual" : "Auto"}
            </Badge>
            {bot.desiredState === "STOPPED" &&
            (bot.actualState === "RUNNING" || bot.actualState === "PAUSED") ? (
              <span className="text-xs uppercase tracking-wide text-amber-400">
                Stopping after the current cycle
              </span>
            ) : bot.tradingMode === "HALF_MANUAL" && bot.actualState === "STOPPED" ? (
              <span className="text-xs uppercase tracking-wide text-muted-foreground">
                Idle: Start runs one cycle
              </span>
            ) : (
              <span className="text-xs uppercase tracking-wide text-muted-foreground">
                Desired: {bot.desiredState}
              </span>
            )}
            <span>
              {bot.symbol} · {bot.account.login} @ {bot.account.server}
            </span>
            <Badge variant={bot.configInSync ? "success" : "warning"}>
              {bot.configInSync ? "Config in sync" : "Config not confirmed"}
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
              Refresh
            </Button>
            {me.data?.role === "ADMIN" ? (
              <EditBotDialog botId={bot.id} name={bot.name} strategy={bot.strategy} />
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
            <p className="font-medium">The EA is not reporting</p>
            <p className="text-amber-200/80">
              Commands are locked until the EA reports again, so nothing on this page pretends a
              new state was applied. Check that the terminal is running, the EA is attached with
              the correct bot key and magic, and the agent is connected. Last heartbeat:{" "}
              {relativeTime(bot.instance?.lastHeartbeatAt ?? null)}.
            </p>
          </div>
        </div>
      ) : null}

      {bot.instance?.lastError ? (
        <div className="flex items-start gap-3 rounded-lg border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-medium">Last EA error</p>
            <p className="break-words text-red-200/90">{bot.instance.lastError}</p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Floating P&L"
          value={
            <span className={plClass(bot.performance.floatingPl)}>
              {formatMoney(bot.performance.floatingPl, currency, { signed: true })}
            </span>
          }
          hint={`${bot.positions.length} open position(s)`}
          icon={TrendingUp}
          tone={bot.performance.floatingPl >= 0 ? "success" : "destructive"}
        />
        <StatCard
          label="Closed P&L"
          value={
            <span className={plClass(bot.performance.closedProfit)}>
              {formatMoney(bot.performance.closedProfit, currency, { signed: true })}
            </span>
          }
          hint={`${bot.performance.tradeCount} recorded trade(s)`}
          icon={Wallet}
          tone={bot.performance.closedProfit >= 0 ? "success" : "destructive"}
        />
        <StatCard
          label="Win rate (recent)"
          value={bot.performance.winRate === null ? "—" : formatPercent(bot.performance.winRate)}
          hint="Based on the last 50 closed trades"
          icon={BotIcon}
        />
        <StatCard
          label="Runtime config"
          value={`v${bot.runtimeConfigVersion}`}
          hint={bot.instance ? `EA reports v${bot.instance.runtimeConfigVersion}` : "No EA instance yet"}
          icon={KeyRound}
          tone={bot.configInSync ? "success" : "warning"}
        />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="positions">Exposure</TabsTrigger>
          <TabsTrigger value="trades">Trades</TabsTrigger>
          <TabsTrigger value="configuration">Configuration</TabsTrigger>
          <TabsTrigger value="commands">Commands</TabsTrigger>
          <TabsTrigger value="logs">Logs</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Account &amp; terminal</CardTitle>
                <CardDescription>Where this bot runs and which account it trades.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                <Detail label="Account">
                  <Link href={`/accounts/${bot.account.id}`} className="hover:text-primary">
                    {bot.account.login}
                  </Link>
                </Detail>
                <Detail label="Broker / server" value={`${bot.account.broker} · ${bot.account.server}`} />
                <Detail label="Balance / equity">
                  {formatMoney(bot.account.balance, currency)} / {formatMoney(bot.account.equity, currency)}
                </Detail>
                <Detail label="Leverage" value={`1:${bot.account.leverage}`} />
                <Detail label="VPS">
                  <Link href={`/vps/${bot.terminal.vpsId}`} className="hover:text-primary">
                    {bot.terminal.vpsName}
                  </Link>
                </Detail>
                <Detail label="Terminal key" value={<span className="font-mono text-xs">{bot.terminal.terminalKey}</span>} />
                <Detail label="Terminal status" value={<StatusBadge status={bot.terminal.status} />} />
                <Detail label="Terminal version" value={bot.terminal.version ?? "—"} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>EA instance</CardTitle>
                <CardDescription>Instance identity is the EA instance ID, not the magic alone.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
                {bot.instance ? (
                  <>
                    <Detail
                      label="EA instance ID"
                      value={<span className="break-all font-mono text-xs">{bot.instance.eaInstanceId}</span>}
                    />
                    <Detail label="Status" value={<StatusBadge status={bot.instance.status} />} />
                    <Detail label="EA version" value={bot.instance.version ?? "—"} />
                    <Detail label="Symbol reported" value={bot.instance.symbol} />
                    <Detail label="Config version" value={`v${bot.instance.runtimeConfigVersion}`} />
                    <Detail label="Last heartbeat" value={relativeTime(bot.instance.lastHeartbeatAt)} />
                    <Detail label="Connected" value={formatDate(bot.instance.connectedAt)} />
                    <Detail label="Last error" value={bot.instance.lastError ?? "None"} />
                  </>
                ) : (
                  <div className="sm:col-span-2">
                    <EmptyState
                      icon={BotIcon}
                      title="No EA instance registered"
                      description="Attach PlatformBridgeEA to a chart on the terminal and enter the bot key and magic shown below."
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>EA setup</CardTitle>
              <CardDescription>
                Init-only inputs are read when the EA starts. Runtime settings are managed in the
                Configuration tab.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
                <Detail
                  label="Bot key (sensitive)"
                  value={<span className="break-all font-mono text-xs">{bot.botKey}</span>}
                />
                <Detail label="Magic number" value={<span className="numeric font-mono">{bot.magicNumber}</span>} />
                <Detail label="Symbol" value={bot.symbol} />
                <Detail label="Terminal key" value={<span className="font-mono text-xs">{bot.terminal.terminalKey}</span>} />
                <Detail label="Bot ID" value={<span className="break-all font-mono text-xs">{bot.id}</span>} />
                <Detail label="Agent local URL" value={<span className="font-mono text-xs">http://127.0.0.1:&lt;agent port&gt;</span>} />
              </div>
              <div className="rounded-md border border-border bg-muted/40 p-3 text-xs leading-relaxed text-muted-foreground">
                <p className="font-medium text-foreground">Attach checklist</p>
                <ol className="mt-1 list-decimal space-y-1 pl-4">
                  <li>In MT5, allow WebRequest for the local agent URL (Tools → Options → Expert Advisors).</li>
                  <li>Attach <span className="font-mono">PlatformBridgeEA</span> to a chart for this symbol.</li>
                  <li>Enter the bot key, terminal key, magic number and the agent&apos;s local token.</li>
                  <li>Keep <span className="font-mono">EaInstanceSuffix</span> unique if the same bot ever runs twice.</li>
                  <li>Confirm the bot state changes from Offline to Stopped and the config version matches.</li>
                </ol>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="positions" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Open positions</CardTitle>
              <CardDescription>Scoped to this bot by symbol and magic. Values are the latest snapshots.</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {bot.positions.length === 0 ? (
                <div className="px-5 pb-5">
                  <EmptyState title="No open positions" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Ticket</TableHead>
                      <TableHead>Symbol</TableHead>
                      <TableHead>Side</TableHead>
                      <TableHead className="text-right">Volume</TableHead>
                      <TableHead className="text-right">Open</TableHead>
                      <TableHead className="text-right">Current</TableHead>
                      <TableHead className="text-right">SL / TP</TableHead>
                      <TableHead className="text-right">P&L</TableHead>
                      <TableHead className="text-right">Opened</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bot.positions.map((position) => (
                      <TableRow key={position.id}>
                        <TableCell className="numeric font-mono text-xs">{position.ticket}</TableCell>
                        <TableCell className="font-medium">{position.symbol}</TableCell>
                        <TableCell>
                          <Badge variant={position.side === "BUY" ? "success" : "destructive"}>
                            {position.side}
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
              <CardTitle>Pending orders</CardTitle>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {bot.pendingOrders.length === 0 ? (
                <div className="px-5 pb-5">
                  <EmptyState title="No pending orders" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Ticket</TableHead>
                      <TableHead>Symbol</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead className="text-right">Volume</TableHead>
                      <TableHead className="text-right">Price</TableHead>
                      <TableHead className="text-right">Placed</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bot.pendingOrders.map((order) => (
                      <TableRow key={order.id}>
                        <TableCell className="numeric font-mono text-xs">{order.ticket}</TableCell>
                        <TableCell>{order.symbol}</TableCell>
                        <TableCell className="text-xs">{order.orderType.replaceAll("_", " ")}</TableCell>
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
              <CardTitle>Closed trades</CardTitle>
              <CardDescription>Last 50 trades attributed to this bot.</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {bot.trades.length === 0 ? (
                <div className="px-5 pb-5">
                  <EmptyState title="No closed trades" />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Ticket</TableHead>
                      <TableHead>Symbol</TableHead>
                      <TableHead>Side</TableHead>
                      <TableHead className="text-right">Volume</TableHead>
                      <TableHead className="text-right">Entry</TableHead>
                      <TableHead className="text-right">Exit</TableHead>
                      <TableHead className="text-right">Profit</TableHead>
                      <TableHead className="text-right">Closed</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bot.trades.map((trade) => (
                      <TableRow key={trade.id}>
                        <TableCell className="numeric font-mono text-xs">{trade.ticket}</TableCell>
                        <TableCell>{trade.symbol}</TableCell>
                        <TableCell>
                          <Badge variant={trade.side === "BUY" ? "success" : "destructive"}>{trade.side}</Badge>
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
              <CardTitle>Recent commands</CardTitle>
              <CardDescription>
                Full lifecycle from pending to a verified terminal state. Sending is not success.
              </CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {bot.commands.length === 0 ? (
                <div className="px-5 pb-5">
                  <EmptyState title="No commands yet" description="Start, pause, stop or close this bot to see the lifecycle." />
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Type</TableHead>
                      <TableHead>State</TableHead>
                      <TableHead>Requested by</TableHead>
                      <TableHead>Created</TableHead>
                      <TableHead>Completed</TableHead>
                      <TableHead>Detail</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {bot.commands.map((command) => (
                      <TableRow key={command.id}>
                        <TableCell className="text-sm">{command.type.replaceAll("_", " ")}</TableCell>
                        <TableCell>
                          <StatusBadge status={command.state} />
                        </TableCell>
                        <TableCell className="text-xs">{command.requestedBy?.name ?? "System"}</TableCell>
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
              <CardTitle>Agent logs for this terminal&apos;s VPS</CardTitle>
              <CardDescription>Diagnostics reported by the agent, newest first.</CardDescription>
            </CardHeader>
            <CardContent>
              {bot.logs.length === 0 ? (
                <EmptyState title="No logs" />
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
