"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LayoutTemplate, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { createBotTemplateSchema, type CreateBotTemplateInput } from "@mt5/validation";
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
import { apiDelete, apiGet, apiPatch, apiPost, errorMessage } from "@/lib/client/api";
import type { BotTemplateItem, Paginated } from "@/lib/client/types";

const FORM_DEFAULTS: CreateBotTemplateInput = {
  name: "",
  strategy: "",
  symbol: "",
  magicNumber: undefined as unknown as number,
  tradingMode: "AUTO",
  notes: "",
};

export function BotTemplateDialog() {
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const templatesQuery = useQuery<Paginated<BotTemplateItem>>({
    queryKey: ["bot-templates"],
    queryFn: () => apiGet("/bot-templates"),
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

  const tradingModeValue = watch("tradingMode") ?? "AUTO";

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: ["bot-templates"] });
  }

  function startNew() {
    setEditingId(null);
    reset(FORM_DEFAULTS);
  }

  function startEdit(template: BotTemplateItem) {
    setEditingId(template.id);
    reset({
      name: template.name,
      strategy: template.strategy,
      symbol: template.symbol,
      magicNumber: template.magicNumber,
      tradingMode: template.tradingMode,
      notes: template.notes ?? "",
    });
  }

  async function onSubmit(values: CreateBotTemplateInput) {
    try {
      const payload: CreateBotTemplateInput = {
        name: values.name,
        strategy: values.strategy,
        symbol: values.symbol,
        magicNumber: values.magicNumber,
        tradingMode: values.tradingMode,
        notes: values.notes?.trim() || undefined,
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
            Mẫu là khuôn dùng lại: chiến lược, ký hiệu, magic mặc định và chế độ giao dịch. Khi
            tạo bot từ mẫu, mọi giá trị đều sửa được cho bot đó trước khi lưu. Broker, server tài
            khoản và cấu hình runtime đặt ở bước tạo bot.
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
            <div className="sm:col-span-2">
              <Field label="Ghi chú (tuỳ chọn)" error={errors.notes?.message}>
                <Input placeholder="Mô tả ngắn về mẫu này…" {...register("notes")} />
              </Field>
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
