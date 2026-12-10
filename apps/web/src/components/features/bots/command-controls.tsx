"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  CircleStop,
  Loader2,
  Pause,
  Play,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import type { BotState } from "@mt5/protocol";
import type { Capability } from "@mt5/shared-types";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { apiPost, errorMessage } from "@/lib/client/api";
import { cn } from "@/lib/utils";

type CloseScope = "POSITIONS" | "PENDING" | "BOTH";

interface CloseAction {
  type: "CLOSE_ALL" | "CLOSE_PROFITABLE" | "CLOSE_LOSING";
  scope?: CloseScope;
  label: string;
  description: string;
}

const CLOSE_ACTIONS: CloseAction[] = [
  {
    type: "CLOSE_PROFITABLE",
    label: "Đóng các lệnh đang lời",
    description: "Chỉ đóng các vị thế đang lãi (đúng magic và ký hiệu của bot này).",
  },
  {
    type: "CLOSE_LOSING",
    label: "Đóng các lệnh đang lỗ",
    description: "Chỉ đóng các vị thế đang lỗ (đúng magic và ký hiệu của bot này).",
  },
  {
    type: "CLOSE_ALL",
    scope: "POSITIONS",
    label: "Đóng mọi vị thế đang mở",
    description: "Đóng mọi vị thế đang mở của bot này.",
  },
  {
    type: "CLOSE_ALL",
    scope: "PENDING",
    label: "Xoá mọi lệnh chờ",
    description: "Xoá mọi lệnh chờ của bot này.",
  },
  {
    type: "CLOSE_ALL",
    scope: "BOTH",
    label: "Đóng vị thế và xoá lệnh chờ",
    description: "Đóng mọi vị thế và xoá mọi lệnh chờ của bot này.",
  },
];

interface CommandResponse {
  command: { id: string; state: string };
  duplicate: boolean;
}

export function CommandControls({
  botId,
  botName,
  state,
  tradingMode,
  pendingTradingMode,
  latestModeCommand,
  capabilities,
}: {
  botId: string;
  botName: string;
  state: BotState;
  tradingMode: "AUTO" | "HALF_MANUAL";
  /** Mode of the latest non-terminal SET_MODE command, from server data. */
  pendingTradingMode?: "AUTO" | "HALF_MANUAL" | null;
  /** Latest SET_MODE command of any state, used to abandon a stale optimistic thumb. */
  latestModeCommand?: {
    mode: "AUTO" | "HALF_MANUAL" | null;
    state: string | null;
    createdAt: string | null;
  } | null;
  capabilities: Capability[];
}) {
  const queryClient = useQueryClient();
  const [closeAction, setCloseAction] = useState<CloseAction | null>(null);
  const [forceStop, setForceStop] = useState(false);
  // Optimistic switch position while the EA confirms SET_MODE. This only
  // animates the thumb; the confirmed mode (badge, DB) never changes here.
  const [requestedMode, setRequestedMode] = useState<{
    mode: "AUTO" | "HALF_MANUAL";
    at: number;
  } | null>(null);
  const sawPendingMode = useRef(false);

  const canStart = capabilities.includes("START");
  const canPause = capabilities.includes("PAUSE");
  const canStop = capabilities.includes("STOP");
  const canClose = capabilities.includes("CLOSE");
  const canConfig = capabilities.includes("CONFIG");
  const busyState = state === "CLOSING";
  const isOffline = state === "OFFLINE";

  const activePendingMode =
    pendingTradingMode && pendingTradingMode !== tradingMode ? pendingTradingMode : null;
  const requestedTarget = requestedMode?.mode ?? null;
  const displayMode = requestedTarget ?? activePendingMode ?? tradingMode;
  const modePending = displayMode !== tradingMode;

  useEffect(() => {
    if (!requestedMode) return;
    if (tradingMode === requestedMode.mode) {
      setRequestedMode(null);
      return;
    }
    // Fast fail/expire before the pending phase was ever rendered: abandon the
    // optimistic thumb once the server reports that exact command as terminal.
    const latestAt = latestModeCommand?.createdAt ? Date.parse(latestModeCommand.createdAt) : NaN;
    if (
      latestModeCommand?.mode === requestedMode.mode &&
      (latestModeCommand.state === "FAILED" || latestModeCommand.state === "EXPIRED") &&
      Number.isFinite(latestAt) &&
      latestAt >= requestedMode.at - 5_000
    ) {
      setRequestedMode(null);
      return;
    }
    if (activePendingMode) {
      sawPendingMode.current = true;
      return;
    }
    // The pending command left the active states: either it completed (the
    // server mode catches up in the same payload) or it failed/expired.
    // Either way the optimistic thumb must fall back to the confirmed mode.
    if (sawPendingMode.current) {
      sawPendingMode.current = false;
      setRequestedMode(null);
    }
  }, [
    activePendingMode,
    latestModeCommand?.createdAt,
    latestModeCommand?.mode,
    latestModeCommand?.state,
    requestedMode,
    tradingMode,
  ]);

  async function invalidate() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["bot", botId] }),
      queryClient.invalidateQueries({ queryKey: ["bots"] }),
      queryClient.invalidateQueries({ queryKey: ["commands"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    ]);
  }

  const mutation = useMutation({
    mutationFn: (input: {
      type: string;
      closeScope?: CloseScope;
      mode?: "AUTO" | "HALF_MANUAL";
    }) =>
      apiPost<CommandResponse>(`/bots/${botId}/commands`, {
        type: input.type,
        ...(input.closeScope ? { closeScope: input.closeScope } : {}),
        ...(input.mode ? { mode: input.mode } : {}),
        idempotencyKey:
          typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`,
      }),
    onSuccess: (result, variables) => {
      toast.success("Đã gửi lệnh", {
        description: result.duplicate
          ? "Đã có lệnh giống hệt đang chờ; hệ thống trả về lệnh gốc."
          : `${variables.type.replaceAll("_", " ")} đang chờ gửi tới EA. Trạng thái cuối do EA xác nhận.`,
      });
      void invalidate();
    },
    onError: (error, variables) => {
      if (variables.type === "SET_MODE") setRequestedMode(null);
      toast.error("Lệnh bị từ chối", { description: errorMessage(error) });
    },
  });

  function send(type: string, scope?: CloseScope, mode?: "AUTO" | "HALF_MANUAL") {
    if (isOffline) {
      toast.error("Bot đang ngoại tuyến", {
        description: "Lệnh sẽ mở khoá khi EA gửi heartbeat mới.",
      });
      return;
    }
    if (type === "SET_MODE" && mode) setRequestedMode({ mode, at: Date.now() });
    mutation.mutate({ type, closeScope: scope, mode });
  }

  function onModeCheckedChange(checked: boolean) {
    const nextMode = checked ? "AUTO" : "HALF_MANUAL";
    if (nextMode === tradingMode || modePending) return;
    send("SET_MODE", undefined, nextMode);
  }

  const pendingType = mutation.isPending ? mutation.variables?.type : undefined;
  const offlineTitle = "Bot ngoại tuyến — điều khiển mở khoá khi heartbeat của EA còn mới";

  const primary = (() => {
    if (state === "RUNNING") {
      return {
        label: "Tạm dừng",
        icon: Pause,
        type: "PAUSE",
        allowed: canPause,
        capability: "PAUSE",
      };
    }
    if (state === "PAUSED") {
      return {
        label: "Tiếp tục",
        icon: Play,
        type: "RESUME",
        allowed: canStart,
        capability: "START",
      };
    }
    return {
      label: tradingMode === "HALF_MANUAL" ? "Chạy 1 chu kỳ" : "Bắt đầu",
      icon: Play,
      type: "START",
      allowed: canStart,
      capability: "START",
    };
  })();

  const PrimaryIcon = primary.icon;

  // Short label for the square phone tile (full label on desktop).
  const primaryShortLabel =
    primary.type === "START"
      ? tradingMode === "HALF_MANUAL"
        ? "1 chu kỳ"
        : "Chạy"
      : primary.label;

  // Phone: small square tile per function (icon over label, whole tile is the
  // touch target). Desktop (sm+): classic inline buttons.
  const tileClass =
    "aspect-square h-auto flex-col gap-1 px-1 text-[11px] leading-tight sm:aspect-auto sm:h-8 sm:min-h-8 sm:flex-row sm:gap-2 sm:px-3 sm:text-sm";

  return (
    <div
      className="grid w-full grid-cols-4 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center"
      aria-busy={mutation.isPending || modePending}
    >
      <Button
        size="sm"
        className={tileClass}
        onClick={() => send(primary.type)}
        disabled={!primary.allowed || isOffline || busyState || mutation.isPending}
        title={
          isOffline
            ? offlineTitle
            : primary.allowed
              ? primary.type === "PAUSE"
                ? "Tạm dừng: không mở lệnh mới và huỷ lưới lệnh chờ; các vị thế đang mở vẫn được quản lý. Dùng Dừng khẩn cấp để đóng tất cả ngay."
                : undefined
              : `Cần quyền ${primary.capability} trên tài khoản này`
        }
      >
        {pendingType === primary.type ? (
          <Loader2 className="h-5 w-5 shrink-0 animate-spin sm:h-4 sm:w-4" />
        ) : (
          <PrimaryIcon className="h-5 w-5 shrink-0 sm:h-4 sm:w-4" />
        )}
        <span className="sm:hidden">{primaryShortLabel}</span>
        <span className="hidden sm:inline">{primary.label}</span>
      </Button>

      {/* No standalone Stop button by design: Pause is the halt-entries
          control, the mode toggle's Half-manual auto-stops after one cycle,
          and Force stop (below, last) is the cut-everything-now control. */}

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="outline"
            className={tileClass}
            disabled={!canClose || isOffline || busyState || mutation.isPending}
            title={isOffline ? offlineTitle : canClose ? undefined : "Cần quyền CLOSE trên tài khoản này"}
          >
            <XCircle className="h-5 w-5 shrink-0 sm:h-4 sm:w-4" />
            <span className="sm:hidden">Đóng</span>
            <span className="hidden sm:inline">Đóng lệnh</span>
            <ChevronDown className="hidden h-3.5 w-3.5 opacity-70 sm:inline" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Chỉ áp dụng cho bot này</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {CLOSE_ACTIONS.map((action) => (
            <DropdownMenuItem
              key={`${action.type}-${action.scope ?? "ALL"}`}
              onSelect={() => setCloseAction(action)}
            >
              {action.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        size="sm"
        variant="destructive"
        className={tileClass}
        onClick={() => setForceStop(true)}
        disabled={!canStop || isOffline || busyState || mutation.isPending}
        title={
          isOffline
            ? offlineTitle
            : canStop
              ? "Dừng khẩn cấp: đóng mọi vị thế và lệnh chờ ngay lập tức"
              : "Cần quyền STOP trên tài khoản này"
        }
      >
        {pendingType === "FORCE_STOP" ? (
          <Loader2 className="h-5 w-5 shrink-0 animate-spin sm:h-4 sm:w-4" />
        ) : (
          <CircleStop className="h-5 w-5 shrink-0 sm:h-4 sm:w-4" />
        )}
        Dừng khẩn cấp
      </Button>

      <div
        className="flex aspect-square flex-col items-center justify-center gap-1 rounded-md border border-border bg-muted/25 px-1 py-1.5 text-center sm:order-last sm:aspect-auto sm:min-h-11 sm:basis-auto sm:flex-row sm:justify-between sm:gap-2 sm:border-0 sm:bg-transparent sm:p-0 sm:text-left"
        title={
          isOffline
            ? offlineTitle
            : canConfig
              ? "Tự động: lặp lại các chu kỳ. Bán thủ công: mỗi lần Bắt đầu chạy đúng một chu kỳ rồi dừng."
              : "Cần quyền CONFIG trên tài khoản này"
        }
      >
        {/* Mobile tile labels (desktop uses the side labels below). */}
        <span className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground sm:hidden">
          Chế độ
          {modePending ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
        </span>
        <span
          className={cn(
            "text-[11px] font-medium leading-tight sm:hidden",
            displayMode === "HALF_MANUAL" ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {displayMode === "AUTO" ? "Tự động" : "Bán thủ công"}
        </span>
        <span
          className={cn(
            "hidden text-xs font-medium sm:inline",
            displayMode === "HALF_MANUAL" ? "text-foreground" : "text-muted-foreground",
          )}
        >
          Bán thủ công
        </span>
        <span className="flex items-center gap-2">
          {modePending ? (
            <span className="hidden items-center gap-1 text-[11px] text-muted-foreground sm:flex">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Đang xác nhận…
            </span>
          ) : null}
          <Switch
            checked={displayMode === "AUTO"}
            onCheckedChange={onModeCheckedChange}
            disabled={!canConfig || isOffline || busyState || mutation.isPending || modePending}
            aria-label="Chế độ giao dịch"
          />
        </span>
        <span
          className={cn(
            "hidden text-xs font-medium sm:inline",
            displayMode === "AUTO" ? "text-foreground" : "text-muted-foreground",
          )}
        >
          Tự động
        </span>
      </div>

      {isOffline ? (
        <p className="col-span-full order-last text-xs text-amber-300 sm:basis-full">
          Bot ngoại tuyến — lệnh bị khoá cho tới khi EA gửi heartbeat mới. Trạng thái hiển thị
          là trạng thái cuối EA thực sự báo cáo.
        </p>
      ) : null}

      <AlertDialog open={closeAction !== null} onOpenChange={(open) => !open && setCloseAction(null)}>
        <AlertDialogContent className="w-[calc(100vw-2rem)]">
          <AlertDialogHeader>
            <AlertDialogTitle>{closeAction?.label ?? "Đóng lệnh"}?</AlertDialogTitle>
            <AlertDialogDescription>
              {closeAction?.description} Thao tác này gửi một lệnh cho <strong>{botName}</strong>. Lệnh
              chỉ được đánh dấu hoàn thành khi EA báo cáo không còn vị thế nào trong phạm vi. Nếu còn
              sót, lệnh thất bại kèm số lượng còn lại. Khi bot đang chạy, lưới có thể dựng lại ngay
              sau khi đóng, nên hãy tạm dừng bot trước nếu muốn giữ nguyên việc đóng.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={mutation.isPending}
              onClick={() => {
                if (closeAction) send(closeAction.type, closeAction.scope);
                setCloseAction(null);
              }}
            >
              Gửi lệnh đóng
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={forceStop} onOpenChange={setForceStop}>
        <AlertDialogContent className="w-[calc(100vw-2rem)]">
          <AlertDialogHeader>
            <AlertDialogTitle>Dừng khẩn cấp {botName}?</AlertDialogTitle>
            <AlertDialogDescription>
              Mọi vị thế đang mở và lệnh chờ đúng magic + ký hiệu của bot này sẽ bị đóng ngay, sau đó
              bot dừng. Không chờ chu kỳ hiện tại kết thúc. Thao tác này không thể hoàn tác.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Huỷ</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={mutation.isPending}
              onClick={() => {
                send("FORCE_STOP");
                setForceStop(false);
              }}
            >
              Dừng khẩn cấp và đóng tất cả
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
