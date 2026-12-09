import { createHash } from "node:crypto";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { logger } from "./logger.js";

export interface DiscoveredTerminal {
  terminalKey: string;
  path: string;
  version: string | null;
}

const EXE_NAMES = ["terminal64.exe", "terminal.exe"];

export function terminalKeyForPath(exePath: string): string {
  const hash = createHash("sha256").update(exePath.toLowerCase()).digest("hex").slice(0, 20);
  return `mt5-${hash}`;
}

function resolveExecutable(candidate: string): string | null {
  try {
    const stat = statSync(candidate);
    if (stat.isFile()) {
      return EXE_NAMES.includes(path.basename(candidate).toLowerCase())
        ? path.resolve(candidate)
        : null;
    }
    if (stat.isDirectory()) {
      for (const name of EXE_NAMES) {
        const exe = path.join(candidate, name);
        if (existsSync(exe)) return path.resolve(exe);
      }
    }
  } catch {
    return null;
  }
  return null;
}

function scanRoot(root: string, found: Set<string>): void {
  if (!existsSync(root)) return;
  const direct = resolveExecutable(root);
  if (direct) found.add(direct);

  let entries: string[];
  try {
    entries = readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .slice(0, 500)
      .map((entry) => path.join(root, entry.name));
  } catch {
    return;
  }

  for (const directory of entries) {
    const exe = resolveExecutable(directory);
    if (exe) found.add(exe);
  }
}

/**
 * Finds installed MT5 terminals without launching anything. Only known
 * install locations and explicitly configured roots are scanned; there is no
 * arbitrary filesystem walk and no shell execution.
 */
export async function discoverTerminals(options: {
  configured: Array<{ terminalKey: string; path: string }>;
  extraRoots: string[];
}): Promise<DiscoveredTerminal[]> {
  const found = new Map<string, { terminalKey: string; path: string }>();

  for (const configured of options.configured) {
    const exe = resolveExecutable(configured.path);
    if (exe) found.set(exe.toLowerCase(), { terminalKey: configured.terminalKey, path: exe });
    else logger.warn("configured_terminal_missing", { path: configured.path });
  }

  const roots = new Set<string>();
  for (const envRoot of [
    process.env.ProgramFiles,
    process.env["ProgramFiles(x86)"],
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Programs") : undefined,
  ]) {
    if (envRoot) roots.add(envRoot);
  }
  for (const root of options.extraRoots) roots.add(path.resolve(root));

  const discovered = new Set<string>();
  for (const root of roots) scanRoot(root, discovered);

  for (const exe of discovered) {
    const key = exe.toLowerCase();
    if (!found.has(key)) {
      found.set(key, { terminalKey: terminalKeyForPath(exe), path: exe });
    }
  }

  return Array.from(found.values())
    .map((terminal) => ({ ...terminal, version: null }))
    .sort((a, b) => a.path.localeCompare(b.path));
}
