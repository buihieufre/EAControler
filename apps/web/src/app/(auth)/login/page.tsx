import { redirect } from "next/navigation";
import { ShieldCheck, TerminalSquare, Activity, Lock } from "lucide-react";
import { getAuthContext } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export const metadata = { title: "Đăng nhập" };

const FEATURES = [
  {
    icon: Activity,
    title: "Giám sát toàn bộ hệ thống trực tiếp",
    body: "Tình trạng VPS, terminals, tài khoản và trạng thái bot trong một màn hình vận hành.",
  },
  {
    icon: TerminalSquare,
    title: "Xác minh lệnh đã gửi",
    body: "Mỗi lệnh được theo dõi từ đầu đến cuối. Chỉ báo thành công sau khi EA xác nhận thực thi xong.",
  },
  {
    icon: Lock,
    title: "Phân quyền theo tài khoản",
    body: "Mọi thao tác đều được kiểm tra ở server theo quyền riêng của từng tài khoản.",
  },
];

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const ctx = await getAuthContext();
  if (ctx) redirect("/");
  const { next } = await searchParams;
  const target = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-border/60 p-10 lg:flex">
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            backgroundImage:
              "radial-gradient(600px 400px at 20% 20%, hsl(199 89% 55% / 0.12), transparent 60%), radial-gradient(500px 400px at 90% 80%, hsl(152 64% 44% / 0.08), transparent 60%)",
          }}
        />
        <div className="relative">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/15 text-sm font-bold text-primary ring-1 ring-primary/30">
              M5
            </span>
            <div>
              <p className="text-sm font-semibold tracking-wide">MT5 Control</p>
              <p className="text-xs text-muted-foreground">Nền tảng quản lý bot nội bộ</p>
            </div>
          </div>

          <div className="mt-20 max-w-lg space-y-4">
            <h1 className="text-3xl font-semibold leading-tight tracking-tight">
              Vận hành hệ thống MT5 bằng số liệu thật, không phỏng đoán.
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              PostgreSQL là nguồn sự thật. Gateway chỉ thông báo; mọi màn hình đều đọc trạng thái
              chuẩn. Mỗi lệnh để lại dấu vết kiểm chứng được từ lúc gửi tới khi hoàn thành.
            </p>
          </div>

          <div className="mt-12 grid gap-4">
            {FEATURES.map((feature) => (
              <div key={feature.title} className="flex gap-3">
                <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/50 text-muted-foreground">
                  <feature.icon className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-sm font-medium">{feature.title}</p>
                  <p className="text-sm text-muted-foreground">{feature.body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="h-4 w-4" />
          Chỉ thành viên được uỷ quyền mới truy cập được. Phiên đăng nhập đều được ghi nhật ký.
        </div>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-1.5 lg:hidden">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary/15 text-xs font-bold text-primary ring-1 ring-primary/30">
                M5
              </span>
              <span className="text-sm font-semibold">MT5 Control</span>
            </div>
          </div>
          <div className="space-y-1.5">
            <h2 className="text-2xl font-semibold tracking-tight">Đăng nhập</h2>
            <p className="text-sm text-muted-foreground">
              Dùng tài khoản do quản trị viên hệ thống cấp.
            </p>
          </div>
          <LoginForm next={target} />
          <p className="text-xs leading-relaxed text-muted-foreground">
            Nếu chưa có tài khoản, hãy liên hệ quản trị viên. Đăng nhập sai nhiều lần sẽ bị giới
            hạn tạm thời.
          </p>
        </div>
      </div>
    </div>
  );
}
