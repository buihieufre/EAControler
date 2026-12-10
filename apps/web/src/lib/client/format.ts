export function formatMoney(
  value: number | null | undefined,
  currency = "USD",
  options: { signed?: boolean; compact?: boolean } = {},
): string {
  const amount = value ?? 0;
  const formatter = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: safeCurrency(currency),
    minimumFractionDigits: options.compact ? 0 : 2,
    maximumFractionDigits: options.compact ? 0 : 2,
    notation: options.compact ? "compact" : "standard",
    signDisplay: options.signed ? "exceptZero" : "auto",
  });
  return formatter.format(amount);
}

function safeCurrency(currency: string): string {
  try {
    new Intl.NumberFormat("en-US", { style: "currency", currency }).format(0);
    return currency;
  } catch {
    return "USD";
  }
}

export function formatNumber(value: number | null | undefined, digits = 2): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value ?? 0);
}

export function formatPrice(value: number | null | undefined, digits = 5): string {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: Math.min(digits, 2),
    maximumFractionDigits: digits,
  }).format(value);
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined) return "—";
  return `${value.toFixed(digits)}%`;
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatDateShort(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function relativeTime(value: string | null | undefined): string {
  if (!value) return "chưa từng";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "chưa từng";
  const seconds = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (seconds < 10) return "vừa xong";
  if (seconds < 60) return `${seconds} giây trước`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ngày trước`;
  return formatDateShort(value);
}

export function botStateLabel(state: string): string {
  switch (state) {
    case "ONLINE":
      return "Trực tuyến";
    case "DELAYED":
      return "Kết nối chậm";
    case "RUNNING":
      return "Đang chạy";
    case "PAUSED":
      return "Tạm dừng";
    case "STOPPED":
      return "Đã dừng";
    case "CLOSING":
      return "Đang đóng lệnh";
    case "ERROR":
      return "Lỗi";
    case "OFFLINE":
      return "Ngoại tuyến";
    default:
      return state;
  }
}

export function sideLabel(side: string): string {
  if (side === "BUY") return "Mua";
  if (side === "SELL") return "Bán";
  return side;
}

export function orderTypeLabel(type: string): string {
  return type.replace(/^BUY/, "Mua").replace(/^SELL/, "Bán");
}

export function plClass(value: number | null | undefined): string {
  if (value === null || value === undefined || value === 0) return "text-muted-foreground";
  return value > 0 ? "text-emerald-400" : "text-red-400";
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}
