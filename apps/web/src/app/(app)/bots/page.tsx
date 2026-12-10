"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Bot as BotIcon, Eye, RefreshCw, Search } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Pagination } from "@/components/app/pagination";
import { StatusBadge } from "@/components/app/status-badge";
import { EmptyState, ErrorState, LoadingRows } from "@/components/app/states";
import { CreateBotDialog } from "@/components/features/bots/create-bot-dialog";
import { BotTemplateDialog } from "@/components/features/bots/bot-template-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { botStateLabel, formatMoney, plClass, relativeTime } from "@/lib/client/format";
import { useDebounced, useMe } from "@/lib/client/hooks";
import type { BotListItem, Paginated } from "@/lib/client/types";

const PAGE_SIZE = 25;

export default function BotsPage() {
  const me = useMe();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [state, setState] = useState("ALL");
  const debouncedSearch = useDebounced(search);

  const query = useQuery<Paginated<BotListItem>>({
    queryKey: ["bots", page, debouncedSearch, state],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (state !== "ALL") params.set("state", state);
      return apiGet(`/bots?${params.toString()}`);
    },
    placeholderData: (previous) => previous,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bot"
        description="Mỗi bot là một ký hiệu và một magic number trên một tài khoản, chạy trên một terminal. Trạng thái mong muốn là ý định; trạng thái thực tế đến từ heartbeat của EA."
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
                <BotTemplateDialog />
                <CreateBotDialog />
              </>
            ) : null}
          </>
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
                placeholder="Tìm tên, strategy hoặc ký hiệu…"
                className="pl-8"
              />
            </div>
            <Select
              value={state}
              onValueChange={(value) => {
                setState(value);
                setPage(1);
              }}
            >
              <SelectTrigger className="w-full sm:w-44">
                <SelectValue placeholder="Trạng thái" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Tất cả trạng thái</SelectItem>
                <SelectItem value="RUNNING">Đang chạy</SelectItem>
                <SelectItem value="PAUSED">Tạm dừng</SelectItem>
                <SelectItem value="STOPPED">Đã dừng</SelectItem>
                <SelectItem value="CLOSING">Đang đóng lệnh</SelectItem>
                <SelectItem value="ERROR">Lỗi</SelectItem>
                <SelectItem value="OFFLINE">Ngoại tuyến</SelectItem>
              </SelectContent>
            </Select>
            <span className="numeric ml-auto text-xs text-muted-foreground">
              {query.data ? `${query.data.total} bot` : null}
            </span>
          </div>

          {query.isPending ? (
            <LoadingRows rows={6} cols={8} />
          ) : query.isError ? (
            <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
          ) : query.data.items.length === 0 ? (
            <EmptyState
              icon={BotIcon}
              title="Chưa có bot"
              description={
                me.data?.role === "ADMIN"
                  ? "Tạo bot, rồi gắn EA cầu nối lên terminal bằng bot key được tạo."
                  : "Không có bot nào trên các tài khoản bạn truy cập được."
              }
            />
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bot</TableHead>
                    <TableHead>Tài khoản</TableHead>
                    <TableHead>Ký hiệu / magic</TableHead>
                    <TableHead>Terminal</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead className="text-right">Thả nổi</TableHead>
                    <TableHead className="text-right">Hôm nay</TableHead>
                    <TableHead>Heartbeat</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {query.data.items.map((bot) => (
                    <TableRow key={bot.id}>
                      <TableCell>
                        <Link href={`/bots/${bot.id}`} className="font-medium hover:text-primary">
                          {bot.name}
                        </Link>
                        <div className="text-xs text-muted-foreground">{bot.strategy}</div>
                        {bot.template ? (
                          <div className="text-xs text-muted-foreground">
                            Mẫu: {bot.template.name}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="numeric text-xs">
                        <div>{bot.account.login}</div>
                        <div className="text-muted-foreground">{bot.account.broker}</div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{bot.symbol}</div>
                        <div className="numeric font-mono text-xs text-muted-foreground">
                          {bot.magicNumber}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div>{bot.terminal.vpsName}</div>
                        <div className="font-mono text-muted-foreground">{bot.terminal.terminalKey}</div>
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={bot.actualState} />
                        <div className="mt-1 text-[10px] uppercase tracking-wide text-muted-foreground">
                          Mong muốn: {botStateLabel(bot.desiredState)}
                        </div>
                      </TableCell>
                      <TableCell className={`numeric text-right ${plClass(bot.floatingPl)}`}>
                        {formatMoney(bot.floatingPl, bot.account.currency, { signed: true })}
                      </TableCell>
                      <TableCell className={`numeric text-right ${plClass(bot.dailyPl)}`}>
                        {formatMoney(bot.dailyPl, bot.account.currency, { signed: true })}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {relativeTime(bot.lastHeartbeatAt)}
                        {bot.lastError ? (
                          <div className="max-w-[160px] truncate text-red-400" title={bot.lastError}>
                            {bot.lastError}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/bots/${bot.id}`}>
                            <Eye />
                            Mở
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
