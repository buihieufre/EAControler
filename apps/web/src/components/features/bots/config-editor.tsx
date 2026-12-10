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
      toast.success(`Đã lưu draft v${result.version}`, {
        description: "Draft không sửa được sau khi lưu. Publish để gửi cấu hình tới EA.",
      });
      setChangeNote("");
      void invalidate();
    },
    onError: (error) => toast.error("Không lưu được draft", { description: errorMessage(error) }),
  });

  async function publish(version: number) {
    await apiPost(`/bots/${botId}/configuration/publish`, { version });
    toast.success(`Đã publish phiên bản ${version}`, {
      description: "Đã tạo lệnh UPDATE_CONFIG. Chỉ đồng bộ khi EA báo cáo đúng phiên bản này.",
    });
    await invalidate();
  }

  async function rollback(version: number) {
    const result = await apiPost<{ version: number }>(`/bots/${botId}/configuration/rollback`, {
      version,
      changeNote: `Rollback về v${version} từ web`,
    });
    toast.success(`Đã tạo phiên bản ${result.version}`, {
      description: `Đã sao chép cấu hình từ v${version} và xếp lệnh UPDATE_CONFIG.`,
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
            <CardTitle>Cấu hình đã publish</CardTitle>
            <CardDescription>
              Phiên bản {data.published?.version ?? "—"} ·{" "}
              {data.published ? `publish lúc ${formatDate(data.published.publishedAt)}` : "chưa publish"}.
              Bot báo cáo config version {data.runtimeConfigVersion}; chỉ đồng bộ khi heartbeat của
              EA khớp phiên bản này.
            </CardDescription>
          </div>
          {data.latestDraft ? (
            <Badge variant="warning">Draft v{data.latestDraft.version} đang chờ publish</Badge>
          ) : null}
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <ReadOnly label="Số vị thế mở tối đa" value={String(source?.maxOpenPositions ?? "—")} />
          <ReadOnly label="Rủi ro mỗi lệnh" value={`${source?.riskPercent ?? "—"}%`} />
          <ReadOnly label="Spread tối đa" value={`${source?.maxSpreadPoints ?? "—"} pts`} />
          <ReadOnly label="Giới hạn lỗ ngày" value={`${source?.dailyLossLimitPercent ?? "—"}%`} />
          <ReadOnly
            label="Khung giờ giao dịch"
            value={
              source
                ? `${String(source.tradeStartHour).padStart(2, "0")}:00 – ${String(
                    source.tradeEndHour,
                  ).padStart(2, "0")}:00`
                : "—"
            }
          />
          <ReadOnly label="Đóng lệnh khi chạm equity stop" value={source?.closeOnEquityStop ? "Có" : "Không"} />
        </CardContent>
      </Card>

      <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Draft mới</CardTitle>
            <CardDescription>
              Cài đặt runtime được áp dụng không cần khởi động lại EA. Các input khởi tạo của MQL5
              (bot key, magic, terminal) không sửa ở đây.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <fieldset disabled={!canConfig} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                {numberField("maxOpenPositions", "Số vị thế mở tối đa", "0 = chặn mở lệnh mới.", {
                  min: 0,
                  max: 100,
                  step: 1,
                })}
                {numberField("riskPercent", "Rủi ro mỗi lệnh (%)", "0.1 – 10.0", {
                  min: 0.1,
                  max: 10,
                  step: 0.1,
                })}
                {numberField("maxSpreadPoints", "Spread tối đa (points)", "Spread cao hơn mức này sẽ chặn mở lệnh.", {
                  min: 0,
                  max: 1000,
                  step: 1,
                })}
                {numberField("dailyLossLimitPercent", "Giới hạn lỗ ngày (%)", "0 = tắt equity stop.", {
                  min: 0,
                  max: 100,
                  step: 0.5,
                })}
                {numberField("tradeStartHour", "Giờ bắt đầu giao dịch", "Giờ theo server, 0–23.", {
                  min: 0,
                  max: 23,
                  step: 1,
                })}
                {numberField("tradeEndHour", "Giờ kết thúc giao dịch", "Giờ kết thúc (loại trừ); hỗ trợ qua đêm.", {
                  min: 0,
                  max: 23,
                  step: 1,
                })}
              </div>
              <div className="flex items-center justify-between rounded-md border border-border/70 p-3">
                <div>
                  <Label htmlFor="config-close-on-equity">Đóng lệnh khi chạm equity stop</Label>
                  <p className="text-xs text-muted-foreground">
                    Khi bật, EA đóng các vị thế của bot này sau khi chạm giới hạn lỗ ngày.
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
                <Label htmlFor="config-note">Ghi chú thay đổi (tuỳ chọn)</Label>
                <Input
                  id="config-note"
                  value={changeNote}
                  maxLength={500}
                  placeholder="Lý do thay đổi này?"
                  onChange={(event) => setChangeNote(event.target.value)}
                />
              </div>
              {!canConfig ? (
                <p className="text-xs text-amber-400">
                  Bạn chỉ có quyền giám sát. Cần quyền CONFIG để sửa hoặc publish.
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => saveMutation.mutate()}
                  disabled={!canConfig || saveMutation.isPending}
                >
                  {saveMutation.isPending ? <Loader2 className="animate-spin" /> : <Save />}
                  Lưu draft
                </Button>
                {data.latestDraft ? (
                  <ConfirmDialog
                    trigger={
                      <Button variant="outline" disabled={!canConfig}>
                        <Rocket />
                        Publish draft v{data.latestDraft.version}
                      </Button>
                    }
                    title={`Publish cấu hình v${data.latestDraft.version}?`}
                    description="Publish sẽ tạo lệnh UPDATE_CONFIG tới terminal của bot. Phiên bản được đánh dấu đã publish ngay, nhưng EA chỉ đồng bộ sau khi báo cáo đúng runtime config version này."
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
            <CardTitle>Lịch sử phiên bản</CardTitle>
            <CardDescription>Các phiên bản không sửa được, mới nhất trước. Rollback sao chép phiên bản cũ thành phiên bản mới.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.versions.length === 0 ? (
              <p className="text-sm text-muted-foreground">Chưa ghi nhận phiên bản nào.</p>
            ) : (
              <ul className="max-h-[520px] space-y-2 overflow-y-auto pr-1 scrollbar-thin">
                {data.versions.map((version) => (
                  <li
                    key={version.version}
                    className="rounded-md border border-border/70 p-3 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">Phiên bản {version.version}</span>
                      <Badge variant={version.isPublished ? "success" : "warning"}>
                        {version.isPublished ? "Đã publish" : "Draft"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {version.changeNote ?? "Không ghi chú"} · {version.createdBy ?? "Không rõ"} ·{" "}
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
                          title={`Publish phiên bản ${version.version}?`}
                          description="EA nhận cấu hình này qua lệnh UPDATE_CONFIG. Xem trang chi tiết bot để kiểm tra đồng bộ phiên bản."
                          confirmLabel="Publish"
                          onConfirm={() => publish(version.version)}
                        />
                      ) : null}
                      {canConfig ? (
                        <ConfirmDialog
                          trigger={
                            <Button size="sm" variant="ghost">
                              <History />
                              Rollback về bản này
                            </Button>
                          }
                          title={`Rollback về phiên bản ${version.version}?`}
                          description="Thao tác này sao chép phiên bản đã chọn thành một phiên bản publish mới và xếp lệnh UPDATE_CONFIG. Lịch sử được giữ nguyên; không ghi đè gì cả."
                          confirmLabel="Tạo phiên bản rollback"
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
