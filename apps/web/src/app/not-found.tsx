import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Không tìm thấy",
};

export default function NotFound() {
  return (
    <main className="flex min-h-[60vh] flex-col items-center justify-center gap-4">
      <h1 className="text-3xl font-bold">404</h1>
      <p className="text-muted-foreground">Trang bạn tìm không tồn tại.</p>
    </main>
  );
}
