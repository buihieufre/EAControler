"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Activity, Bot as BotIcon, RefreshCw, Wallet } from "lucide-react";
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
import { apiGet, errorMessage } from "@/lib/client/api";
import {
  formatDateShort,
  formatMoney,
  formatNumber,
  formatPrice,
  plClass,
  relativeTime,
} from "@/lib/client/format";
import type { AccountDetail } from "@/lib/client/types";

export default function AccountDetailPage() {
  const { accountId } = useParams<{ accountId: string }>();
  const query = useQuery<AccountDetail>({
    queryKey: ["account", accountId],
    queryFn: () => apiGet(`/accounts/${accountId}`),
    refetchInterval: 30_000,
  });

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
        <PageHeader title="Account" backHref="/accounts" />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const account = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Account ${account.login}`}
        backHref="/accounts"
        backLabel="All accounts"
        description={
          <span className="flex flex-wrap items-center gap-2">
            <span>
              {account.broker} · {account.server} · {account.currency} · 1:{account.leverage}
            </span>
            <span>· Updated {relativeTime(account.lastUpdateAt)}</span>
          </span>
        }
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

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Balance"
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
          label="Floating P&L"
          value={
            <span className={plClass(account.floatingPl)}>
              {formatMoney(account.floatingPl, account.currency, { signed: true })}
            </span>
          }
          hint={`${account.positions.length} open position(s)`}
          icon={Activity}
          tone={account.floatingPl >= 0 ? "success" : "destructive"}
        />
        <StatCard
          label="Bots"
          value={account.bots.length}
          hint={`${account.recentTrades.length} recent closed trade(s)`}
          icon={BotIcon}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Effective capabilities</CardTitle>
          <CardDescription>
            These are your permissions on this account after role rules are applied. Every command
            is checked against this list on the server.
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
          <CardTitle>Bots on this account</CardTitle>
          <CardDescription>Each bot is bound to a symbol and a unique magic number.</CardDescription>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {account.bots.length === 0 ? (
            <div className="px-5 pb-5">
              <EmptyState icon={BotIcon} title="No bots" description="No bot is configured for this account." />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Symbol</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead className="text-right">Magic</TableHead>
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
            <CardTitle>Open positions</CardTitle>
            <CardDescription>Snapshot from the most recent agent report.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-0">
            {account.positions.length === 0 ? (
              <div className="px-5 pb-5">
                <EmptyState title="No open positions" description="This account has no open exposure." />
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
                    <TableHead className="text-right">Now</TableHead>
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
                          {position.side}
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
            <CardTitle>Pending orders</CardTitle>
            <CardDescription>Working orders reported by the terminal.</CardDescription>
          </CardHeader>
          <CardContent className="px-0 pb-0">
            {account.pendingOrders.length === 0 ? (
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
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {account.pendingOrders.map((order) => (
                    <TableRow key={order.id}>
                      <TableCell className="numeric font-mono text-xs">{order.ticket}</TableCell>
                      <TableCell>{order.symbol}</TableCell>
                      <TableCell className="text-xs">{order.orderType.replaceAll("_", " ")}</TableCell>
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
          <CardTitle>Recent closed trades</CardTitle>
        </CardHeader>
        <CardContent className="px-0 pb-0">
          {account.recentTrades.length === 0 ? (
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
                  <TableHead className="text-right">Profit</TableHead>
                  <TableHead>Bot</TableHead>
                  <TableHead className="text-right">Closed</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {account.recentTrades.map((trade) => (
                  <TableRow key={trade.id}>
                    <TableCell className="numeric font-mono text-xs">{trade.ticket}</TableCell>
                    <TableCell>{trade.symbol}</TableCell>
                    <TableCell>
                      <Badge variant={trade.side === "BUY" ? "success" : "destructive"}>{trade.side}</Badge>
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
