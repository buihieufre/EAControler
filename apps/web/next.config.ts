import type { NextConfig } from "next";
import { config as loadEnv } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The monorepo keeps a single .env at the repository root. Next.js normally
// only reads env files inside apps/web, so load it explicitly here.
const dir = path.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: path.resolve(dir, "../../.env") });

const gatewayUrl = process.env.NEXT_PUBLIC_GATEWAY_URL ?? "http://localhost:4001";
const wsGatewayUrl = gatewayUrl.replace(/^http/, "ws");
const isProd = process.env.NODE_ENV === "production";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: [
    "@mt5/protocol",
    "@mt5/shared-types",
    "@mt5/validation",
    "@mt5/config",
  ],
  poweredByHeader: false,
  webpack(config) {
    // Workspace packages use NodeNext-style relative imports (`./file.js`) so
    // the gateway and agent can run compiled ESM. Teach webpack to resolve
    // those specifiers to the TypeScript sources that Next transpiles.
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js", ".jsx"],
    };
    return config;
  },
  async headers() {
    const csp = [
      "default-src 'self'",
      // Next.js hydration uses inline bootstrap scripts. A nonce-based CSP is
      // tracked in docs/security.md as a hardening follow-up.
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      `connect-src 'self' ${gatewayUrl} ${wsGatewayUrl}`,
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; ");
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          ...(isProd
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=63072000; includeSubDomains; preload",
                },
              ]
            : []),
        ],
      },
    ];
  },
};

export default nextConfig;
