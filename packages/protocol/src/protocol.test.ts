import { describe, expect, it } from "vitest";
import {
  agentEventSchema,
  capabilityForCommand,
  closeCommandPayloadSchema,
  commandMessageSchema,
  commandResultPayloadSchema,
  DEFAULT_RUNTIME_CONFIG,
  runtimeConfigSchema,
  validateCommandPayload,
} from "./index.js";

const baseCommand = {
  commandId: "cmd_1",
  teamId: "team_1",
  accountId: "account_1",
  vpsId: "vps_1",
  terminalId: "terminal_1",
  botId: "bot_1",
  botInstanceId: null,
  commandType: "START" as const,
  payload: {},
  createdAt: "2026-12-09T12:00:00.000Z",
  expiresAt: "2026-12-09T12:02:00.000Z",
  requestedBy: "user_1",
  idempotencyKey: "idem_1",
  schemaVersion: 1,
};

describe("capabilityForCommand", () => {
  it("maps every command to the enforced capability", () => {
    expect(capabilityForCommand("START")).toBe("START");
    expect(capabilityForCommand("RESUME")).toBe("START");
    expect(capabilityForCommand("PAUSE")).toBe("PAUSE");
    expect(capabilityForCommand("STOP")).toBe("STOP");
    expect(capabilityForCommand("FORCE_STOP")).toBe("STOP");
    expect(capabilityForCommand("UPDATE_CONFIG")).toBe("CONFIG");
    expect(capabilityForCommand("SET_MODE")).toBe("CONFIG");
    expect(capabilityForCommand("CLOSE_POSITIONS")).toBe("CLOSE");
    expect(capabilityForCommand("CLOSE_PENDING_ORDERS")).toBe("CLOSE");
    expect(capabilityForCommand("CLOSE_ALL")).toBe("CLOSE");
    expect(capabilityForCommand("CLOSE_PROFITABLE")).toBe("CLOSE");
    expect(capabilityForCommand("CLOSE_LOSING")).toBe("CLOSE");
  });
});

describe("command payload validation", () => {
  it("forces the scope for scoped close commands", () => {
    expect(
      validateCommandPayload("CLOSE_POSITIONS", {
        scope: "BOTH",
        symbol: "EURUSD",
        magicNumber: 10001,
      }),
    ).toMatchObject({ scope: "POSITIONS", symbol: "EURUSD", magicNumber: 10001 });

    expect(
      validateCommandPayload("CLOSE_PENDING_ORDERS", {
        symbol: "EURUSD",
        magicNumber: 10001,
      }),
    ).toMatchObject({ scope: "PENDING" });

    expect(
      validateCommandPayload("CLOSE_PROFITABLE", {
        symbol: "EURUSD",
        magicNumber: 10001,
      }),
    ).toMatchObject({ scope: "POSITIONS" });
    expect(
      validateCommandPayload("CLOSE_LOSING", {
        symbol: "EURUSD",
        magicNumber: 10001,
      }),
    ).toMatchObject({ scope: "POSITIONS" });
  });

  it("only accepts AUTO or HALF_MANUAL for SET_MODE", () => {
    expect(validateCommandPayload("SET_MODE", { mode: "HALF_MANUAL" })).toEqual({
      mode: "HALF_MANUAL",
    });
    expect(() => validateCommandPayload("SET_MODE", { mode: "MANUAL" })).toThrow();
  });

  it("requires a close scope on CLOSE_ALL", () => {
    expect(() =>
      closeCommandPayloadSchema.parse({ symbol: "EURUSD", magicNumber: 1 }),
    ).toThrow();
  });

  it("rejects extra fields on close payloads", () => {
    expect(() =>
      closeCommandPayloadSchema.parse({
        scope: "BOTH",
        symbol: "EURUSD",
        magicNumber: 1,
        comment: "ok",
        injected: true,
      }),
    ).toThrow();
  });

  it("returns an empty payload for lifecycle commands", () => {
    expect(validateCommandPayload("START", { unexpected: true })).toEqual({});
    expect(validateCommandPayload("STOP", {})).toEqual({});
  });

  it("validates runtime configuration for UPDATE_CONFIG", () => {
    const payload = validateCommandPayload("UPDATE_CONFIG", {
      configVersion: 3,
      config: { ...DEFAULT_RUNTIME_CONFIG, riskPercent: 2 },
    });
    expect(payload).toMatchObject({ configVersion: 3, config: { riskPercent: 2 } });
    expect(() =>
      validateCommandPayload("UPDATE_CONFIG", {
        configVersion: 0,
        config: DEFAULT_RUNTIME_CONFIG,
      }),
    ).toThrow();
    expect(() =>
      validateCommandPayload("UPDATE_CONFIG", {
        configVersion: 1,
        config: { ...DEFAULT_RUNTIME_CONFIG, riskPercent: 99 },
      }),
    ).toThrow();
  });
});

describe("runtimeConfigSchema", () => {
  it("applies documented defaults", () => {
    expect(DEFAULT_RUNTIME_CONFIG).toMatchObject({
      maxOpenPositions: 3,
      riskPercent: 1,
      maxSpreadPoints: 30,
      dailyLossLimitPercent: 5,
      tradeStartHour: 0,
      tradeEndHour: 23,
      closeOnEquityStop: false,
    });
  });

  it("rejects unknown keys instead of silently dropping them", () => {
    expect(() => runtimeConfigSchema.parse({ unknownSetting: true })).toThrow();
  });
});

describe("commandMessageSchema", () => {
  it("accepts a well-formed command", () => {
    expect(commandMessageSchema.parse(baseCommand).commandId).toBe("cmd_1");
  });

  it("rejects missing identity and malformed timestamps", () => {
    expect(() => commandMessageSchema.parse({ ...baseCommand, vpsId: "" })).toThrow();
    expect(() =>
      commandMessageSchema.parse({ ...baseCommand, createdAt: "yesterday" }),
    ).toThrow();
    expect(() =>
      commandMessageSchema.parse({ ...baseCommand, payload: undefined }),
    ).toThrow();
  });
});

describe("commandResultPayloadSchema", () => {
  it("carries close verification counts", () => {
    const result = commandResultPayloadSchema.parse({
      commandId: "cmd_1",
      status: "COMPLETED",
      executedAt: "2026-12-09T12:00:10.000Z",
      detail: { remaining: 0 },
      remainingPositions: 0,
      remainingPendingOrders: 0,
    });
    expect(result.remainingPositions).toBe(0);
  });

  it("rejects negative remaining counts", () => {
    expect(() =>
      commandResultPayloadSchema.parse({
        commandId: "cmd_1",
        status: "COMPLETED",
        executedAt: "2026-12-09T12:00:10.000Z",
        remainingPositions: -1,
      }),
    ).toThrow();
  });
});

describe("agentEventSchema", () => {
  it("accepts a heartbeat envelope", () => {
    const event = agentEventSchema.parse({
      eventId: "evt_12345678",
      eventType: "AGENT_HEARTBEAT",
      timestamp: "2026-12-09T12:00:00.000Z",
      schemaVersion: 1,
      sourceId: "agent_1",
      payload: {
        version: "1.0.0",
        os: "Windows Server 2022",
        hostname: "win-lon-01",
        uptimeSeconds: 120,
        cpuPercent: 10,
        memoryPercent: 20,
      },
    });
    expect(event.eventType).toBe("AGENT_HEARTBEAT");
  });

  it("rejects unknown event types and protocol versions", () => {
    const base = {
      eventId: "evt_12345678",
      timestamp: "2026-12-09T12:00:00.000Z",
      schemaVersion: 1,
      sourceId: "agent_1",
      payload: {},
    };
    expect(() => agentEventSchema.parse({ ...base, eventType: "SHELL_EXEC" })).toThrow();
    expect(() => agentEventSchema.parse({ ...base, eventType: "AGENT_HEARTBEAT" })).toThrow();
    expect(() =>
      agentEventSchema.parse({ ...base, eventType: "AGENT_HEARTBEAT", schemaVersion: 2 }),
    ).toThrow();
  });
});
