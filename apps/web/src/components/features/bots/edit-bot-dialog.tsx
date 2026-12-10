"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { updateBotSchema, type UpdateBotInput } from "@mt5/validation";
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
import { apiGet, apiPatch, errorMessage } from "@/lib/client/api";
import { botStateLabel } from "@/lib/client/format";
import type {
  BrokerServerItem,
  Paginated,
  TerminalItem,
  VpsListItem,
} from "@/lib/client/types";
import { BrokerServerDatalists } from "./broker-server-datalist";

interface EditBotDialogProps {
  botId: string;
  name: string;
  strategy: string;
  symbol: string;
  magicNumber: number;
  tradingMode: "AUTO" | "HALF_MANUAL";
  account: { login: string; server: string; broker: string; currency: string };
  terminal: { id: string; terminalKey: string; vpsId: string };
}

export function EditBotDialog(props: EditBotDialogProps) {
  const { botId, account, terminal } = props;
  const [open, setOpen] = useState(false);
  /** Selected VPS (filters the terminal select). */
  const [vpsId, setVpsId] = useState(terminal.vpsId);
  /** Selected terminal the bot should run on. */
  const [terminalChoice, setTerminalChoice] = useState(terminal.id);
  const queryClient = useQueryClient();

  const vpsQuery = useQuery<Paginated<VpsListItem>>({
    queryKey: ["vps", "options"],
    queryFn: () => apiGet("/vps?page=1&pageSize=100"),
    enabled: open,
    staleTime: 30_000,
  });

  const terminalsQuery = useQuery<Paginated<TerminalItem>>({
    queryKey: ["terminals", "options"],
    queryFn: () => apiGet("/terminals?page=1&pageSize=100"),
    enabled: open,
    staleTime: 30_000,
  });

  const brokerServersQuery = useQuery<Paginated<BrokerServerItem>>({
    queryKey: ["broker-servers"],
    queryFn: () => apiGet("/broker-servers"),
    enabled: open,
    staleTime: 30_000,
  });

  const formDefaults: UpdateBotInput = {
    name: props.name,
    strategy: props.strategy,
    symbol: props.symbol,
    magicNumber: props.magicNumber,
    tradingMode: props.tradingMode,
    accountLogin: account.login,
    accountServer: account.server,
    accountBroker: account.broker,
    accountCurrency: account.currency,
    terminalKey: terminal.terminalKey,
  };

  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<UpdateBotInput>({
    resolver: zodResolver(updateBotSchema),
    defaultValues: formDefaults,
  });

  const brokerValue = watch("accountBroker") ?? "";
  const tradingModeValue = watch("tradingMode") ?? "AUTO";

  const allTerminals = terminalsQuery.data?.items ?? [];
  const terminalsForVps = allTerminals.filter((item) => item.vps.id === vpsId);
  const chosenTerminal = allTerminals.find((item) => item.id === terminalChoice);

  function handleVpsChange(value: string) {
    setVpsId(value);
    if (chosenTerminal && chosenTerminal.vps.id !== value) {
      setTerminalChoice("");
      setValue("terminalId", undefined);
    }
  }

  function handleTerminalChoiceChange(value: string) {
    setTerminalChoice(value);
    setValue("terminalId", value || undefined);
    const item = allTerminals.find((candidate) => candidate.id === value);
    if (item) {
      setVpsId(item.vps.id);
      setValue("terminalKey", item.terminalKey, { shouldValidate: true });
    }
  }

  async function onSubmit(values: UpdateBotInput) {
    try {
      const payload: UpdateBotInput = {
        ...values,
        accountBroker: values.accountBroker?.trim() || undefined,
        accountCurrency: values.accountCurrency?.trim().toUpperCase() || undefined,
        terminalId: terminalChoice || undefined,
        terminalKey: values.terminalKey?.trim() || undefined,
      };
      await apiPatch(`/bots/${botId}`, payload);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["bot", botId] }),
        queryClient.invalidateQueries({ queryKey: ["bots"] }),
        queryClient.invalidateQueries({ queryKey: ["terminals"] }),
        queryClient.invalidateQueries({ queryKey: ["broker-servers"] }),
      ]);
      toast.success("Đã cập nhật bot", {
        description:
          "Nếu đổi magic, tài khoản hoặc terminal key, hãy sửa các input của EA cho khớp trước khi chạy.",
      });
      setOpen(false);
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      reset(formDefaults);
      setVpsId(terminal.vpsId);
      setTerminalChoice(terminal.id);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Pencil />
          Sửa
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Sửa bot</DialogTitle>
          <DialogDescription>
            Sửa thông tin bot, tài khoản giao dịch và terminal. Các trường định danh (magic,
            tài khoản, terminal) cần khớp với input của EA sau khi lưu.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
          <div className="space-y-3">
            <p className="text-sm font-medium">Bot</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tên" error={errors.name?.message}>
                <Input id="bot-name" {...register("name")} />
              </Field>
              <Field label="Chiến lược" error={errors.strategy?.message}>
                <Input id="bot-strategy" {...register("strategy")} />
              </Field>
              <Field label="Ký hiệu" error={errors.symbol?.message}>
                <Input id="bot-symbol" placeholder="XAUUSD.c" {...register("symbol")} />
              </Field>
              <Field label="Magic number" error={errors.magicNumber?.message}>
                <Input
                  id="bot-magic"
                  type="number"
                  min={1}
                  step={1}
                  {...register("magicNumber", { valueAsNumber: true })}
                />
              </Field>
              <Field label="Chế độ giao dịch" error={errors.tradingMode?.message}>
                <Select
                  value={tradingModeValue}
                  onValueChange={(value) =>
                    setValue("tradingMode", value as "AUTO" | "HALF_MANUAL", {
                      shouldValidate: true,
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AUTO">Tự động — lặp chu kỳ liên tục</SelectItem>
                    <SelectItem value="HALF_MANUAL">Bán thủ công — mỗi lần chạy đúng 1 chu kỳ</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <p className="text-xs text-muted-foreground">
              Ký hiệu phải khớp biểu đồ MT5 EA đang gắn; magic phải khớp input InpMagic của EA.
            </p>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-medium">Tài khoản giao dịch</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Login tài khoản" error={errors.accountLogin?.message}>
                <Input id="bot-account-login" inputMode="numeric" {...register("accountLogin")} />
              </Field>
              <Field label="Server tài khoản" error={errors.accountServer?.message}>
                <Input id="bot-account-server" list="edit-servers" {...register("accountServer")} />
              </Field>
              <Field label="Broker (tuỳ chọn)" error={errors.accountBroker?.message}>
                <Input id="bot-account-broker" list="edit-brokers" {...register("accountBroker")} />
              </Field>
              <Field label="Loại tiền (tuỳ chọn)" error={errors.accountCurrency?.message}>
                <Input id="bot-account-currency" maxLength={3} {...register("accountCurrency")} />
              </Field>
            </div>
            <BrokerServerDatalists
              idPrefix="edit"
              items={brokerServersQuery.data?.items ?? []}
              broker={brokerValue}
            />
            <p className="text-xs text-muted-foreground">
              Chọn broker/server từ danh sách đã lưu hoặc gõ mới. Đổi login/server thì MT5 trên
              terminal phải đăng nhập đúng tài khoản đó.
            </p>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-medium">Terminal</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="VPS">
                <Select value={vpsId} onValueChange={handleVpsChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Chọn một VPS" />
                  </SelectTrigger>
                  <SelectContent>
                    {(vpsQuery.data?.items ?? []).map((vps) => (
                      <SelectItem key={vps.id} value={vps.id}>
                        {vps.name}
                        {vps.hostname ? ` · ${vps.hostname}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Terminal" error={errors.terminalId?.message}>
                <Select
                  value={terminalChoice}
                  onValueChange={handleTerminalChoiceChange}
                  disabled={!vpsId}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={vpsId ? "Chọn một terminal" : "Chọn VPS trước"} />
                  </SelectTrigger>
                  <SelectContent>
                    {terminalsForVps.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.terminalKey} · {botStateLabel(item.status)}
                        {item.botCount > 0 ? ` · ${item.botCount} bot` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <div className="sm:col-span-2">
                <Field label="Terminal key" error={errors.terminalKey?.message}>
                  <Input id="bot-terminal-key" {...register("terminalKey")} />
                </Field>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Terminal key thuộc về cả terminal nên đổi sẽ áp cho mọi bot trên terminal này,
              và input TerminalKey của EA từng bot phải nhập đúng key mới.
            </p>
          </div>

          {errors.root?.message ? (
            <div className="rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {errors.root.message}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Huỷ
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              Lưu thay đổi
            </Button>
          </DialogFooter>
        </form>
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
