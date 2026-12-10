"use client";

import { useState } from "react";
import { Check, Copy, KeyRound, Loader2 } from "lucide-react";
import { toast } from "sonner";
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
import { apiPost, errorMessage } from "@/lib/client/api";
import { formatDate } from "@/lib/client/format";
import type { EnrollmentToken } from "@/lib/client/types";

export function EnrollmentDialog({ vpsId, vpsName }: { vpsId: string; vpsName: string }) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<EnrollmentToken | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function generate() {
    setPending(true);
    setError(null);
    try {
      const token = await apiPost<EnrollmentToken>(`/vps/${vpsId}/enrollment-token`);
      setResult(token);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setPending(false);
    }
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.token);
      setCopied(true);
      toast.success("Đã sao chép token");
      setTimeout(() => setCopied(false), 2_000);
    } catch {
      toast.error("Không sao chép được — hãy chọn token thủ công.");
    }
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setResult(null);
      setError(null);
      setCopied(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          <KeyRound />
          Token enrol
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Enrol agent · {vpsName}</DialogTitle>
          <DialogDescription>
            Token chỉ dùng một lần và sẽ hết hạn. Token hiển thị một lần duy nhất và chỉ lưu dạng
            hash. Chỉ dán token vào đúng VPS đích.
          </DialogDescription>
        </DialogHeader>

        {!result ? (
          <div className="space-y-3">
            <div className="rounded-md border border-amber-500/25 bg-amber-500/10 p-3 text-sm text-amber-200">
              Token enrol cho phép một máy chủ đăng ký thành agent của VPS này. Tạo token trên máy
              sẽ chạy agent, hoặc chuyển nó qua kênh an toàn.
            </div>
            {error ? <p className="text-sm text-red-400">{error}</p> : null}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Token (chỉ hiển thị một lần)
              </p>
              <div className="flex items-start gap-2">
                <code className="min-w-0 flex-1 break-all rounded-md border border-border bg-muted/60 p-3 font-mono text-xs">
                  {result.token}
                </code>
                <Button variant="outline" size="icon" onClick={() => void copy()} aria-label="Sao chép token">
                  {copied ? <Check /> : <Copy />}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Hết hạn {formatDate(result.expiresAt)} · {result.note}
              </p>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Trên VPS Windows
              </p>
              <pre className="overflow-x-auto rounded-md border border-border bg-muted/60 p-3 text-xs leading-relaxed">
{`mt5-agent init --gateway https://<gateway-host> --app ${typeof window !== "undefined" ? window.location.origin : "https://<web-host>"}
mt5-agent enroll --token <token> --app ${typeof window !== "undefined" ? window.location.origin : "https://<web-host>"}`}
              </pre>
              <p className="text-xs text-muted-foreground">
                Chạy enrol dưới cùng tài khoản Windows sẽ chạy service, để service giải mã được
                token agent được bảo vệ bằng DPAPI.
              </p>
            </div>
          </div>
        )}

        <DialogFooter>
          {!result ? (
            <Button onClick={() => void generate()} disabled={pending}>
              {pending ? <Loader2 className="animate-spin" /> : <KeyRound />}
              Tạo token
            </Button>
          ) : (
            <Button variant="outline" onClick={() => handleOpenChange(false)}>
              Xong
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
