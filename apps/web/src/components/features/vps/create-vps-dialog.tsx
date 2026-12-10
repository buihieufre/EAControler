"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { createVpsSchema, type CreateVpsInput } from "@mt5/validation";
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
import { Textarea } from "@/components/ui/textarea";
import { apiPost, errorMessage } from "@/lib/client/api";

export function CreateVpsDialog() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateVpsInput>({
    resolver: zodResolver(createVpsSchema),
    defaultValues: { name: "", hostname: "", notes: "" },
  });

  async function onSubmit(values: CreateVpsInput) {
    try {
      await apiPost("/vps", {
        name: values.name,
        hostname: values.hostname || null,
        notes: values.notes || null,
      });
      await queryClient.invalidateQueries({ queryKey: ["vps"] });
      toast.success("Đã tạo VPS", { description: "Tạo token enrol để kết nối agent của nó." });
      reset();
      setOpen(false);
    } catch (error) {
      setError("root", { message: errorMessage(error) });
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">
          <Plus />
          Thêm VPS
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Thêm VPS</DialogTitle>
          <DialogDescription>
            Đăng ký một máy chủ Windows sẽ chạy agent cầu nối. Agent kết nối ra ngoài tới gateway;
            không cần mở cổng firewall vào.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="vps-name">Tên</Label>
            <Input id="vps-name" placeholder="London VPS 01" {...register("name")} />
            {errors.name ? <p className="text-xs text-red-400">{errors.name.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="vps-hostname">Hostname (tuỳ chọn)</Label>
            <Input id="vps-hostname" placeholder="win-lon-01" {...register("hostname")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="vps-notes">Ghi chú (tuỳ chọn)</Label>
            <Textarea id="vps-notes" placeholder="Nhà cung cấp, khu vực, khung bảo trì…" {...register("notes")} />
          </div>
          {errors.root?.message ? (
            <div className="rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {errors.root.message}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={isSubmitting}>
              Huỷ
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              Tạo VPS
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
