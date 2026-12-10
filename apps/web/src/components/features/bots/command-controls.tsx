"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  CircleStop,
  Loader2,
  Pause,
  Play,
  Square,
  ToggleLeft,
  ToggleRight,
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
import { apiPost, errorMessage } from "@/lib/client/api";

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
  capabilities,
}: {
  botId: string;
  botName: string;
  state: BotState;
  tradingMode: "AUTO" | "HALF_MANUAL";
  capabilities: Capability[];
}) {
  const queryClient = useQueryClient();
  const [closeAction, setCloseAction] = useState<CloseAction | null>(null);
  const [forceStop, setForceStop] = useState(false);

  const canStart = capabilities.includes("START");
  const canPause = capabilities.includes("PAUSE");
  const canStop = capabilities.includes("STOP");
  const canClose = capabilities.includes("CLOSE");
  const canConfig = capabilities.includes("CONFIG");
  const busyState = state === "CLOSING";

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
    onError: (error) => {
      toast.error("Command rejected", { description: errorMessage(error) });
    },
  });

  function send(type: string, scope?: CloseScope, mode?: "AUTO" | "HALF_MANUAL") {
    mutation.mutate({ type, closeScope: scope, mode });
  }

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
  const ModeIcon = tradingMode === "AUTO" ? ToggleRight : ToggleLeft;
  const nextMode = tradingMode === "AUTO" ? "HALF_MANUAL" : "AUTO";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        onClick={() => send(primary.type)}
        disabled={!primary.allowed || busyState || mutation.isPending}
        title={primary.allowed ? undefined : `Requires ${primary.capability} permission on this account`}
      >
        {mutation.isPending ? <Loader2 className="animate-spin" /> : <PrimaryIcon />}
        {primary.label}
      </Button>

      <Button
        size="sm"
        variant="outline"
        onClick={() => send("STOP")}
        disabled={!canStop || state === "STOPPED" || state === "OFFLINE" || busyState || mutation.isPending}
        title={
          canStop
            ? "Graceful stop: no new cycles, the current cycle is allowed to finish"
            : "Requires STOP permission on this account"
        }
      >
        <Square />
        Stop
      </Button>

      <Button
        size="sm"
        variant="destructive"
        onClick={() => setForceStop(true)}
        disabled={!canStop || state === "OFFLINE" || busyState || mutation.isPending}
        title={
          canStop
            ? "Force stop: closes every position and pending order immediately"
            : "Requires STOP permission on this account"
        }
      >
        <CircleStop />
        Force stop
      </Button>

      <Button
        size="sm"
        variant="ghost"
        onClick={() => send("SET_MODE", undefined, nextMode)}
        disabled={!canConfig || mutation.isPending}
        title={
          canConfig
            ? "Auto: loop cycles. Half-manual: one cycle per Start, then stop."
            : "Requires CONFIG permission on this account"
        }
      >
        <ModeIcon />
        Mode: {tradingMode === "AUTO" ? "Auto" : "Half-manual"}
      </Button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size="sm"
            variant="outline"
            disabled={!canClose || busyState || mutation.isPending}
            title={canClose ? undefined : "Requires CLOSE permission on this account"}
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

      <AlertDialog open={closeAction !== null} onOpenChange={(open) => !open && setCloseAction(null)}>
        <AlertDialogContent>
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
        <AlertDialogContent>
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
