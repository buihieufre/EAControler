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
import { formatMoney, formatNumber, formatPrice, plClass, relativeTime } from "@/lib/client/format";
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
        title="Live exposure"
        description="Every open position and pending order across the accounts you can monitor. Each snapshot comes from the terminal and is scoped by account permissions."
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

      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Select
              value={accountId}
              onValueChange={setAccountId}
            >
              <SelectTrigger className="w-full sm:w-72">
                <SelectValue placeholder="Account" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All accessible accounts</SelectItem>
                {accountsQuery.data?.items.map((account) => (
                  <SelectItem key={account.id} value={account.id}>
                    {account.login} · {account.server}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">
              Snapshots are refreshed by agent reports and on demand.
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
                  label="Open positions"
                  value={query.data.summary.positionCount}
                  icon={Activity}
                />
                <StatCard
                  label="Pending orders"
                  value={query.data.summary.pendingOrderCount}
                  icon={Clock}
                />
                <StatCard
                  label="Floating P&L"
                  value={
                    <span className={plClass(query.data.summary.floatingPl)}>
                      {formatMoney(query.data.summary.floatingPl, "USD", { signed: true })}
                    </span>
                  }
                  hint="Mixed currencies are totalled as reported by the terminal"
                  tone={query.data.summary.floatingPl >= 0 ? "success" : "destructive"}
                />
              </div>

              <Card>
                <CardHeader>
                  <CardTitle>Open positions</CardTitle>
                  <CardDescription>Scoped to the selected account scope.</CardDescription>
                </CardHeader>
                <CardContent className="px-0 pb-0">
                  {query.data.positions.length === 0 ? (
                    <div className="px-5 pb-5">
                      <EmptyState title="No open positions" description="No account in scope has open exposure." />
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Account</TableHead>
                          <TableHead>Ticket</TableHead>
                          <TableHead>Symbol</TableHead>
                          <TableHead>Bot</TableHead>
                          <TableHead>Side</TableHead>
                          <TableHead className="text-right">Volume</TableHead>
                          <TableHead className="text-right">Open</TableHead>
                          <TableHead className="text-right">Current</TableHead>
                          <TableHead className="text-right">P&L</TableHead>
                          <TableHead className="text-right">Opened</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {query.data.positions.map((position) => (
                          <TableRow key={position.id}>
                            <TableCell className="numeric text-xs">{position.accountLogin ?? "—"}</TableCell>
                            <TableCell className="numeric font-mono text-xs">{position.ticket}</TableCell>
                            <TableCell className="font-medium">{position.symbol}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {position.botName ?? "Unattributed"}
                            </TableCell>
                            <TableCell>
                              <Badge variant={position.side === "BUY" ? "success" : "destructive"}>
                                {position.side}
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
                  <CardTitle>Pending orders</CardTitle>
                  <CardDescription>Working orders that have not filled yet.</CardDescription>
                </CardHeader>
                <CardContent className="px-0 pb-0">
                  {query.data.pendingOrders.length === 0 ? (
                    <div className="px-5 pb-5">
                      <EmptyState title="No pending orders" />
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Account</TableHead>
                          <TableHead>Ticket</TableHead>
                          <TableHead>Symbol</TableHead>
                          <TableHead>Bot</TableHead>
                          <TableHead>Type</TableHead>
                          <TableHead className="text-right">Volume</TableHead>
                          <TableHead className="text-right">Price</TableHead>
                          <TableHead className="text-right">Placed</TableHead>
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
                              {order.botName ?? "Unattributed"}
                            </TableCell>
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

              <p className="text-xs text-muted-foreground">
                Need per-bot control? Open a bot from{" "}
                <Link href="/bots" className="text-primary hover:underline">
                  Bots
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
