"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { createBotSchema, type CreateBotInput } from "@mt5/validation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiGet, apiPost, errorMessage } from "@/lib/client/api";
import type { Paginated, TerminalItem, VpsListItem } from "@/lib/client/types";

interface CreatedBot {
  id: string;
  name: string;
  botKey: string;
  accountId: string;
  terminalId: string;
}

/** Sentinel select value: pre-create a brand-new terminal by key instead of picking one. */
const NEW_TERMINAL = "__new__";

export function CreateBotDialog() {
  const [open, setOpen] = useState(false);
  /** Selected VPS (filters the terminal select). */
  const [vpsId, setVpsId] = useState("");
  /** Selected terminal id, NEW_TERMINAL for manual pre-create, or "" if none. */
  const [terminalChoice, setTerminalChoice] = useState("");
  const [created, setCreated] = useState<CreatedBot | null>(null);
  const queryClient = useQueryClient();

  const terminalsQuery = useQuery<Paginated<TerminalItem>>({
    queryKey: ["terminals", "options"],
    queryFn: () => apiGet("/terminals?page=1&pageSize=100"),
    enabled: open,
    staleTime: 30_000,
  });

  const vpsQuery = useQuery<Paginated<VpsListItem>>({
    queryKey: ["vps", "options"],
    queryFn: () => apiGet("/vps?page=1&pageSize=100"),
    enabled: open,
    staleTime: 30_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<CreateBotInput>({
    resolver: zodResolver(createBotSchema),
    defaultValues: {
      name: "",
      strategy: "",
      symbol: "",
      magicNumber: undefined,
      accountLogin: "",
      accountServer: "",
      accountBroker: "",
      accountCurrency: "USD",
    },
  });

  const terminalsForVps = (terminalsQuery.data?.items ?? []).filter(
    (terminal) => terminal.vps.id === vpsId,
  );

  function handleVpsChange(value: string) {
    setVpsId(value);
    setTerminalChoice("");
    setValue("terminalId", undefined);
    setValue("vpsId", value);
    setValue("terminalKey", undefined);
    setValue("terminalPath", undefined);
  }

  function handleTerminalChoiceChange(value: string) {
    setTerminalChoice(value);
    if (value === NEW_TERMINAL) {
      setValue("terminalId", undefined);
      setValue("vpsId", vpsId);
    } else {
      setValue("terminalId", value);
      setValue("vpsId", undefined);
      setValue("terminalKey", undefined);
      setValue("terminalPath", undefined);
    }
  }

  async function onSubmit(values: CreateBotInput) {
    try {
      const isNewTerminal = terminalChoice === NEW_TERMINAL;
      const payload: CreateBotInput = {
        ...values,
        accountBroker: values.accountBroker || undefined,
        accountCurrency: values.accountCurrency || undefined,
        terminalId: isNewTerminal ? undefined : terminalChoice || undefined,
        vpsId: isNewTerminal ? vpsId : undefined,
        terminalKey: isNewTerminal ? values.terminalKey?.trim() : undefined,
        terminalPath: isNewTerminal
          ? values.terminalPath?.trim() || undefined
          : undefined,
      };
      const result = await apiPost<CreatedBot>("/bots", payload);
      await queryClient.invalidateQueries({ queryKey: ["bots"] });
      await queryClient.invalidateQueries({ queryKey: ["terminals"] });
      await queryClient.invalidateQueries({ queryKey: ["vps"] });
      setCreated(result);
      toast.success("Bot created", {
        description: "Attach the bridge EA and enter the bot key shown next.",
      });
      reset();
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setCreated(null);
      setVpsId("");
      setTerminalChoice("");
      reset();
    }
  }

  const terminalAssignmentError =
    errors.terminalId?.message ??
    errors.vpsId?.message ??
    errors.terminalKey?.message ??
    errors.terminalPath?.message;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus />
          New bot
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Create bot</DialogTitle>
          <DialogDescription>
            Bind one symbol and magic number on an account to a terminal. The magic number must be
            unique per account; the EA validates it at registration.
          </DialogDescription>
        </DialogHeader>

        {created ? (
          <div className="space-y-4">
            <div className="rounded-md border border-emerald-500/25 bg-emerald-500/10 p-4 text-sm text-emerald-100">
              <p className="font-medium">Bot created: {created.name}</p>
              <p className="mt-1 text-emerald-200/80">
                Use these values in the EA inputs on the terminal. The bot key is the EA&apos;s
                credential for this bot — treat it as sensitive.
              </p>
            </div>
            <div className="grid gap-3 rounded-md border border-border bg-muted/40 p-4 text-sm sm:grid-cols-2">
              <div>
                <p className="text-xs uppercase text-muted-foreground">Bot key</p>
                <p className="break-all font-mono text-xs">{created.botKey}</p>
              </div>
              <div>
                <p className="text-xs uppercase text-muted-foreground">Bot ID</p>
                <p className="break-all font-mono text-xs">{created.id}</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Open the bot page for the full EA input checklist and terminal key.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                Close
              </Button>
              <Button asChild>
                <a href={`/bots/${created.id}`}>Open bot</a>
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Bot name" error={errors.name?.message}>
                <Input placeholder="EURUSD breakout" {...register("name")} />
              </Field>
              <Field label="Strategy" error={errors.strategy?.message}>
                <Input placeholder="London breakout v2" {...register("strategy")} />
              </Field>
              <Field label="Symbol" error={errors.symbol?.message}>
                <Input placeholder="EURUSD" {...register("symbol")} />
              </Field>
              <Field label="Magic number" error={errors.magicNumber?.message}>
                <Input
                  type="number"
                  min={1}
                  step={1}
                  placeholder="10001"
                  {...register("magicNumber", { valueAsNumber: true })}
                />
              </Field>
            </div>

            <div className="space-y-3">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="VPS" error={errors.vpsId?.message}>
                  <Select value={vpsId} onValueChange={handleVpsChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a VPS" />
                    </SelectTrigger>
                    <SelectContent>
                      {vpsQuery.data?.items.length ? (
                        vpsQuery.data.items.map((vps) => (
                          <SelectItem key={vps.id} value={vps.id}>
                            {vps.name}
                            {vps.hostname ? ` · ${vps.hostname}` : ""}
                          </SelectItem>
                        ))
                      ) : (
                        <SelectItem value="__none__" disabled>
                          No VPS records yet — create one on the VPS page first
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </Field>

                <div className="space-y-2">
                  <Label>Terminal</Label>
                  <Select
                    value={terminalChoice}
                    onValueChange={handleTerminalChoiceChange}
                    disabled={!vpsId}
                  >
                    <SelectTrigger>
                      <SelectValue
                        placeholder={vpsId ? "Select a terminal" : "Select a VPS first"}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {terminalsForVps.map((terminal) => (
                        <SelectItem key={terminal.id} value={terminal.id}>
                          {terminal.terminalKey} · {terminal.status}
                          {terminal.botCount > 0 ? ` · ${terminal.botCount} bot(s)` : ""}
                        </SelectItem>
                      ))}
                      <SelectItem value={NEW_TERMINAL}>
                        New terminal (pre-create with a key)…
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {vpsId && terminalsForVps.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No terminals are registered on this VPS yet. Choose “New terminal” to
                  pre-create one now, or enroll the agent from the VPS page so it can
                  discover the terminals installed there.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Pick an existing terminal discovered by the agent on this VPS. Only choose
                  “New terminal” when the terminal is not registered yet.
                </p>
              )}

              {terminalChoice === NEW_TERMINAL ? (
                <div className="grid gap-4 rounded-md border border-border bg-muted/20 p-3 sm:grid-cols-2">
                  <Field label="Terminal key" error={errors.terminalKey?.message}>
                    <Input placeholder="mt5-main" {...register("terminalKey")} />
                  </Field>
                  <Field
                    label="Terminal path (optional)"
                    error={errors.terminalPath?.message}
                  >
                    <Input
                      placeholder="C:\Program Files\MetaTrader 5\terminal64.exe"
                      {...register("terminalPath")}
                    />
                  </Field>
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    Creates an OFFLINE terminal placeholder with this key on the selected VPS,
                    so the bot and its botKey can be prepared before discovery. When the agent
                    later reports this key, it reuses this terminal row.
                  </p>
                </div>
              ) : null}

              {terminalAssignmentError ? (
                <p className="text-xs text-red-400">{terminalAssignmentError}</p>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Account login" error={errors.accountLogin?.message}>
                <Input placeholder="51234567" inputMode="numeric" {...register("accountLogin")} />
              </Field>
              <Field label="Account server" error={errors.accountServer?.message}>
                <Input placeholder="Broker-Live01" {...register("accountServer")} />
              </Field>
              <Field label="Broker (optional)" error={errors.accountBroker?.message}>
                <Input placeholder="Broker Ltd" {...register("accountBroker")} />
              </Field>
              <Field label="Currency (optional)" error={errors.accountCurrency?.message}>
                <Input placeholder="USD" maxLength={3} {...register("accountCurrency")} />
              </Field>
            </div>

            {errors.root?.message ? (
              <div className="rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
                {errors.root.message}
              </div>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="animate-spin" /> : null}
                Create bot
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {children}
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
    </div>
  );
}
