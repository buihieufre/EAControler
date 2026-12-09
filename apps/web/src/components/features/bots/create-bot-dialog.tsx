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
import type { Paginated, TerminalItem } from "@/lib/client/types";

interface CreatedBot {
  id: string;
  name: string;
  botKey: string;
  accountId: string;
  terminalId: string;
}

export function CreateBotDialog() {
  const [open, setOpen] = useState(false);
  const [terminalId, setTerminalId] = useState("");
  const [created, setCreated] = useState<CreatedBot | null>(null);
  const queryClient = useQueryClient();

  const terminalsQuery = useQuery<Paginated<TerminalItem>>({
    queryKey: ["terminals", "options"],
    queryFn: () => apiGet("/terminals?page=1&pageSize=100"),
    enabled: open,
    staleTime: 30_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateBotInput>({
    resolver: zodResolver(createBotSchema),
    defaultValues: {
      name: "",
      strategy: "",
      symbol: "",
      magicNumber: undefined,
      terminalId: "",
      accountLogin: "",
      accountServer: "",
      accountBroker: "",
      accountCurrency: "USD",
    },
  });

  async function onSubmit(values: CreateBotInput) {
    if (!terminalId) {
      setError("root", { message: "Select the terminal where this bot will run." });
      return;
    }
    try {
      const result = await apiPost<CreatedBot>("/bots", {
        ...values,
        terminalId,
        accountBroker: values.accountBroker || undefined,
        accountCurrency: values.accountCurrency || undefined,
      });
      await queryClient.invalidateQueries({ queryKey: ["bots"] });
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
      setTerminalId("");
      reset();
    }
  }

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

            <div className="space-y-2">
              <Label>Terminal</Label>
              <Select value={terminalId} onValueChange={setTerminalId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a discovered terminal" />
                </SelectTrigger>
                <SelectContent>
                  {terminalsQuery.data?.items.length ? (
                    terminalsQuery.data.items.map((terminal) => (
                      <SelectItem key={terminal.id} value={terminal.id}>
                        {terminal.vps.name} · {terminal.terminalKey}
                      </SelectItem>
                    ))
                  ) : (
                    <SelectItem value="__none__" disabled>
                      No terminals discovered yet
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                The terminal must exist on an enrolled VPS. If the list is empty, enroll the agent
                and wait for discovery.
              </p>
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
