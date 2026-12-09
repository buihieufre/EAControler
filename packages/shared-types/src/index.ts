/** Pure domain helpers shared by web, gateway and agent. No Node-only APIs. */

export const ROLES = ["ADMIN", "USER", "VIEWER"] as const;
export type Role = (typeof ROLES)[number];

export const CAPABILITIES = ["MONITOR", "START", "PAUSE", "STOP", "CONFIG", "CLOSE"] as const;
export type Capability = (typeof CAPABILITIES)[number];

export const CONTROL_CAPABILITIES: Capability[] = ["START", "PAUSE", "STOP", "CONFIG", "CLOSE"];

/**
 * Effective capabilities for a user on one account.
 * - ADMIN: everything in the team (not just account permissions).
 * - VIEWER: monitoring only, regardless of accidentally stored capabilities.
 * - USER: MONITOR is implicit; only explicitly granted control capabilities.
 */
export function effectiveAccountCapabilities(
  role: Role,
  granted: readonly Capability[],
): Capability[] {
  if (role === "ADMIN") return [...CAPABILITIES];
  if (role === "VIEWER") return ["MONITOR"];
  return Array.from(new Set<Capability>(["MONITOR", ...granted]));
}

export function hasAccountCapability(
  role: Role,
  granted: readonly Capability[],
  required: Capability,
): boolean {
  return effectiveAccountCapabilities(role, granted).includes(required);
}

export function canMonitorAnyAccount(role: Role, permissionCount: number): boolean {
  return role === "ADMIN" || permissionCount > 0;
}

/** Dashboard / monitoring access is team-wide for admins; scoped for others. */
export function canViewTeamResources(role: Role): boolean {
  return role === "ADMIN";
}

// ─────────────────────────── Heartbeat status derivation ───────────────────────────

export interface HeartbeatThresholds {
  /** Seconds since last heartbeat at or below which a VPS is ONLINE. */
  onlineSeconds: number;
  /** Seconds since last heartbeat at or below which a VPS is DELAYED. */
  delayedSeconds: number;
}

export const DEFAULT_HEARTBEAT_THRESHOLDS: HeartbeatThresholds = {
  onlineSeconds: 30,
  delayedSeconds: 60,
};

export type DerivedVpsStatus = "ONLINE" | "DELAYED" | "OFFLINE";

/**
 * Pure status derivation from the last communication time. A VPS explicitly
 * marked ERROR is preserved by the caller; this function only decides
 * freshness.
 */
export function deriveVpsStatus(
  lastSeenAt: Date | string | null | undefined,
  thresholds: HeartbeatThresholds = DEFAULT_HEARTBEAT_THRESHOLDS,
  now: Date = new Date(),
): DerivedVpsStatus {
  if (!lastSeenAt) return "OFFLINE";
  const seen = typeof lastSeenAt === "string" ? new Date(lastSeenAt) : lastSeenAt;
  const ageSeconds = Math.max(0, (now.getTime() - seen.getTime()) / 1000);
  if (ageSeconds <= thresholds.onlineSeconds) return "ONLINE";
  if (ageSeconds <= thresholds.delayedSeconds) return "DELAYED";
  return "OFFLINE";
}

export function ageSeconds(
  date: Date | string | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!date) return null;
  const value = typeof date === "string" ? new Date(date) : date;
  return Math.max(0, Math.floor((now.getTime() - value.getTime()) / 1000));
}

/** Bot is considered offline when its instance heartbeat is older than this. */
export const BOT_HEARTBEAT_STALE_SECONDS = 45;

export function isBotHeartbeatStale(
  lastHeartbeatAt: Date | string | null | undefined,
  now: Date = new Date(),
): boolean {
  const age = ageSeconds(lastHeartbeatAt, now);
  return age === null || age > BOT_HEARTBEAT_STALE_SECONDS;
}

// ─────────────────────────── Command / bot semantics ───────────────────────────

export const BOT_STATE_SEMANTICS: Record<string, string> = {
  RUNNING: "May open and manage trades.",
  PAUSED: "May not open new trades; continues managing existing positions.",
  STOPPED: "May not open new trades; remains loaded and keeps reporting status.",
  CLOSING: "Executing a scoped close operation.",
  ERROR: "May not open new trades; error is reported.",
  OFFLINE: "No recent heartbeat from the EA instance.",
};

export function isTerminalCommandState(state: string): boolean {
  return state === "COMPLETED" || state === "FAILED" || state === "EXPIRED";
}

export const COMMAND_STATE_LABELS: Record<string, string> = {
  PENDING: "Pending",
  DISPATCHED: "Dispatched to agent",
  ACKNOWLEDGED: "Acknowledged by agent",
  EXECUTING: "Executing",
  COMPLETED: "Completed",
  FAILED: "Failed",
  EXPIRED: "Expired",
};

export function assertNever(value: never): never {
  throw new Error(`Unhandled value: ${String(value)}`);
}
