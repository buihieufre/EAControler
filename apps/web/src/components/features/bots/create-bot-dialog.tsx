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
import { botStateLabel } from "@/lib/client/format";
import type {
  BotTemplateItem,
  BrokerServerItem,
  Paginated,
  TerminalItem,
  VpsListItem,
} from "@/lib/client/types";
import { BrokerServerDatalists } from "./broker-server-datalist";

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

  const templatesQuery = useQuery<Paginated<BotTemplateItem>>({
    queryKey: ["bot-templates"],
    queryFn: () => apiGet("/bot-templates"),
    enabled: open,
    staleTime: 30_000,
  });

  const brokerServersQuery = useQuery<Paginated<BrokerServerItem>>({
    queryKey: ["broker-servers"],
    queryFn: () => apiGet("/broker-servers"),
    enabled: open,
    staleTime: 30_000,
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    getValues,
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
      tradingMode: "AUTO",
    },
  });

  const brokerValue = watch("accountBroker") ?? "";
  const tradingModeValue = watch("tradingMode") ?? "AUTO";
  const templateValue = watch("templateId") ?? "";

  /** Copies a template's defaults into the form. Everything stays editable:
   * the template magic is only a starting point for this bot. */
  function handleTemplateChange(value: string) {
    if (value === "__none__") {
      setValue("templateId", undefined);
      return;
    }
    const template = (templatesQuery.data?.items ?? []).find((item) => item.id === value);
    setValue("templateId", value);
    if (!template) return;
    setValue("strategy", template.strategy, { shouldValidate: true });
    setValue("symbol", template.symbol, { shouldValidate: true });
    setValue("magicNumber", template.magicNumber, { shouldValidate: true });
    setValue("tradingMode", template.tradingMode, { shouldValidate: true });
    if (template.broker) setValue("accountBroker", template.broker);
    if (template.server) setValue("accountServer", template.server);
    if (template.currency) setValue("accountCurrency", template.currency);
    if (!getValues("name")?.trim()) setValue("name", template.name, { shouldValidate: true });
  }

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
        accountBroker: values.accountBroker?.trim() || undefined,
        accountCurrency: values.accountCurrency?.trim().toUpperCase() || undefined,
        templateId: values.templateId || undefined,
        tradingMode: values.tradingMode || undefined,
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
      toast.success("Đã tạo bot", {
        description: "Gắn EA cầu nối và nhập bot key hiển thị ở bước tiếp theo.",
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
          Bot mới
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Tạo bot</DialogTitle>
          <DialogDescription>
            Gắn một ký hiệu và magic number trên một tài khoản vào một terminal. Magic number phải
            duy nhất cho mỗi tài khoản; EA sẽ kiểm tra khi đăng ký.
          </DialogDescription>
        </DialogHeader>

        {created ? (
          <div className="space-y-4">
            <div className="rounded-md border border-emerald-500/25 bg-emerald-500/10 p-4 text-sm text-emerald-100">
              <p className="font-medium">Đã tạo bot: {created.name}</p>
              <p className="mt-1 text-emerald-200/80">
                Dùng các giá trị này trong input của EA trên terminal. Bot key là thông tin đăng
                nhập của EA cho bot này — hãy coi như nhạy cảm.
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
              Mở trang bot để xem checklist input EA đầy đủ và terminal key.
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={() => handleOpenChange(false)}>
                Đóng
              </Button>
              <Button asChild>
                <a href={`/bots/${created.id}`}>Mở bot</a>
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
            <div className="space-y-2">
              <Label>Mẫu bot (tuỳ chọn)</Label>
              <Select value={templateValue} onValueChange={handleTemplateChange}>
                <SelectTrigger>
                  <SelectValue placeholder="Chọn mẫu để điền sẵn chiến lược, ký hiệu, magic, broker/server…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Không dùng mẫu</SelectItem>
                  {(templatesQuery.data?.items ?? []).map((template) => (
                    <SelectItem key={template.id} value={template.id}>
                      {template.name} · {template.symbol} · magic {template.magicNumber}
                      {template.broker ? ` · ${template.broker}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Chọn mẫu sẽ điền sẵn các trường bên dưới — magic và mọi giá trị khác vẫn sửa
                được trước khi tạo. Quản lý mẫu ở nút “Mẫu bot” tại trang Bot.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tên bot" error={errors.name?.message}>
                <Input placeholder="EURUSD breakout" {...register("name")} />
              </Field>
              <Field label="Chiến lược" error={errors.strategy?.message}>
                <Input placeholder="London breakout v2" {...register("strategy")} />
              </Field>
              <Field label="Ký hiệu" error={errors.symbol?.message}>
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

            <div className="space-y-3">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="VPS" error={errors.vpsId?.message}>
                  <Select value={vpsId} onValueChange={handleVpsChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Chọn một VPS" />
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
                          Chưa có VPS nào — tạo một VPS ở trang VPS trước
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
                        placeholder={vpsId ? "Chọn một terminal" : "Chọn VPS trước"}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {terminalsForVps.map((terminal) => (
                        <SelectItem key={terminal.id} value={terminal.id}>
                          {terminal.terminalKey} · {botStateLabel(terminal.status)}
                          {terminal.botCount > 0 ? ` · ${terminal.botCount} bot` : ""}
                        </SelectItem>
                      ))}
                      <SelectItem value={NEW_TERMINAL}>
                        Terminal mới (tạo trước bằng key)…
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {vpsId && terminalsForVps.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Chưa có terminal nào đăng ký trên VPS này. Chọn “Terminal mới” để tạo trước
                  ngay bây giờ, hoặc enrol agent từ trang VPS để nó phát hiện các terminal đã
                  cài ở đó.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Chọn một terminal có sẵn do agent phát hiện trên VPS này. Chỉ chọn “Terminal
                  mới” khi terminal chưa được đăng ký.
                </p>
              )}

              {terminalChoice === NEW_TERMINAL ? (
                <div className="grid gap-4 rounded-md border border-border bg-muted/20 p-3 sm:grid-cols-2">
                  <Field label="Terminal key" error={errors.terminalKey?.message}>
                    <Input placeholder="mt5-main" {...register("terminalKey")} />
                  </Field>
                  <Field
                    label="Đường dẫn terminal (tuỳ chọn)"
                    error={errors.terminalPath?.message}
                  >
                    <Input
                      placeholder="C:\Program Files\MetaTrader 5\terminal64.exe"
                      {...register("terminalPath")}
                    />
                  </Field>
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    Tạo một terminal placeholder trạng thái NGOẠI TUYẾN với key này trên VPS đã
                    chọn, để chuẩn bị sẵn bot và botKey trước khi agent phát hiện. Khi agent báo
                    cáo key này sau đó, nó sẽ dùng lại terminal này.
                  </p>
                </div>
              ) : null}

              {terminalAssignmentError ? (
                <p className="text-xs text-red-400">{terminalAssignmentError}</p>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Login tài khoản" error={errors.accountLogin?.message}>
                <Input placeholder="51234567" inputMode="numeric" {...register("accountLogin")} />
              </Field>
              <Field label="Server tài khoản" error={errors.accountServer?.message}>
                <Input placeholder="Broker-Live01" list="bot-servers" {...register("accountServer")} />
              </Field>
              <Field label="Broker (tuỳ chọn)" error={errors.accountBroker?.message}>
                <Input placeholder="Broker Ltd" list="bot-brokers" {...register("accountBroker")} />
              </Field>
              <Field label="Loại tiền (tuỳ chọn)" error={errors.accountCurrency?.message}>
                <Input placeholder="USD" maxLength={3} {...register("accountCurrency")} />
              </Field>
            </div>
            <BrokerServerDatalists
              idPrefix="bot"
              items={brokerServersQuery.data?.items ?? []}
              broker={brokerValue}
            />
            <p className="text-xs text-muted-foreground">
              Broker/server: chọn từ danh sách đã lưu hoặc gõ giá trị mới — cặp mới sẽ được lưu
              lại để chọn ở lần sau.
            </p>

            {errors.root?.message ? (
              <div className="rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
                {errors.root.message}
              </div>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                Huỷ
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="animate-spin" /> : null}
                Tạo bot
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
