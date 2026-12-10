"use client";

import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, RefreshCw, ShieldCheck, ShieldOff, Users } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/app/page-header";
import { RoleBadge } from "@/components/app/status-badge";
import { ConfirmDialog } from "@/components/app/confirm-dialog";
import { EmptyState, ErrorState, LoadingRows } from "@/components/app/states";
import { CreateUserDialog } from "@/components/features/users/create-user-dialog";
import { EditUserDialog } from "@/components/features/users/edit-user-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiGet, apiPatch, errorMessage } from "@/lib/client/api";
import { formatDate } from "@/lib/client/format";
import type { UserItem } from "@/lib/client/types";

export default function UsersPage() {
  const queryClient = useQueryClient();

  const query = useQuery<UserItem[]>({
    queryKey: ["users"],
    // GET /users returns the standard list envelope { items: [...] }.
    queryFn: async () => (await apiGet<{ items: UserItem[] }>("/users")).items,
  });

  async function setActive(user: UserItem, isActive: boolean) {
    await apiPatch(`/users/${user.id}`, { isActive });
    await queryClient.invalidateQueries({ queryKey: ["users"] });
    toast.success(isActive ? "Đã kích hoạt lại người dùng" : "Đã vô hiệu hoá người dùng", {
      description: isActive
        ? "Người dùng có thể đăng nhập lại."
        : "Các phiên đang hoạt động đã bị thu hồi và đăng nhập bị chặn.",
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Thành viên nhóm"
        description="Quản trị viên quản lý vai trò và quyền theo từng tài khoản. Người xem luôn bị giới hạn ở giám sát; người dùng chỉ thao tác trong phạm vi quyền được cấp."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw className={query.isFetching ? "animate-spin" : undefined} />
              Làm mới
            </Button>
            <CreateUserDialog />
          </>
        }
      />

      <Card>
        <CardContent className="space-y-4 p-4 sm:p-5">
          {query.isPending ? (
            <LoadingRows rows={5} cols={6} />
          ) : query.isError ? (
            <ErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
          ) : query.data.length === 0 ? (
            <EmptyState
              icon={Users}
              title="Chưa có thành viên"
              description="Thêm thành viên để cấp quyền truy cập theo phạm vi."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Thành viên</TableHead>
                  <TableHead>Vai trò</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="text-right">Quyền tài khoản</TableHead>
                  <TableHead>Tham gia lúc</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {query.data.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell>
                      <div className="font-medium">
                        {user.name}
                        {user.isSelf ? (
                          <span className="ml-2 text-[10px] uppercase tracking-wide text-primary">Bạn</span>
                        ) : null}
                      </div>
                      <div className="text-xs text-muted-foreground">{user.email}</div>
                    </TableCell>
                    <TableCell>
                      <RoleBadge role={user.role} />
                    </TableCell>
                    <TableCell>
                      <span
                        className={
                          user.isActive
                            ? "inline-flex items-center gap-1.5 text-xs text-emerald-400"
                            : "inline-flex items-center gap-1.5 text-xs text-muted-foreground"
                        }
                      >
                        <span
                          className={
                            user.isActive
                              ? "h-1.5 w-1.5 rounded-full bg-emerald-400"
                              : "h-1.5 w-1.5 rounded-full bg-slate-500"
                          }
                        />
                        {user.isActive ? "Hoạt động" : "Đã vô hiệu hoá"}
                      </span>
                    </TableCell>
                    <TableCell className="numeric text-right">{user.permissionCount}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDate(user.createdAt)}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {user.role !== "ADMIN" ? (
                          <Button asChild variant="ghost" size="sm">
                            <Link href={`/users/${user.id}/permissions`}>
                              <KeyRound />
                              Phân quyền
                            </Link>
                          </Button>
                        ) : null}
                        <EditUserDialog user={user} />
                        {!user.isSelf ? (
                          <ConfirmDialog
                            trigger={
                              <Button
                                variant="ghost"
                                size="sm"
                                className={user.isActive ? "text-red-400" : undefined}
                              >
                                {user.isActive ? <ShieldOff /> : <ShieldCheck />}
                                {user.isActive ? "Vô hiệu hoá" : "Kích hoạt lại"}
                              </Button>
                            }
                            title={user.isActive ? `Vô hiệu hoá ${user.name}?` : `Kích hoạt lại ${user.name}?`}
                            description={
                              user.isActive
                                ? "Mọi phiên đang hoạt động bị thu hồi ngay. Lịch sử và quyền của thành viên được giữ."
                                : "Thành viên có thể đăng nhập lại bằng thông tin đăng nhập và quyền hiện có."
                            }
                            confirmLabel={user.isActive ? "Vô hiệu hoá" : "Kích hoạt lại"}
                            destructive={user.isActive}
                            onConfirm={() => setActive(user, !user.isActive)}
                          />
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
