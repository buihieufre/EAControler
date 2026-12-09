import { parseEnv, webEnvSchema, type WebEnv } from "@mt5/config";

let cached: WebEnv | null = null;

export function getEnv(): WebEnv {
  if (!cached) cached = parseEnv(webEnvSchema);
  return cached;
}

export function isProduction(): boolean {
  return getEnv().NODE_ENV === "production";
}

export function getGatewayPublicUrl(): string {
  return process.env.NEXT_PUBLIC_GATEWAY_URL ?? "http://localhost:4001";
}
