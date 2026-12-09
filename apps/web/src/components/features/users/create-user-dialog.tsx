"use client";

import { useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { createUserSchema, type CreateUserInput } from "@mt5/validation";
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
import { apiPost, errorMessage } from "@/lib/client/api";

export function CreateUserDialog() {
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
  } = useForm<CreateUserInput>({
    resolver: zodResolver(createUserSchema) as Resolver<CreateUserInput>,
    defaultValues: { email: "", name: "", password: "", role: "VIEWER" },
  });
  const role = watch("role");

  async function onSubmit(values: CreateUserInput) {
    try {
      await apiPost("/users", values);
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.success("User created", {
        description: "Grant account permissions before they can act on bots.",
      });
      reset();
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
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">
          <UserPlus />
          Add user
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add team member</DialogTitle>
          <DialogDescription>
            Creates a user in this team. Passwords must be at least 12 characters. Users receive
            only the account permissions you assign.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="user-name">Name</Label>
            <Input id="user-name" placeholder="Alex Operator" {...register("name")} />
            {errors.name ? <p className="text-xs text-red-400">{errors.name.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="user-email">Email</Label>
            <Input id="user-email" type="email" placeholder="alex@company.com" {...register("email")} />
            {errors.email ? <p className="text-xs text-red-400">{errors.email.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="user-password">Initial password</Label>
            <Input
              id="user-password"
              type="password"
              autoComplete="new-password"
              placeholder="At least 12 characters"
              {...register("password")}
            />
            {errors.password ? <p className="text-xs text-red-400">{errors.password.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label>Role</Label>
            <Select
              value={role}
              onValueChange={(value) => setValue("role", value as CreateUserInput["role"])}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="VIEWER">Viewer — monitor only</SelectItem>
                <SelectItem value="USER">User — acts within granted capabilities</SelectItem>
                <SelectItem value="ADMIN">Admin — full team administration</SelectItem>
              </SelectContent>
            </Select>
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
              Create user
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
