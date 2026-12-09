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
      toast.success("Settings saved", {
        description: "Agents and the gateway receive the updated thresholds on their next cycle.",
      });
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  }

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <PageHeader title="Settings" />
        <LoadingRows rows={6} cols={2} />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Settings" />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team settings"
        description="Operational thresholds and retention for this team. Values are stored in PostgreSQL and are the source of truth for the web app and gateway."
      />

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <Card>
          <CardHeader>
            <CardTitle>Health thresholds</CardTitle>
            <CardDescription>
              Status is derived from the last heartbeat. Online is within the first threshold,
              delayed within the second, and offline after that.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field
              label="VPS online threshold (seconds)"
              hint="5 – 600. A VPS with a heartbeat inside this window is Online."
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
              label="VPS delayed threshold (seconds)"
              hint="10 – 3600 and greater than the online threshold."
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
            <CardTitle>Heartbeat cadence</CardTitle>
            <CardDescription>
              Requested intervals are sent to the agent and EA. They take effect on the next
              heartbeat cycle, not by reconnecting.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Agent heartbeat interval (seconds)"
              hint="5 – 300. How often the agent reports VPS and terminal state."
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
              label="Bot heartbeat interval (seconds)"
              hint="5 – 300. How often the EA reports state, positions and configuration version."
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
            <CardTitle>Retention</CardTitle>
            <CardDescription>
              Cleanup runs in the gateway. Lowering retention deletes older telemetry on the next
              sweep; it does not affect commands, trades or audit records.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Telemetry retention (days)"
              hint="1 – 365. Position and pending-order snapshots older than this are removed."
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
              label="Agent log retention (days)"
              hint="1 – 365. Older agent logs are removed by the cleanup sweeper."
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
            Reset
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" /> : <Save />}
            Save settings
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
