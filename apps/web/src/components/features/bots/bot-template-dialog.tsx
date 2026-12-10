"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutTemplate, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { createBotTemplateSchema, type CreateBotTemplateInput } from "@mt5/validation";
import type { RuntimeConfig } from "@mt5/protocol";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Switch } from "@/components/ui/switch";
import { apiDelete, apiGet, apiPatch, apiPost, errorMessage } from "@/lib/client/api";
import type { BotTemplateItem, BrokerServerItem, Paginated } from "@/lib/client/types";
import { BrokerServerDatalists } from "./broker-server-datalist";

const DEFAULT_CONFIG: RuntimeConfig = {
  maxOpenPositions: 3,
  riskPercent: 1,
  maxSpreadPoints: 30,
  dailyLossLimitPercent: 5,
  tradeStartHour: 0,
  tradeEndHour: 23,
  closeOnEquityStop: false,
};

const FORM_DEFAULTS: CreateBotTemplateInput = {
  name: "",
  strategy: "",
  symbol: "",
  magicNumber: undefined as unknown as number,
  tradingMode: "AUTO",
  broker: "",
  server: "",
  currency: "USD",
  notes: "",
  config: undefined,
};

export function BotTemplateDialog() {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [config, setConfig] = useState<RuntimeConfig>(DEFAULT_CONFIG);
  const queryClient = useQueryClient();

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
    setValue,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateBotTemplateInput>({
    resolver: zodResolver(createBotTemplateSchema),
    defaultValues: FORM_DEFAULTS,
  });

  const brokerValue = watch("broker") ?? "";
  const tradingModeValue = watch("tradingMode") ?? "AUTO";

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ["bot-templates"] });
    void queryClient.invalidateQueries({ queryKey: ["broker-servers"] });
  }

  function startNew() {
    setEditingId(null);
    setConfig(DEFAULT_CONFIG);
    reset(FORM_DEFAULTS);
  }

  function startEdit(template: BotTemplateItem) {
    setEditingId(template.id);
    setConfig(template.config ?? DEFAULT_CONFIG);
    reset({
      name: template.name,
      strategy: template.strategy,
      symbol: template.symbol,
      magicNumber: template.magicNumber,
      tradingMode: template.tradingMode,
      broker: template.broker ?? "",
      server: template.server ?? "",
      currency: template.currency ?? "USD",
      notes: template.notes ?? "",
      config: undefined,
    });
  }

  async function onSubmit(values: CreateBotTemplateInput) {
    try {
      const payload: CreateBotTemplateInput = {
        ...values,
        broker: values.broker?.trim() || undefined,
        server: values.server?.trim() || undefined,
        currency: values.currency?.trim().toUpperCase() || undefined,
        notes: values.notes?.trim() || undefined,
        config,
      };
      if (editingId) {
        await apiPatch(`/bot-templates/${editingId}`, payload);
        toast.success("Đã cập nhật mẫu bot");
      } else {
        await apiPost("/bot-templates", payload);
        toast.success("Đã tạo mẫu bot", {
          description: "Chọn mẫu này trong form Tạo bot để điền sẵn — mọi trường vẫn sửa được.",
        });
      }
      startNew();
      invalidate();
    } catch (error) {
      setError("root", { message: errorMessage(error as Error) });
    }
  }

  async function removeTemplate(template: BotTemplateItem) {
    try {
      await apiDelete(`/bot-templates/${template.id}`);
      toast.success("Đã xoá mẫu bot");
      if (editingId === template.id) startNew();
      invalidate();
    } catch (error) {
      toast.error("Không xoá được mẫu bot", { description: errorMessage(error) });
    }
  }

  function numberField(
    key: keyof Pick<
      RuntimeConfig,
      | "maxOpenPositions"
      | "riskPercent"
      | "maxSpreadPoints"
      | "dailyLossLimitPercent"
      | "tradeStartHour"
      | "tradeEndHour"
    >,
    label: string,
    options: { min: number; max: number; step: number },
  ) {
    return (
      <div className="space-y-2">
        <Label>{label}</Label>
        <Input
          type="number"
          min={options.min}
          max={options.max}
          step={options.step}
          value={config[key]}
          onChange={(event) =>
            setConfig((previous) => ({ ...previous, [key]: Number(event.target.value) }))
          }
        />
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => setOpen(next)}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <LayoutTemplate />
          Mẫu bot
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Mẫu bot</DialogTitle>
          <DialogDescription>
            Mẫu là khuôn dùng lại: chiến lược, ký hiệu, magic mặc định, broker/server và cấu
            hình runtime. Khi tạo bot từ mẫu, mọi giá trị đều sửa được cho bot đó trước khi lưu.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          {templatesQuery.isPending ? (
            <p className="text-sm text-muted-foreground">Đang tải mẫu bot…</p>
          ) : templatesQuery.isError ? (
            <p className="text-sm text-red-400">{errorMessage(templatesQuery.error)}</p>
          ) : templatesQuery.data.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có mẫu nào. Tạo mẫu đầu tiên ở form dưới.</p>
          ) : (
            templatesQuery.data.items.map((template) => (
              <div
                key={template.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-border p-3 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {template.name}
                    {editingId === template.id ? (
                      <span className="ml-2 text-xs text-muted-foreground">(đang sửa bên dưới)</span>
                    ) : null}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {template.strategy} · {template.symbol} · magic {template.magicNumber} ·{" "}
                    {template.tradingMode === "AUTO" ? "Tự động" : "Bán thủ công"}
                    {template.broker || template.server
                      ? ` · ${[template.broker, template.server].filter(Boolean).join(" / ")}`
                      : ""}
                    {` · ${template.botCount} bot đã tạo từ mẫu`}
                  </p>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => startEdit(template)}>
                  <Pencil />
                  Sửa
                </Button>
                <ConfirmDialog
                  trigger={
                    <Button type="button" variant="ghost" size="sm">
                      <Trash2 />
                      Xoá
                    </Button>
                  }
                  title={`Xoá mẫu "${template.name}"?`}
                  description="Các bot đã tạo từ mẫu này vẫn hoạt động bình thường, chỉ mất liên kết tới mẫu."
                  confirmLabel="Xoá mẫu"
                  onConfirm={() => removeTemplate(template)}
                />
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 border-t border-border pt-4" noValidate>
          <div className="flex items-center justify-between">
            <p className="font-medium">{editingId ? "Sửa mẫu bot" : "Tạo mẫu bot mới"}</p>
            {editingId ? (
              <Button type="button" variant="ghost" size="sm" onClick={startNew}>
                <X />
                Huỷ sửa
              </Button>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Tên mẫu" error={errors.name?.message}>
              <Input placeholder="Pincer XAUUSD mặc định" {...register("name")} />
            </Field>
            <Field label="Chiến lược" error={errors.strategy?.message}>
              <Input placeholder="STOP TWO SIDE" {...register("strategy")} />
            </Field>
            <Field label="Ký hiệu" error={errors.symbol?.message}>
              <Input placeholder="XAUUSD.c" {...register("symbol")} />
            </Field>
            <Field label="Magic number mặc định" error={errors.magicNumber?.message}>
              <Input
                type="number"
                min={1}
                step={1}
                placeholder="990030"
                {...register("magicNumber", { valueAsNumber: true })}
              />
            </Field>
            <Field label="Chế độ giao dịch" error={errors.tradingMode?.message}>
              <Select
                value={tradingModeValue}
                onValueChange={(value) =>
                  setValue("tradingMode", value as "AUTO" | "HALF_MANUAL", { shouldValidate: true })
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
            <Field label="Loại tiền (tuỳ chọn)" error={errors.currency?.message}>
              <Input placeholder="USD" maxLength={3} {...register("currency")} />
            </Field>
            <Field label="Broker (tuỳ chọn)" error={errors.broker?.message}>
              <Input placeholder="EC Markets Ltd." list="tpl-brokers" {...register("broker")} />
            </Field>
            <Field label="Server tài khoản (tuỳ chọn)" error={errors.server?.message}>
              <Input placeholder="ECMarketsLtd-MT5-Live06" list="tpl-servers" {...register("server")} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Ghi chú (tuỳ chọn)" error={errors.notes?.message}>
                <Input placeholder="Mô tả ngắn về mẫu này…" {...register("notes")} />
              </Field>
            </div>
          </div>
          <BrokerServerDatalists
            idPrefix="tpl"
            items={brokerServersQuery.data?.items ?? []}
            broker={brokerValue}
          />
          <p className="text-xs text-muted-foreground">
            Broker/server: chọn từ danh sách đã lưu hoặc gõ mới — cặp mới sẽ được lưu lại để chọn
            ở lần sau.
          </p>

          <div className="space-y-3">
            <p className="text-sm font-medium">Cấu hình runtime áp cho bot tạo từ mẫu</p>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {numberField("maxOpenPositions", "Số vị thế mở tối đa", { min: 0, max: 100, step: 1 })}
              {numberField("riskPercent", "Rủi ro mỗi lệnh (%)", { min: 0.1, max: 10, step: 0.1 })}
              {numberField("maxSpreadPoints", "Spread tối đa (points)", { min: 0, max: 1000, step: 1 })}
              {numberField("dailyLossLimitPercent", "Giới hạn lỗ ngày (%)", { min: 0, max: 100, step: 0.5 })}
              {numberField("tradeStartHour", "Giờ bắt đầu giao dịch", { min: 0, max: 23, step: 1 })}
              {numberField("tradeEndHour", "Giờ kết thúc giao dịch", { min: 0, max: 23, step: 1 })}
            </div>
            <div className="flex items-center justify-between rounded-md border border-border/70 p-3">
              <div>
                <Label htmlFor="template-close-on-equity">Đóng lệnh khi chạm equity stop</Label>
                <p className="text-xs text-muted-foreground">
                  Khi bật, EA đóng các vị thế của bot sau khi chạm giới hạn lỗ ngày.
                </p>
              </div>
              <Switch
                id="template-close-on-equity"
                checked={config.closeOnEquityStop}
                onCheckedChange={(checked) =>
                  setConfig((previous) => ({ ...previous, closeOnEquityStop: checked }))
                }
              />
            </div>
          </div>

          {errors.root?.message ? (
            <div className="rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {errors.root.message}
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : <Plus />}
              {editingId ? "Lưu thay đổi" : "Tạo mẫu"}
            </Button>
          </div>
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
