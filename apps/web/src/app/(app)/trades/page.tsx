"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, History, RefreshCw, Search } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { StatCard } from "@/components/app/stat-card";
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
import { formatMoney, formatNumber, formatPrice, plClass, relativeTime } from "@/lib/client/format";
import { useDebounced } from "@/lib/client/hooks";
import type { AccountListItem, BotListItem, Paginated, TradeList } from "@/lib/client/types";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export default function TradesPage() {
  const [page, setPage] = useState(1);
  const [accountId, setAccountId] = useState("ALL");
  const [botId, setBotId] = useState("ALL");
  const [symbol, setSymbol] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const debouncedSymbol = useDebounced(symbol);

  const accountsQuery = useQuery<Paginated<AccountListItem>>({
    queryKey: ["accounts", "options"],
    queryFn: () => apiGet("/accounts?page=1&pageSize=100"),
    staleTime: 60_000,
  });

  const botsQuery = useQuery<Paginated<BotListItem>>({
    queryKey: ["bots", "options"],
    queryFn: () => apiGet("/bots?page=1&pageSize=100"),
    staleTime: 60_000,
  });

  const query = useQuery<TradeList>({
    queryKey: ["trades", page, accountId, botId, debouncedSymbol, from, to],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (accountId !== "ALL") params.set("accountId", accountId);
      if (botId !== "ALL") params.set("botId", botId);
      if (debouncedSymbol.trim()) params.set("symbol", debouncedSymbol.trim().toUpperCase());
      if (from) params.set("from", new Date(`${from}T00:00:00`).toISOString());
      if (to) params.set("to", new Date(`${to}T23:59:59.999`).toISOString());
      return apiGet(`/trades?${params.toString()}`);
    },
    placeholderData: (previous) => previous,
  });

  function resetFilters() {
    setAccountId("ALL");
    setBotId("ALL");
    setSymbol("");
    setFrom("");
    setTo("");
    setPage(1);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Trade history"
        description="Closed trades attributed to bots by magic number, with account-currency P&L. Filters apply server-side within the accounts you can access."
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
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Account</Label>
              <Select
                value={accountId}
                onValueChange={(value) => {
                  setAccountId(value);
                  setPage(1);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="All accounts" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All accounts</SelectItem>
                  {accountsQuery.data?.items.map((account) => (
                    <SelectItem key={account.id} value={account.id}>
                      {account.login} · {account.server}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Bot</Label>
              <Select
                value={botId}
                onValueChange={(value) => {
                  setBotId(value);
                  setPage(1);
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="All bots" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All bots</SelectItem>
                  {botsQuery.data?.items.map((bot) => (
                    <SelectItem key={bot.id} value={bot.id}>
                      {bot.name} ({bot.symbol})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Symbol</Label>
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={symbol}
                  onChange={(event) => {
                    setSymbol(event.target.value);
                    setPage(1);
                  }}
                  placeholder="EURUSD"
                  className="pl-8"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">From</Label>
              <Input
                type="date"
                value={from}
                onChange={(event) => {
                  setFrom(event.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">To</Label>
              <Input
                type="date"
                value={to}
                onChange={(event) => {
                  setTo(event.target.value);
                  setPage(1);
                }}
              />
            </div>
            <div className="flex items-end">
              <Button variant="outline" className="w-full" onClick={resetFilters}>
                <Download className="rotate-180" />
                Reset filters
              </Button>
            </div>
          </div>

          {query.isPending ? (
            <LoadingRows rows={10} cols={8} />
          ) : query.isError ? (
            <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                  label="Net P&L"
                  value={
                    <span className={plClass(query.data.summary.netProfit)}>
                      {formatMoney(query.data.summary.netProfit, "USD", { signed: true })}
                    </span>
                  }
                  hint="Gross + commission + swap, mixed currencies combined"
                  tone={query.data.summary.netProfit >= 0 ? "success" : "destructive"}
                />
                <StatCard
                  label="Gross P&L"
                  value={
                    <span className={plClass(query.data.summary.grossProfit)}>
                      {formatMoney(query.data.summary.grossProfit, "USD", { signed: true })}
                    </span>
                  }
                />
                <StatCard
                  label="Commission"
                  value={formatMoney(query.data.summary.commission, "USD", { signed: true })}
                />
                <StatCard
                  label="Swap"
                  value={formatMoney(query.data.summary.swap, "USD", { signed: true })}
                />
              </div>

              {query.data.items.length === 0 ? (
                <EmptyState
                  icon={History}
                  title="No closed trades match"
                  description="Adjust filters or wait for trades to be recorded by the agent."
                />
              ) : (
                <>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Ticket</TableHead>
                        <TableHead>Account</TableHead>
                        <TableHead>Bot</TableHead>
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
                      {query.data.items.map((trade) => (
                        <TableRow key={trade.id}>
                          <TableCell className="numeric font-mono text-xs">{trade.ticket}</TableCell>
                          <TableCell className="numeric text-xs">{trade.accountLogin}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {trade.botName ?? "Unattributed"}
                          </TableCell>
                          <TableCell className="font-medium">{trade.symbol}</TableCell>
                          <TableCell>
                            <Badge variant={trade.side === "BUY" ? "success" : "destructive"}>
                              {trade.side}
                            </Badge>
                          </TableCell>
                          <TableCell className="numeric text-right">{formatNumber(trade.volume)}</TableCell>
                          <TableCell className="numeric text-right">{formatPrice(trade.entryPrice)}</TableCell>
                          <TableCell className="numeric text-right">{formatPrice(trade.exitPrice)}</TableCell>
                          <TableCell className={`numeric text-right ${plClass(trade.profit)}`}>
                            {formatMoney(trade.profit, trade.currency, { signed: true })}
                          </TableCell>
                          <TableCell className="text-right text-xs text-muted-foreground">
                            {relativeTime(trade.closedAt)}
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
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
