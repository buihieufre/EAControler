import "./env.js";

import os from "node:os";
import path from "node:path";
import {
  bootstrapConfig,
  defaultConfigPath,
  defaultDataDir,
  initializeConfig,
  runtimeConfig,
  type AgentRuntimeConfig,
} from "./config.js";
import { discoverTerminals, type DiscoveredTerminal } from "./discovery.js";
import { unprotectSecret } from "./dpapi.js";
import { enrollAgent } from "./enroll.js";
import { makeEvent } from "./events.js";
import { GatewayClient } from "./gateway-client.js";
import { startLocalServer } from "./local-server.js";
import { logger } from "./logger.js";
import { ResultQueue } from "./results.js";
import { queueCommand } from "./runtime.js";
import { AGENT_VERSION } from "./version.js";

interface ParsedArgs {
  command: string;
  flags: Map<string, string[]>;
  positional: string[];
}

function parseArgs(argv: string[]): ParsedArgs {
  const flags = new Map<string, string[]>();
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (!value) continue;
    if (value.startsWith("--")) {
      const name = value.slice(2);
      const next = argv[index + 1];
      if (next && !next.startsWith("--")) {
        const list = flags.get(name) ?? [];
        list.push(next);
        flags.set(name, list);
        index += 1;
      } else {
        flags.set(name, ["true"]);
      }
    } else {
      positional.push(value);
    }
  }
  return { command: positional[0] ?? "help", flags, positional: positional.slice(1) };
}

function flag(args: ParsedArgs, name: string): string | undefined {
  return args.flags.get(name)?.at(-1);
}

function flagList(args: ParsedArgs, name: string): string[] {
  return args.flags.get(name) ?? [];
}

function requireFlag(args: ParsedArgs, name: string, envName?: string): string {
  const value = flag(args, name) ?? (envName ? process.env[envName] : undefined);
  if (!value) throw new Error(`Missing --${name}${envName ? ` (or ${envName})` : ""}`);
  return value;
}

function dataDirFrom(args: ParsedArgs): string {
  return path.resolve(flag(args, "data-dir") ?? defaultDataDir());
}

function printHelp(): void {
  console.log(`MT5 Platform Agent ${AGENT_VERSION}

Commands:
  init     Create the agent configuration file
  enroll   Exchange a one-time enrollment token for agent credentials (DPAPI protected)
  run      Start the agent (used by the Windows service)
  status   Show the local configuration summary

init options:
  --gateway <url>          Gateway URL, e.g. http://10.0.0.5:4001 (required)
  --app <url>              Web app URL for enrollment, e.g. https://mt5.example.com
  --data-dir <path>        Data directory (default: %ProgramData%\\MT5PlatformAgent)
  --local-port <port>      Local EA IPC port (default: 47831)
  --scan-root <path>       Extra terminal scan root (repeatable)
  --terminal <key=path>    Explicit terminal mapping (repeatable)

enroll options:
  --token <token>          One-time token from the web UI (or ENROLLMENT_TOKEN)
  --app <url>              Web app URL (or APP_URL)
  --agent-name <name>      Display name for this agent
  --data-dir <path>        Data directory used by init
`);
}

function loopbackUrlWarning(gatewayUrl: string): void {
  try {
    const host = new URL(gatewayUrl).hostname;
    if (host === "127.0.0.1" || host === "localhost") {
      logger.warn("gateway_url_is_loopback", {
        gatewayUrl,
        hint: "On a remote VPS this must point to the gateway's reachable address.",
      });
    }
  } catch {
    // URL validation happens in the config schema.
  }
}

async function executeInit(args: ParsedArgs): Promise<void> {
  const gatewayUrl = requireFlag(args, "gateway");
  const dataDir = dataDirFrom(args);
  const localPort = Number(flag(args, "local-port") ?? "47831");
  if (!Number.isInteger(localPort) || localPort < 1024 || localPort > 65535) {
    throw new Error("--local-port must be an integer between 1024 and 65535");
  }

  const configuredTerminals = flagList(args, "terminal").map((entry) => {
    const separator = entry.indexOf("=");
    if (separator <= 0) throw new Error("--terminal must use key=path format");
    return { terminalKey: entry.slice(0, separator), path: entry.slice(separator + 1) };
  });

  const { file, config, created } = initializeConfig({
    gatewayUrl,
    appUrl: flag(args, "app"),
    dataDir,
    localPort,
    scanRoots: flagList(args, "scan-root"),
    configuredTerminals: configuredTerminals.length > 0 ? configuredTerminals : undefined,
  });

  console.log(`${created ? "Created" : "Updated"} agent config: ${file}`);
  console.log(`Data directory: ${config.dataDir}`);
  console.log(`Local EA IPC: http://127.0.0.1:${config.local.port}`);
  console.log(`Local token: ${config.local.token}`);
  console.log("Next: run `mt5-agent enroll --token <token> --app <web-url>`.");
  loopbackUrlWarning(config.gatewayUrl);
}

async function executeEnroll(args: ParsedArgs): Promise<void> {
  const token = requireFlag(args, "token", "ENROLLMENT_TOKEN");
  const dataDir = dataDirFrom(args);
  const result = await enrollAgent({
    dataDir,
    token,
    appUrl: flag(args, "app"),
    agentName: flag(args, "agent-name"),
  });

  console.log("Enrollment complete.");
  console.log(`Agent ID: ${result.agentId}`);
  console.log(`VPS ID: ${result.vpsId}`);
  console.log(`Gateway: ${result.gatewayUrl}`);
  console.log(`Config: ${result.configFile}`);
  console.log(`Local EA IPC: http://127.0.0.1:${result.localPort}`);
  console.log(`Local token (paste into the EA inputs): ${result.localToken}`);
}

async function executeStatus(args: ParsedArgs): Promise<void> {
  const dataDir = dataDirFrom(args);
  let config: AgentRuntimeConfig;
  try {
    config = runtimeConfig(dataDir);
  } catch {
    const bootstrap = bootstrapConfig(dataDir);
    console.log(`Config: ${defaultConfigPath(dataDir)}`);
    console.log("Status: initialized, not enrolled");
    console.log(`Gateway: ${bootstrap.gatewayUrl}`);
    console.log(`Local IPC: http://127.0.0.1:${bootstrap.local.port}`);
    return;
  }
  console.log(`Config: ${defaultConfigPath(dataDir)}`);
  console.log("Status: enrolled");
  console.log(`Agent ID: ${config.agentId}`);
  console.log(`Gateway: ${config.gatewayUrl}`);
  console.log(`Local IPC: http://127.0.0.1:${config.local.port}`);
  console.log("Agent token: [DPAPI protected]");
}

function cpuSample(): { idle: number; total: number } {
  return os.cpus().reduce(
    (accumulator, cpu) => {
      const total =
        cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle;
      return { idle: accumulator.idle + cpu.times.idle, total: accumulator.total + total };
    },
    { idle: 0, total: 0 },
  );
}

function memoryPercent(): number {
  const total = os.totalmem();
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, (1 - os.freemem() / total) * 100));
}

async function executeRun(args: ParsedArgs): Promise<void> {
  const dataDir = dataDirFrom(args);
  const config = runtimeConfig(dataDir);
  const token = process.env.AGENT_TOKEN_PLAINTEXT ?? (await unprotectSecret(config.agentTokenProtected));
  const results = new ResultQueue(config.dataDir);

  let terminals: DiscoveredTerminal[] = [];
  let lastCpu = cpuSample();
  let heartbeatTimer: NodeJS.Timeout | null = null;

  const gateway = new GatewayClient({
    gatewayUrl: config.gatewayUrl,
    agentId: config.agentId,
    token,
    onCommand: (command) => {
      const queued = queueCommand(command);
      logger.info("command_queued", {
        commandId: command.commandId,
        type: command.commandType,
        queued,
      });
      void gateway.sendEvent(
        makeEvent(config.agentId, "COMMAND_ACK", {
          commandId: command.commandId,
          phase: "AGENT",
          receivedAt: new Date().toISOString(),
        }),
      );
    },
    onConnected: () => {
      void results.flush(gateway);
      void sendHeartbeat();
      void refreshDiscovery(true);
      scheduleHeartbeat();
    },
    onDisconnected: () => {
      // Socket.IO reconnects automatically with jittered exponential backoff.
    },
    onHello: () => {
      scheduleHeartbeat();
    },
  });

  function currentCpuPercent(): number {
    const sample = cpuSample();
    const idleDelta = sample.idle - lastCpu.idle;
    const totalDelta = sample.total - lastCpu.total;
    lastCpu = sample;
    if (totalDelta <= 0) return 0;
    return Math.max(0, Math.min(100, (1 - idleDelta / totalDelta) * 100));
  }

  async function sendHeartbeat(): Promise<void> {
    if (!gateway.connected) return;
    await gateway.sendEvent(
      makeEvent(config.agentId, "AGENT_HEARTBEAT", {
        version: AGENT_VERSION,
        os: `${os.platform()} ${os.release()} ${os.arch()}`,
        hostname: os.hostname(),
        uptimeSeconds: Math.floor(process.uptime()),
        cpuPercent: currentCpuPercent(),
        memoryPercent: memoryPercent(),
      }),
    );
  }

  function scheduleHeartbeat(): void {
    if (heartbeatTimer) clearTimeout(heartbeatTimer);
    heartbeatTimer = setTimeout(() => {
      void sendHeartbeat();
      scheduleHeartbeat();
    }, gateway.heartbeatIntervalSeconds * 1000);
    heartbeatTimer.unref?.();
  }

  async function refreshDiscovery(send: boolean): Promise<void> {
    terminals = await discoverTerminals({
      configured: config.configuredTerminals ?? [],
      extraRoots: config.terminalScanRoots ?? [],
    });
    if (send && gateway.connected) {
      await gateway.sendEvent(
        makeEvent(config.agentId, "TERMINAL_DISCOVERED", {
          terminals: terminals.map((terminal) => ({
            terminalKey: terminal.terminalKey,
            path: terminal.path,
            version: terminal.version,
          })),
        }),
      );
    }
  }

  const localServer = await startLocalServer({ config, gateway, results });
  gateway.start();

  void refreshDiscovery(false);
  const discoveryTimer = setInterval(() => {
    void refreshDiscovery(true);
  }, config.terminalDiscoveryIntervalSeconds * 1000);
  discoveryTimer.unref?.();

  const flushTimer = setInterval(() => {
    void results.flush(gateway);
  }, 5_000);
  flushTimer.unref?.();

  logger.info("agent_started", {
    version: AGENT_VERSION,
    agentId: config.agentId,
    gatewayUrl: config.gatewayUrl,
    localPort: config.local.port,
    terminals: terminals.length,
  });

  const shutdown = (signal: string): void => {
    logger.info("agent_stopping", { signal });
    if (heartbeatTimer) clearTimeout(heartbeatTimer);
    clearInterval(discoveryTimer);
    clearInterval(flushTimer);
    gateway.stop();
    localServer.close();
    setTimeout(() => process.exit(0), 250).unref?.();
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => {
    logger.error("unhandled_rejection", {
      error: reason instanceof Error ? reason.message : String(reason),
    });
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  switch (args.command) {
    case "init":
      await executeInit(args);
      break;
    case "enroll":
      await executeEnroll(args);
      break;
    case "run":
      await executeRun(args);
      break;
    case "status":
      await executeStatus(args);
      break;
    case "help":
    case "--help":
      printHelp();
      break;
    default:
      printHelp();
      process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
