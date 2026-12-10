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
    toast.success(isActive ? "User reactivated" : "User deactivated", {
      description: isActive
        ? "The user can sign in again."
        : "Active sessions were revoked and sign-in is blocked.",
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team members"
        description="Admins manage roles and per-account capabilities. Viewers are always capped to monitoring; users act only within the capabilities granted to them."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw className={query.isFetching ? "animate-spin" : undefined} />
              Refresh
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
              title="No team members"
              description="Add a team member to grant scoped access."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Member</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Account permissions</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {query.data.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell>
                      <div className="font-medium">
                        {user.name}
                        {user.isSelf ? (
                          <span className="ml-2 text-[10px] uppercase tracking-wide text-primary">You</span>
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
                        {user.isActive ? "Active" : "Deactivated"}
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
                              Permissions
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
                                {user.isActive ? "Deactivate" : "Reactivate"}
                              </Button>
                            }
                            title={user.isActive ? `Deactivate ${user.name}?` : `Reactivate ${user.name}?`}
                            description={
                              user.isActive
                                ? "All active sessions are revoked immediately. The member's history and permissions are retained."
                                : "The member can sign in again with their existing credentials and permissions."
                            }
                            confirmLabel={user.isActive ? "Deactivate" : "Reactivate"}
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
