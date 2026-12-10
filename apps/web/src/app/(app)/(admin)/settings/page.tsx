"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Save, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { teamSettingsSchema, type TeamSettingsInput } from "@mt5/validation";
import { PageHeader } from "@/components/app/page-header";
import { ErrorState, LoadingRows } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiGet, apiPut, errorMessage } from "@/lib/client/api";
import type { TeamSettings } from "@/lib/client/types";

export default function SettingsPage() {
  const queryClient = useQueryClient();

  const query = useQuery<TeamSettings>({
    queryKey: ["settings"],
    queryFn: () => apiGet("/settings"),
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<TeamSettingsInput>({
    resolver: zodResolver(teamSettingsSchema),
  });

  useEffect(() => {
    if (query.data) reset(query.data);
  }, [query.data, reset]);

  async function onSubmit(values: TeamSettingsInput) {
    try {
      await apiPut("/settings", values);
      await queryClient.invalidateQueries({ queryKey: ["settings"] });
      reset(values);
      toast.success("Đã lưu cài đặt", {
        description: "Agent và gateway nhận ngưỡng mới ở chu kỳ tiếp theo.",
      });
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  }

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <PageHeader title="Cài đặt" />
        <LoadingRows rows={6} cols={2} />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Cài đặt" />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Cài đặt nhóm"
        description="Ngưỡng vận hành và thời gian lưu trữ cho nhóm này. Giá trị lưu trong PostgreSQL và là nguồn sự thật cho web app + gateway."
      />

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Card>
          <CardHeader>
            <CardTitle>Ngưỡng trạng thái</CardTitle>
            <CardDescription>
              Trạng thái suy từ heartbeat gần nhất. Trực tuyến trong ngưỡng đầu, kết nối chậm trong
              ngưỡng thứ hai, sau đó là ngoại tuyến.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Ngưỡng VPS trực tuyến (giây)"
              hint="5 – 600. VPS có heartbeat trong khoảng này là Trực tuyến."
              error={errors.vpsOnlineThresholdSeconds?.message}
            >
              <Input
                type="number"
                min={5}
                max={600}
                {...register("vpsOnlineThresholdSeconds", { valueAsNumber: true })}
              />
            </Field>
            <Field
              label="Ngưỡng VPS kết nối chậm (giây)"
              hint="10 – 3600 và lớn hơn ngưỡng trực tuyến."
              error={errors.vpsDelayedThresholdSeconds?.message}
            >
              <Input
                type="number"
                min={10}
                max={3600}
                {...register("vpsDelayedThresholdSeconds", { valueAsNumber: true })}
              />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Nhịp heartbeat</CardTitle>
            <CardDescription>
              Khoảng thời gian yêu cầu được gửi tới agent và EA. Áp dụng ở chu kỳ heartbeat tiếp
              theo, không cần kết nối lại.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Chu kỳ heartbeat của agent (giây)"
              hint="5 – 300. Agent báo cáo trạng thái VPS và terminal bao lâu một lần."
              error={errors.agentHeartbeatIntervalSeconds?.message}
            >
              <Input
                type="number"
                min={5}
                max={300}
                {...register("agentHeartbeatIntervalSeconds", { valueAsNumber: true })}
              />
            </Field>
            <Field
              label="Chu kỳ heartbeat của bot (giây)"
              hint="5 – 300. EA báo cáo trạng thái, vị thế và phiên bản cấu hình bao lâu một lần."
              error={errors.botHeartbeatIntervalSeconds?.message}
            >
              <Input
                type="number"
                min={5}
                max={300}
                {...register("botHeartbeatIntervalSeconds", { valueAsNumber: true })}
              />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Lưu trữ</CardTitle>
            <CardDescription>
              Dọn dẹp chạy trong gateway. Giảm thời gian lưu sẽ xoá telemetry cũ ở lượt quét tiếp
              theo; không ảnh hưởng lệnh, lịch sử lệnh hay nhật ký.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Lưu telemetry (ngày)"
              hint="1 – 365. Snapshot vị thế và lệnh chờ cũ hơn sẽ bị xoá."
              error={errors.telemetryRetentionDays?.message}
            >
              <Input
                type="number"
                min={1}
                max={365}
                {...register("telemetryRetentionDays", { valueAsNumber: true })}
              />
            </Field>
            <Field
              label="Lưu nhật ký agent (ngày)"
              hint="1 – 365. Nhật ký agent cũ hơn bị bộ dọn dẹp xoá."
              error={errors.agentLogRetentionDays?.message}
            >
              <Input
                type="number"
                min={1}
                max={365}
                {...register("agentLogRetentionDays", { valueAsNumber: true })}
              />
            </Field>
          </CardContent>
        </Card>

        {errors.root?.message ? (
          <div className="rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {errors.root.message}
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => reset(query.data)} disabled={!isDirty || isSubmitting}>
            <Settings2 />
            Đặt lại
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />}
            Lưu cài đặt
          </Button>
        </div>
      </form>
    </div>
  );
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      {children}
      {error ? <p className="text-xs text-red-400">{error}</p> : <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
