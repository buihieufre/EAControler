import { describe, expect, it } from "vitest";
import {
  BOT_HEARTBEAT_STALE_SECONDS,
  deriveVpsStatus,
  effectiveAccountCapabilities,
  hasAccountCapability,
  isBotHeartbeatStale,
  isTerminalCommandState,
} from "./index.js";

describe("effectiveAccountCapabilities", () => {
  it("grants every capability to admins regardless of grants", () => {
    expect(effectiveAccountCapabilities("ADMIN", [])).toEqual([
      "MONITOR",
      "START",
      "PAUSE",
      "STOP",
      "CONFIG",
      "CLOSE",
    ]);
  });

  it("caps viewers to monitoring even when control capabilities were stored", () => {
    expect(effectiveAccountCapabilities("VIEWER", ["START", "CLOSE"])).toEqual(["MONITOR"]);
  });

  it("adds implicit MONITOR for users while preserving granted controls", () => {
    const result = effectiveAccountCapabilities("USER", ["START", "START", "CLOSE"]);
    expect(result).toEqual(["MONITOR", "START", "CLOSE"]);
  });

  it("does not invent capabilities that were not granted", () => {
    expect(hasAccountCapability("USER", ["MONITOR"], "STOP")).toBe(false);
    expect(hasAccountCapability("USER", ["STOP"], "STOP")).toBe(true);
    expect(hasAccountCapability("ADMIN", [], "CLOSE")).toBe(true);
    expect(hasAccountCapability("VIEWER", ["CLOSE"], "CLOSE")).toBe(false);
  });
});

describe("deriveVpsStatus", () => {
  const now = new Date("2026-12-09T12:00:00.000Z");
  const thresholds = { onlineSeconds: 30, delayedSeconds: 120 };

  it("treats a missing heartbeat as offline", () => {
    expect(deriveVpsStatus(null, thresholds, now)).toBe("OFFLINE");
  });

  it("applies the online boundary inclusively", () => {
    expect(deriveVpsStatus(new Date(now.getTime() - 30_000), thresholds, now)).toBe("ONLINE");
    expect(deriveVpsStatus(new Date(now.getTime() - 31_000), thresholds, now)).toBe("DELAYED");
  });

  it("applies the delayed boundary inclusively", () => {
    expect(deriveVpsStatus(new Date(now.getTime() - 120_000), thresholds, now)).toBe("DELAYED");
    expect(deriveVpsStatus(new Date(now.getTime() - 121_000), thresholds, now)).toBe("OFFLINE");
  });

  it("accepts ISO strings and clamps future timestamps to online", () => {
    expect(deriveVpsStatus("2026-12-09T12:00:20.000Z", thresholds, now)).toBe("ONLINE");
  });
});

describe("bot heartbeat staleness", () => {
  const now = new Date("2026-12-09T12:00:00.000Z");

  it("is stale without a heartbeat", () => {
    expect(isBotHeartbeatStale(null, now)).toBe(true);
  });

  it("is stale after the limit and fresh within it", () => {
    const fresh = new Date(now.getTime() - BOT_HEARTBEAT_STALE_SECONDS * 1000);
    const stale = new Date(now.getTime() - (BOT_HEARTBEAT_STALE_SECONDS + 1) * 1000);
    expect(isBotHeartbeatStale(fresh, now)).toBe(false);
    expect(isBotHeartbeatStale(stale, now)).toBe(true);
  });
});

describe("command terminal states", () => {
  it("recognises only completed, failed and expired as terminal", () => {
    expect(isTerminalCommandState("COMPLETED")).toBe(true);
    expect(isTerminalCommandState("FAILED")).toBe(true);
    expect(isTerminalCommandState("EXPIRED")).toBe(true);
    expect(isTerminalCommandState("EXECUTING")).toBe(false);
    expect(isTerminalCommandState("PENDING")).toBe(false);
  });
});
