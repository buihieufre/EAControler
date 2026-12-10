"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  CircleStop,
  Loader2,
  Pause,
  Play,
  Square,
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
    label: "Close winning positions",
    description: "Closes only positions currently in profit (magic and symbol of this bot).",
  },
  {
    type: "CLOSE_LOSING",
    label: "Close losing positions",
    description: "Closes only positions currently at a loss (magic and symbol of this bot).",
  },
  {
    type: "CLOSE_ALL",
    scope: "POSITIONS",
    label: "Close open positions",
    description: "Closes every open position of this bot.",
  },
  {
    type: "CLOSE_ALL",
    scope: "PENDING",
    label: "Delete pending orders",
    description: "Deletes every pending order of this bot.",
  },
  {
    type: "CLOSE_ALL",
    scope: "BOTH",
    label: "Close positions and pending orders",
    description: "Closes every position and deletes every pending order of this bot.",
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
      toast.success("Command queued", {
        description: result.duplicate
          ? "An identical command already exists; the original was returned."
          : `${variables.type.replaceAll("_", " ")} is waiting for delivery. Final state is verified by the EA.`,
      });
      void invalidate();
    },
    onError: (error, variables) => {
      if (variables.type === "SET_MODE") setRequestedMode(null);
      toast.error("Command rejected", { description: errorMessage(error) });
    },
  });

  function send(type: string, scope?: CloseScope, mode?: "AUTO" | "HALF_MANUAL") {
    if (isOffline) {
      toast.error("Bot is offline", {
        description: "Commands unlock after the EA sends a fresh heartbeat.",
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
  const offlineTitle = "Bot is offline — controls unlock when the EA heartbeat is fresh";

  const primary = (() => {
    if (state === "RUNNING") {
      return {
        label: "Pause",
        icon: Pause,
        type: "PAUSE",
        allowed: canPause,
        capability: "PAUSE",
      };
    }
    if (state === "PAUSED") {
      return {
        label: "Resume",
        icon: Play,
        type: "RESUME",
        allowed: canStart,
        capability: "START",
      };
    }
    return {
      label: tradingMode === "HALF_MANUAL" ? "Start one cycle" : "Start",
      icon: Play,
      type: "START",
      allowed: canStart,
      capability: "START",
    };
  })();

  const PrimaryIcon = primary.icon;

  const touchButtonClass = "min-h-11 flex-1 sm:min-h-8 sm:flex-none";

  return (
    <div
      className="flex w-full flex-wrap items-center gap-2 sm:w-auto"
      aria-busy={mutation.isPending || modePending}
    >
      <Button
        size="sm"
        className={touchButtonClass}
        onClick={() => send(primary.type)}
        disabled={!primary.allowed || isOffline || busyState || mutation.isPending}
        title={
          isOffline
            ? offlineTitle
            : primary.allowed
              ? undefined
              : `Requires ${primary.capability} permission on this account`
        }
      >
        {pendingType === primary.type ? <Loader2 className="animate-spin" /> : <PrimaryIcon />}
        {primary.label}
      </Button>

      <Button
        size="sm"
        variant="outline"
        className={touchButtonClass}
        onClick={() => send("STOP")}
        disabled={!canStop || state === "STOPPED" || isOffline || busyState || mutation.isPending}
        title={
          isOffline
            ? offlineTitle
            : canStop
              ? "Graceful stop: no new cycles, the current cycle is allowed to finish"
              : "Requires STOP permission on this account"
        }
      >
        {pendingType === "STOP" ? <Loader2 className="animate-spin" /> : <Square />}
        Stop
      </Button>

      <Button
        size="sm"
        variant="destructive"
        className={touchButtonClass}
        onClick={() => setForceStop(true)}
        disabled={!canStop || isOffline || busyState || mutation.isPending}
        title={
          isOffline
            ? offlineTitle
            : canStop
              ? "Force stop: closes every position and pending order immediately"
              : "Requires STOP permission on this account"
        }
      >
        <CircleStop />
        Force stop
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="outline"
            className={touchButtonClass}
            disabled={!canClose || isOffline || busyState || mutation.isPending}
            title={isOffline ? offlineTitle : canClose ? undefined : "Requires CLOSE permission on this account"}
          >
            <XCircle />
            Close exposure
            <ChevronDown className="h-3.5 w-3.5 opacity-70" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuLabel>Scoped to this bot</DropdownMenuLabel>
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

      <div
        className="order-last flex min-h-11 basis-full items-center justify-between gap-2 rounded-md border border-border bg-muted/25 px-3 py-1.5 sm:basis-auto sm:border-0 sm:bg-transparent sm:p-0"
        title={
          isOffline
            ? offlineTitle
            : canConfig
              ? "Auto: loop cycles. Half-manual: one cycle per Start, then stop."
              : "Requires CONFIG permission on this account"
        }
      >
        <span
          className={cn(
            "text-xs font-medium",
            displayMode === "HALF_MANUAL" ? "text-foreground" : "text-muted-foreground",
          )}
        >
          Half-manual
        </span>
        <span className="flex items-center gap-2">
          {modePending ? (
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Confirming…
            </span>
          ) : null}
          <Switch
            checked={displayMode === "AUTO"}
            onCheckedChange={onModeCheckedChange}
            disabled={!canConfig || isOffline || busyState || mutation.isPending || modePending}
            aria-label="Trading mode"
          />
        </span>
        <span
          className={cn(
            "text-xs font-medium",
            displayMode === "AUTO" ? "text-foreground" : "text-muted-foreground",
          )}
        >
          Auto
        </span>
      </div>

      {isOffline ? (
        <p className="order-last basis-full text-xs text-amber-300">
          Bot offline — commands are locked until the EA sends a fresh heartbeat. The status
          shown is the last state the EA actually reported.
        </p>
      ) : null}

      <AlertDialog open={closeAction !== null} onOpenChange={(open) => !open && setCloseAction(null)}>
        <AlertDialogContent className="w-[calc(100vw-2rem)]">
          <AlertDialogHeader>
            <AlertDialogTitle>{closeAction?.label ?? "Close exposure"}?</AlertDialogTitle>
            <AlertDialogDescription>
              {closeAction?.description} This sends a command for <strong>{botName}</strong>. The
              command is only marked complete after the EA reports zero remaining positions in
              scope. If anything remains, the command fails with the remaining counts. While the bot
              is running it may re-arm its grid immediately, so pause it first if the close should
              stick.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={mutation.isPending}
              onClick={() => {
                if (closeAction) send(closeAction.type, closeAction.scope);
                setCloseAction(null);
              }}
            >
              Send close command
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={forceStop} onOpenChange={setForceStop}>
        <AlertDialogContent className="w-[calc(100vw-2rem)]">
          <AlertDialogHeader>
            <AlertDialogTitle>Force stop {botName}?</AlertDialogTitle>
            <AlertDialogDescription>
              Every open position and pending order with this bot&apos;s magic and symbol is closed
              immediately, then the bot stops. Nothing waits for the current cycle. This cannot be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={mutation.isPending}
              onClick={() => {
                send("FORCE_STOP");
                setForceStop(false);
              }}
            >
              Force stop and close all
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
