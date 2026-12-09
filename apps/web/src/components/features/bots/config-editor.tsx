"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { History, Loader2, Rocket, Save } from "lucide-react";
import { toast } from "sonner";
import type { RuntimeConfig } from "@mt5/protocol";
import type { Capability } from "@mt5/shared-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { apiPost, errorMessage } from "@/lib/client/api";
import { formatDate } from "@/lib/client/format";
import type { ConfigurationData } from "@/lib/client/types";

export function ConfigEditor({
  botId,
  data,
  capabilities,
}: {
  botId: string;
  data: ConfigurationData;
  capabilities: Capability[];
}) {
  const canConfig = capabilities.includes("CONFIG");
  const source = data.latestDraft?.config ?? data.published?.config ?? null;
  const [config, setConfig] = useState<RuntimeConfig>(
    source ?? {
      maxOpenPositions: 3,
      riskPercent: 1,
      maxSpreadPoints: 30,
      dailyLossLimitPercent: 5,
      tradeStartHour: 0,
      tradeEndHour: 23,
      closeOnEquityStop: false,
    },
  );
  const [changeNote, setChangeNote] = useState("");
  const queryClient = useQueryClient();

  async function invalidate() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["bot-config", botId] }),
      queryClient.invalidateQueries({ queryKey: ["bot", botId] }),
      queryClient.invalidateQueries({ queryKey: ["bots"] }),
      queryClient.invalidateQueries({ queryKey: ["commands"] }),
    ]);
  }

  const saveMutation = useMutation({
    mutationFn: () =>
      apiPost<{ version: number }>(`/bots/${botId}/configuration/drafts`, {
        config,
        changeNote: changeNote.trim() || undefined,
      }),
    onSuccess: (result) => {
      toast.success(`Draft v${result.version} saved`, {
        description: "Drafts are immutable. Publish it to deliver the configuration to the EA.",
      });
      setChangeNote("");
      void invalidate();
    },
    onError: (error) => toast.error("Could not save draft", { description: errorMessage(error) }),
  });

  async function publish(version: number) {
    await apiPost(`/bots/${botId}/configuration/publish`, { version });
    toast.success(`Version ${version} published`, {
      description: "An UPDATE_CONFIG command was created. Sync is confirmed only after the EA reports this version.",
    });
    await invalidate();
  }

  async function rollback(version: number) {
    const result = await apiPost<{ version: number }>(`/bots/${botId}/configuration/rollback`, {
      version,
      changeNote: `Rollback to v${version} from the web console`,
    });
    toast.success(`Created version ${result.version}`, {
      description: `Copied configuration from v${version} and queued an UPDATE_CONFIG command.`,
    });
    await invalidate();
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
    hint: string,
    options: { min: number; max: number; step: number },
  ) {
    return (
      <div className="space-y-2">
        <Label htmlFor={`config-${key}`}>{label}</Label>
        <Input
          id={`config-${key}`}
          type="number"
          min={options.min}
          max={options.max}
          step={options.step}
          value={config[key]}
          disabled={!canConfig}
          onChange={(event) =>
            setConfig((previous) => ({
              ...previous,
              [key]: Number(event.target.value),
            }))
          }
        />
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div className="space-y-1">
            <CardTitle>Published configuration</CardTitle>
            <CardDescription>
              Version {data.published?.version ?? "—"} ·{" "}
              {data.published ? `published ${formatDate(data.published.publishedAt)}` : "never published"}.
              The bot reports config version {data.runtimeConfigVersion}; sync is only confirmed
              when the EA heartbeat matches it.
            </CardDescription>
          </div>
          {data.latestDraft ? (
            <Badge variant="warning">Draft v{data.latestDraft.version} pending</Badge>
          ) : null}
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <ReadOnly label="Max open positions" value={String(source?.maxOpenPositions ?? "—")} />
          <ReadOnly label="Risk per trade" value={`${source?.riskPercent ?? "—"}%`} />
          <ReadOnly label="Max spread" value={`${source?.maxSpreadPoints ?? "—"} pts`} />
          <ReadOnly label="Daily loss limit" value={`${source?.dailyLossLimitPercent ?? "—"}%`} />
          <ReadOnly
            label="Trading window"
            value={
              source
                ? `${String(source.tradeStartHour).padStart(2, "0")}:00 – ${String(
                    source.tradeEndHour,
                  ).padStart(2, "0")}:00`
                : "—"
            }
          />
          <ReadOnly label="Close on equity stop" value={source?.closeOnEquityStop ? "Yes" : "No"} />
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>New draft</CardTitle>
            <CardDescription>
              Runtime settings are applied without restarting the EA. Init-only MQL5 inputs
              (bot key, magic, terminal) are not editable here.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <fieldset disabled={!canConfig} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                {numberField("maxOpenPositions", "Max open positions", "0 blocks new entries.", {
                  min: 0,
                  max: 100,
                  step: 1,
                })}
                {numberField("riskPercent", "Risk per trade (%)", "0.1 – 10.0", {
                  min: 0.1,
                  max: 10,
                  step: 0.1,
                })}
                {numberField("maxSpreadPoints", "Max spread (points)", "Entries are blocked above this spread.", {
                  min: 0,
                  max: 1000,
                  step: 1,
                })}
                {numberField("dailyLossLimitPercent", "Daily loss limit (%)", "0 disables the equity stop.", {
                  min: 0,
                  max: 100,
                  step: 0.5,
                })}
                {numberField("tradeStartHour", "Trading start hour", "Server time hour, 0–23.", {
                  min: 0,
                  max: 23,
                  step: 1,
                })}
                {numberField("tradeEndHour", "Trading end hour", "Exclusive; overnight windows are supported.", {
                  min: 0,
                  max: 23,
                  step: 1,
                })}
              </div>
              <div className="flex items-center justify-between rounded-md border border-border/70 p-3">
                <div>
                  <Label htmlFor="config-close-on-equity">Close on equity stop</Label>
                  <p className="text-xs text-muted-foreground">
                    When enabled, the EA closes this bot&apos;s positions after the daily loss limit is hit.
                  </p>
                </div>
                <Switch
                  id="config-close-on-equity"
                  checked={config.closeOnEquityStop}
                  disabled={!canConfig}
                  onCheckedChange={(checked) =>
                    setConfig((previous) => ({ ...previous, closeOnEquityStop: checked }))
                  }
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="config-note">Change note (optional)</Label>
                <Input
                  id="config-note"
                  value={changeNote}
                  maxLength={500}
                  placeholder="Why this change?"
                  onChange={(event) => setChangeNote(event.target.value)}
                />
              </div>
              {!canConfig ? (
                <p className="text-xs text-amber-400">
                  You have monitor access only. CONFIG permission is required to edit or publish.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => saveMutation.mutate()}
                  disabled={!canConfig || saveMutation.isPending}
                >
                  {saveMutation.isPending ? <Loader2 className="animate-spin" /> : <Save />}
                  Save draft
                </Button>
                {data.latestDraft ? (
                  <ConfirmDialog
                    trigger={
                      <Button variant="outline" disabled={!canConfig}>
                        <Rocket />
                        Publish draft v{data.latestDraft.version}
                      </Button>
                    }
                    title={`Publish configuration v${data.latestDraft.version}?`}
                    description="Publishing creates an UPDATE_CONFIG command for the bot's terminal. The version is marked published immediately, but the EA is only in sync after it reports the same runtime config version."
                    confirmLabel="Publish"
                    onConfirm={() => publish(data.latestDraft!.version)}
                  />
                ) : null}
              </div>
            </fieldset>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Version history</CardTitle>
            <CardDescription>Immutable versions, newest first. Rollback copies an old version into a new one.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.versions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No versions recorded.</p>
            ) : (
              <ul className="max-h-[520px] space-y-2 overflow-y-auto pr-1 scrollbar-thin">
                {data.versions.map((version) => (
                  <li
                    key={version.version}
                    className="rounded-md border border-border/70 p-3 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">Version {version.version}</span>
                      <Badge variant={version.isPublished ? "success" : "warning"}>
                        {version.isPublished ? "Published" : "Draft"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {version.changeNote ?? "No change note"} · {version.createdBy ?? "Unknown"} ·{" "}
                      {formatDate(version.createdAt)}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {!version.isPublished && canConfig ? (
                        <ConfirmDialog
                          trigger={
                            <Button size="sm" variant="outline">
                              <Rocket />
                              Publish
                            </Button>
                          }
                          title={`Publish version ${version.version}?`}
                          description="The EA receives this configuration through an UPDATE_CONFIG command. Check the bot detail page for reported version sync."
                          confirmLabel="Publish"
                          onConfirm={() => publish(version.version)}
                        />
                      ) : null}
                      {canConfig ? (
                        <ConfirmDialog
                          trigger={
                            <Button size="sm" variant="ghost">
                              <History />
                              Roll back to this
                            </Button>
                          }
                          title={`Roll back to version ${version.version}?`}
                          description="This copies the selected version into a new published version and queues an UPDATE_CONFIG command. History is preserved; nothing is overwritten."
                          confirmLabel="Create rollback version"
                          onConfirm={() => rollback(version.version)}
                        />
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function ReadOnly({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border/60 bg-muted/30 p-3">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="numeric mt-1 text-sm font-medium">{value}</p>
    </div>
  );
}
