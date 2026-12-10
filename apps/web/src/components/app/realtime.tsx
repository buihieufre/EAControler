"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Socket } from "socket.io-client";
import { apiPost } from "@/lib/client/api";
import type { RealtimeToken } from "@/lib/client/types";

type RealtimeStatus = "connecting" | "live" | "offline";

interface RealtimeContextValue {
  status: RealtimeStatus;
}

const RealtimeContext = createContext<RealtimeContextValue>({ status: "offline" });

const EVENT_KEYS: Record<string, string[]> = {
  VPS_STATUS: ["vps", "dashboard"],
  AGENT_HEARTBEAT: ["vps", "dashboard"],
  AGENT_REGISTER: ["vps", "dashboard"],
  TERMINAL_DISCOVERED: ["terminals", "vps"],
  TERMINAL_STATUS: ["terminals", "vps", "bots"],
  ACCOUNT_UPDATE: ["accounts", "account", "dashboard", "exposure", "bots"],
  BOT_REGISTER: ["bots", "bot", "dashboard"],
  BOT_HEARTBEAT: ["bots", "bot", "dashboard"],
  BOT_STATUS: ["bots", "bot", "dashboard"],
  TELEMETRY_UPDATE: ["vps", "dashboard"],
  COMMAND_DISPATCH: ["commands", "bot", "dashboard"],
  COMMAND_STATE: ["commands", "bot", "dashboard"],
  COMMAND_RESULT: ["commands", "bot", "trades", "dashboard", "exposure", "bots"],
  TRADE_UPDATE: ["trades", "dashboard", "exposure", "bot", "account"],
  ERROR_EVENT: ["vps", "bot", "dashboard"],
  SESSION_EXPIRED: [],
};

interface BrowserEnvelope {
  eventType: string;
  payload?: Record<string, unknown>;
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  const socketRef = useRef<Socket | null>(null);
  const pendingKeys = useRef(new Set<string>());
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const value = useMemo(() => ({ status }), [status]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let socket: Socket | null = null;

    function scheduleInvalidation(keys: string[]) {
      for (const key of keys) pendingKeys.current.add(key);
      if (flushTimer.current) return;
      flushTimer.current = setTimeout(() => {
        flushTimer.current = null;
        for (const key of pendingKeys.current) {
          void queryClient.invalidateQueries({ queryKey: [key] });
        }
        pendingKeys.current.clear();
      }, 1_200);
    }

    function handleEvent(envelope: BrowserEnvelope) {
      if (!envelope || typeof envelope.eventType !== "string") return;
      const keys = EVENT_KEYS[envelope.eventType];
      if (keys && keys.length > 0) scheduleInvalidation(keys);

      if (envelope.eventType === "SESSION_EXPIRED") {
        toast.error("Phiên đăng nhập đã hết hạn", {
          description: "Vui lòng đăng nhập lại để tiếp tục nhận cập nhật trực tiếp.",
        });
        return;
      }

      if (envelope.eventType === "COMMAND_STATE") {
        const state = String(envelope.payload?.state ?? "");
        if (state === "COMPLETED" || state === "FAILED" || state === "EXPIRED") {
          const type = String(envelope.payload?.type ?? "Lệnh").replaceAll("_", " ");
          if (state === "COMPLETED") {
            toast.success(`${type} hoàn thành`, { description: "Đã được terminal giao dịch xác nhận." });
          } else {
            const reason = envelope.payload?.errorMessage;
            const suffix = state === "FAILED" ? "thất bại" : "hết hạn";
            toast.error(`${type} ${suffix}`, {
              description: typeof reason === "string" ? reason : undefined,
            });
          }
        }
      }
    }

    function scheduleRetry(delayMs: number) {
      if (cancelled || retryTimer) return;
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void connect();
      }, delayMs);
    }

    async function connect() {
      if (cancelled) return;
      setStatus("connecting");
      let token: RealtimeToken;
      try {
        token = await apiPost<RealtimeToken>("/realtime/token");
      } catch {
        setStatus("offline");
        scheduleRetry(20_000);
        return;
      }
      if (cancelled) return;

      const { io } = await import("socket.io-client");
      const base = token.gatewayUrl.replace(/\/+$/, "");
      socket = io(`${base}/browser`, {
        auth: { token: token.token },
        transports: ["websocket"],
        reconnection: false,
        timeout: 10_000,
      });
      socketRef.current = socket;

      socket.on("connect", () => {
        if (cancelled) return;
        setStatus("live");
      });

      socket.on("browser:event", (envelope: BrowserEnvelope) => {
        if (!cancelled) handleEvent(envelope);
      });

      socket.on("connect_error", () => {
        if (cancelled) return;
        setStatus("offline");
        socket?.disconnect();
        socket = null;
        scheduleRetry(15_000);
      });

      socket.on("disconnect", () => {
        if (cancelled) return;
        setStatus("offline");
        socket = null;
        scheduleRetry(5_000);
      });
    }

    void connect();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (flushTimer.current) clearTimeout(flushTimer.current);
      flushTimer.current = null;
      pendingKeys.current.clear();
      socket?.disconnect();
      socketRef.current = null;
    };
  }, [queryClient]);

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue {
  return useContext(RealtimeContext);
}

export function RealtimeIndicator() {
  const { status } = useRealtime();
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
      title={
        status === "live"
          ? "Đang nhận cập nhật trực tiếp"
          : status === "connecting"
            ? "Đang kết nối tới gateway realtime"
            : "Gateway realtime không sẵn sàng — dữ liệu vẫn tự tải lại khi cần"
      }
    >
      <span
        className={
          status === "live"
            ? "h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse-dot"
            : status === "connecting"
              ? "h-1.5 w-1.5 rounded-full bg-amber-400 animate-pulse-dot"
              : "h-1.5 w-1.5 rounded-full bg-slate-500"
        }
      />
      {status === "live" ? "Trực tiếp" : status === "connecting" ? "Đang kết nối" : "Mất kết nối"}
    </span>
  );
}
