"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { updateUserSchema, type UpdateUserInput } from "@mt5/validation";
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
import { apiPatch, errorMessage } from "@/lib/client/api";
import type { UserItem } from "@/lib/client/types";

export function EditUserDialog({ user }: { user: UserItem }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<UpdateUserInput>({
    resolver: zodResolver(updateUserSchema),
    defaultValues: { name: user.name, role: user.role, password: undefined },
  });
  const role = watch("role");

  async function onSubmit(values: UpdateUserInput) {
    try {
      const payload: UpdateUserInput = {
        name: values.name,
        role: values.role,
        ...(values.password ? { password: values.password } : {}),
      };
      await apiPatch(`/users/${user.id}`, payload);
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.success("User updated", {
        description: values.password ? "Sessions were revoked and the password was changed." : undefined,
      });
      reset({ name: values.name, role: values.role, password: undefined });
      setOpen(false);
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset({ name: user.name, role: user.role, password: undefined });
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Pencil />
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit {user.name}</DialogTitle>
          <DialogDescription>
            Role changes apply immediately. Setting a new password revokes all active sessions for
            this user.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor={`edit-name-${user.id}`}>Name</Label>
            <Input id={`edit-name-${user.id}`} {...register("name")} />
            {errors.name ? <p className="text-xs text-red-400">{errors.name.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label>Role</Label>
            <Select
              value={role}
              onValueChange={(value) => setValue("role", value as UpdateUserInput["role"])}
              disabled={user.isSelf}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="VIEWER">Viewer — monitor only</SelectItem>
                <SelectItem value="USER">User — granted capabilities</SelectItem>
                <SelectItem value="ADMIN">Admin — full administration</SelectItem>
              </SelectContent>
            </Select>
            {user.isSelf ? (
              <p className="text-xs text-muted-foreground">You cannot change your own role.</p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor={`edit-password-${user.id}`}>New password (optional)</Label>
            <Input
              id={`edit-password-${user.id}`}
              type="password"
              autoComplete="new-password"
              placeholder="Leave blank to keep the current password"
              {...register("password")}
            />
            {errors.password ? <p className="text-xs text-red-400">{errors.password.message}</p> : null}
          </div>
          {errors.root?.message ? (
            <div className="rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {errors.root.message}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
