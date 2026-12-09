"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Loader2, Pause, Play, Square, XCircle } from "lucide-react";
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

const CLOSE_LABELS: Record<CloseScope, string> = {
  POSITIONS: "Close open positions",
  PENDING: "Delete pending orders",
  BOTH: "Close positions and pending orders",
};

interface CommandResponse {
  command: { id: string; state: string };
  duplicate: boolean;
}

export function CommandControls({
  botId,
  botName,
  state,
  capabilities,
}: {
  botId: string;
  botName: string;
  state: BotState;
  capabilities: Capability[];
}) {
  const queryClient = useQueryClient();
  const [closeScope, setCloseScope] = useState<CloseScope | null>(null);

  const canStart = capabilities.includes("START");
  const canPause = capabilities.includes("PAUSE");
  const canStop = capabilities.includes("STOP");
  const canClose = capabilities.includes("CLOSE");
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
    mutationFn: (input: { type: string; closeScope?: CloseScope }) =>
      apiPost<CommandResponse>(`/bots/${botId}/commands`, {
        type: input.type,
        ...(input.closeScope ? { closeScope: input.closeScope } : {}),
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

  function send(type: string, scope?: CloseScope) {
    mutation.mutate({ type, closeScope: scope });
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
      label: "Start",
      icon: Play,
      type: "START",
      allowed: canStart,
      capability: "START",
    };
  })();

  const PrimaryIcon = primary.icon;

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
        title={canStop ? undefined : "Requires STOP permission on this account"}
      >
        <Square />
        Stop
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
          {(Object.keys(CLOSE_LABELS) as CloseScope[]).map((scope) => (
            <DropdownMenuItem key={scope} onSelect={() => setCloseScope(scope)}>
              {CLOSE_LABELS[scope]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <AlertDialog open={closeScope !== null} onOpenChange={(open) => !open && setCloseScope(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {closeScope ? CLOSE_LABELS[closeScope] : "Close exposure"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This sends a scoped close command for <strong>{botName}</strong>. The command is only
              marked complete after the EA reports zero remaining positions and orders in scope.
              If anything remains, the command fails with the remaining counts.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={mutation.isPending}
              onClick={() => {
                if (closeScope) send("CLOSE_ALL", closeScope);
                setCloseScope(null);
              }}
            >
              Send close command
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
