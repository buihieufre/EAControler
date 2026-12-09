import os from "node:os";
import { bootstrapConfig, writeConfig } from "./config.js";
import { protectSecret } from "./dpapi.js";
import { AGENT_VERSION } from "./version.js";

interface EnrollOptions {
  dataDir: string;
  token: string;
  appUrl?: string;
  agentName?: string;
}

interface EnrollResponse {
  agentId: string;
  agentToken: string;
  vpsId: string;
  protocolVersion: number;
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      error?: { message?: string } | string;
    };
    if (typeof body.error === "string") return body.error;
    if (body.error?.message) return body.error.message;
  } catch {
    // ignore
  }
  return `HTTP ${response.status}`;
}

export async function enrollAgent(options: EnrollOptions): Promise<{
  agentId: string;
  vpsId: string;
  gatewayUrl: string;
  localPort: number;
  localToken: string;
  configFile: string;
}> {
  const config = bootstrapConfig(options.dataDir);
  const appUrl = options.appUrl ?? process.env.APP_URL ?? config.appUrl;
  if (!appUrl) {
    throw new Error(
      "The web app URL is required for enrollment. Pass --app-url https://... or set APP_URL.",
    );
  }

  const endpoint = new URL("/api/v1/agent/enroll", appUrl);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      token: options.token,
      agentName: options.agentName,
      version: AGENT_VERSION,
      os: `${os.platform()} ${os.release()} ${os.arch()}`,
      hostname: os.hostname(),
    }),
  });

  if (!response.ok) {
    throw new Error(`Enrollment failed: ${await readError(response)}`);
  }

  const body = (await response.json()) as { data?: EnrollResponse } & Partial<EnrollResponse>;
  const data = body.data ?? (body as EnrollResponse);
  if (!data.agentId || !data.agentToken) {
    throw new Error("Enrollment response did not include agent credentials");
  }

  const agentTokenProtected = await protectSecret(data.agentToken);
  const configFile = writeConfig({
    ...config,
    agentId: data.agentId,
    agentTokenProtected,
  });

  return {
    agentId: data.agentId,
    vpsId: data.vpsId,
    gatewayUrl: config.gatewayUrl,
    localPort: config.local.port,
    localToken: config.local.token,
    configFile,
  };
}
