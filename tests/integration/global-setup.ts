import { execFileSync } from "node:child_process";
import path from "node:path";
import { config as loadEnv } from "dotenv";

/** Applies migrations to the dedicated test database before integration tests. */
export default function globalSetup() {
  const dir = path.resolve(__dirname, "../..");
  loadEnv({ path: path.resolve(dir, ".env") });
  const testUrl = process.env.DATABASE_URL_TEST;
  if (!testUrl) {
    throw new Error("DATABASE_URL_TEST must be set for integration tests");
  }
  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: dir,
    env: { ...process.env, DATABASE_URL: testUrl },
    stdio: "inherit",
    shell: process.platform === "win32",
  });
}
