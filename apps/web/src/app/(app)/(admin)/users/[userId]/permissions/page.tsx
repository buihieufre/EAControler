"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Search, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import type { Capability } from "@mt5/shared-types";
import { PageHeader } from "@/components/app/page-header";
import { RoleBadge } from "@/components/app/status-badge";
import { EmptyState, ErrorState, LoadingRows } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { apiGet, apiPut, errorMessage } from "@/lib/client/api";
import type { PermissionDetail } from "@/lib/client/types";

const EDITABLE: Capability[] = ["START", "PAUSE", "STOP", "CONFIG", "CLOSE"];

export default function UserPermissionsPage() {
  const { userId } = useParams<{ userId: string }>();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Record<string, Capability[]>>({});
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const query = useQuery<PermissionDetail>({
    queryKey: ["user-permissions", userId],
    queryFn: () => apiGet(`/users/${userId}/permissions`),
  });

  useEffect(() => {
    if (!query.data) return;
    const next: Record<string, Capability[]> = {};
    for (const account of query.data.accounts) {
      next[account.id] = account.grantedCapabilities.filter((cap) => EDITABLE.includes(cap));
    }
    setDraft(next);
  }, [query.data]);

  const filtered = useMemo(() => {
    if (!query.data) return [];
    const term = search.trim().toLowerCase();
    if (!term) return query.data.accounts;
    return query.data.accounts.filter(
      (account) =>
        account.login.includes(term) ||
        account.server.toLowerCase().includes(term) ||
        account.broker.toLowerCase().includes(term) ||
        (account.vpsName ?? "").toLowerCase().includes(term),
    );
  }, [query.data, search]);

  function toggle(accountId: string, capability: Capability, checked: boolean) {
    setDraft((previous) => {
      const current = new Set(previous[accountId] ?? []);
      if (checked) current.add(capability);
      else current.delete(capability);
      return { ...previous, [accountId]: Array.from(current) };
    });
  }

  async function save() {
    if (!query.data) return;
    setSaving(true);
    setSaveError(null);
    try {
      const permissions = query.data.accounts
        .map((account) => ({
          accountId: account.id,
          capabilities: draft[account.id] ?? [],
        }))
        .filter((permission) => permission.capabilities.length > 0);
      await apiPut(`/users/${userId}/permissions`, { permissions });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["user-permissions", userId] }),
        queryClient.invalidateQueries({ queryKey: ["users"] }),
        queryClient.invalidateQueries({ queryKey: ["accounts"] }),
      ]);
      toast.success("Đã lưu phân quyền", {
        description: "Việc kiểm tra lệnh và cấu hình dùng các quyền này ngay.",
      });
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  if (query.isPending) {
    return (
      <div className="space-y-6">
        <PageHeader title="Phân quyền" backHref="/users" backLabel="Thành viên nhóm" />
        <LoadingRows rows={6} cols={6} />
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Phân quyền" backHref="/users" backLabel="Thành viên nhóm" />
        <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  const data = query.data;
  const isAdmin = data.role === "ADMIN";
  const isViewer = data.role === "VIEWER";

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Phân quyền · ${data.user.name}`}
        backHref="/users"
        backLabel="Thành viên nhóm"
        description={
          <span className="flex flex-wrap items-center gap-2">
            <RoleBadge role={data.role} />
            <span>{data.user.email}</span>
            {!data.user.isActive ? <Badge variant="destructive">Đã vô hiệu hoá</Badge> : null}
          </span>
        }
        actions={
          <Button onClick={() => void save()} disabled={saving || isAdmin || isViewer}>
            {saving ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
            Lưu phân quyền
          </Button>
        }
      />

      {isAdmin ? (
        <Card>
          <CardContent className="p-5 text-sm text-muted-foreground">
            Quản trị viên có mọi quyền trên mọi tài khoản trong nhóm này. Không cần cấp quyền theo
            từng tài khoản.
          </CardContent>
        </Card>
      ) : isViewer ? (
        <Card>
          <CardContent className="p-5 text-sm text-muted-foreground">
            Người xem bị giới hạn ở MONITOR trên mọi tài khoản được cấp quyền truy cập. Đổi vai trò
            ở trang thành viên nhóm để cấp quyền vận hành.
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Quyền truy cập tài khoản</CardTitle>
          <CardDescription>
            MONITOR mặc định có cho mọi tài khoản được cấp. START, PAUSE, STOP, CONFIG và CLOSE được
            kiểm tra ở server cho mọi lệnh và thay đổi cấu hình.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="relative w-full sm:max-w-xs">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Tìm login, server hoặc VPS…"
              className="pl-8"
            />
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title={data.accounts.length === 0 ? "Chưa có tài khoản giao dịch" : "Không có tài khoản khớp"}
              description={
                data.accounts.length === 0
                  ? "Tài khoản xuất hiện khi bot đầu tiên được tạo cho chúng."
                  : "Xoá tìm kiếm để xem mọi tài khoản."
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border/70 text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="px-2 py-2 font-medium">Tài khoản</th>
                    <th className="px-2 py-2 font-medium">VPS</th>
                    <th className="px-2 py-2 text-center font-medium">Giám sát</th>
                    {EDITABLE.map((capability) => (
                      <th key={capability} className="px-2 py-2 text-center font-medium">
                        {capability}
                      </th>
                    ))}
                    <th className="px-2 py-2 font-medium">Hiệu lực</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((account) => {
                    const granted = new Set(draft[account.id] ?? []);
                    return (
                      <tr key={account.id} className="border-b border-border/40 last:border-0">
                        <td className="px-2 py-3">
                          <div className="numeric font-medium">{account.login}</div>
                          <div className="text-xs text-muted-foreground">
                            {account.broker} · {account.server}
                          </div>
                        </td>
                        <td className="px-2 py-3 text-xs text-muted-foreground">
                          {account.vpsName ?? "—"}
                        </td>
                        <td className="px-2 py-3 text-center">
                          <Checkbox checked disabled aria-label="Giám sát mặc định có" />
                        </td>
                        {EDITABLE.map((capability) => (
                          <td key={capability} className="px-2 py-3 text-center">
                            <Checkbox
                              checked={granted.has(capability)}
                              disabled={isAdmin || isViewer}
                              onCheckedChange={(checked) =>
                                toggle(account.id, capability, checked === true)
                              }
                              aria-label={`${capability} on ${account.login}`}
                            />
                          </td>
                        ))}
                        <td className="px-2 py-3">
                          <div className="flex max-w-[180px] flex-wrap gap-1">
                            {isAdmin ? (
                              <Badge variant="default">Toàn quyền</Badge>
                            ) : (
                              Array.from(granted).map((capability) => (
                                <Badge key={capability} variant="outline" className="text-[10px]">
                                  {capability}
                                </Badge>
                              ))
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {saveError ? (
            <div className="rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {saveError}
            </div>
          ) : null}
          <p className="text-xs text-muted-foreground">
            Xoá mọi quyền khỏi một tài khoản sẽ thu hồi hoàn toàn quyền truy cập tài khoản đó.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
