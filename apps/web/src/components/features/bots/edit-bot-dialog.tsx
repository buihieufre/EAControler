"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { updateBotSchema, type UpdateBotInput } from "@mt5/validation";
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
import { apiPatch, errorMessage } from "@/lib/client/api";

export function EditBotDialog({
  botId,
  name,
  strategy,
  symbol,
}: {
  botId: string;
  name: string;
  strategy: string;
  symbol: string;
}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<UpdateBotInput>({
    resolver: zodResolver(updateBotSchema),
    defaultValues: { name, strategy, symbol },
  });

  async function onSubmit(values: UpdateBotInput) {
    try {
      await apiPatch(`/bots/${botId}`, values);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["bot", botId] }),
        queryClient.invalidateQueries({ queryKey: ["bots"] }),
      ]);
      toast.success("Đã cập nhật bot");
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
        if (next) reset({ name, strategy, symbol });
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Pencil />
          Sửa
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sửa bot</DialogTitle>
          <DialogDescription>Đổi tên bot, nhãn chiến lược hoặc ký hiệu của bot.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="bot-name">Tên</Label>
            <Input id="bot-name" {...register("name")} />
            {errors.name ? <p className="text-xs text-red-400">{errors.name.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="bot-strategy">Chiến lược</Label>
            <Input id="bot-strategy" {...register("strategy")} />
            {errors.strategy ? <p className="text-xs text-red-400">{errors.strategy.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="bot-symbol">Ký hiệu</Label>
            <Input id="bot-symbol" placeholder="XAUUSD.c" {...register("symbol")} />
            {errors.symbol ? <p className="text-xs text-red-400">{errors.symbol.message}</p> : null}
            <p className="text-xs text-muted-foreground">
              Phải khớp ký hiệu của biểu đồ MT5 mà EA của bot này đang gắn. Đổi ký hiệu ở đây thì
              gắn lại EA đúng biểu đồ đó, nếu không EA đăng ký sẽ bị từ chối.
            </p>
          </div>
          {errors.root?.message ? (
            <div className="rounded-md border border-red-500/25 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {errors.root.message}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Huỷ
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="animate-spin" /> : null}
              Lưu thay đổi
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
