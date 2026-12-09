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
      toast.success("VPS created", { description: "Generate an enrollment token to connect its agent." });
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
          Add VPS
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add VPS</DialogTitle>
          <DialogDescription>
            Register a Windows server that will run the bridge agent. The agent connects outbound
            to the gateway; no inbound firewall rule is needed.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="vps-name">Name</Label>
            <Input id="vps-name" placeholder="London VPS 01" {...register("name")} />
            {errors.name ? <p className="text-xs text-red-400">{errors.name.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="vps-hostname">Hostname (optional)</Label>
            <Input id="vps-hostname" placeholder="win-lon-01" {...register("hostname")} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="vps-notes">Notes (optional)</Label>
            <Textarea id="vps-notes" placeholder="Provider, region, maintenance window…" {...register("notes")} />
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
              Create VPS
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
