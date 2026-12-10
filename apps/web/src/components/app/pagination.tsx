import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/client/format";

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  disabled,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-col gap-2 border-t border-border/60 px-1 pt-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
      <span className="numeric">
        Hiển thị {formatNumber(from, 0)}–{formatNumber(to, 0)} trong {formatNumber(total, 0)}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Trước
        </Button>
        <span className="numeric px-1">
          Trang {page} / {totalPages}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled || page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Tiếp
        </Button>
      </div>
    </div>
  );
}
