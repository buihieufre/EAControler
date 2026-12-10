import { describe, expect, it } from "vitest";
import {
  createBotSchema,
  createBotTemplateSchema,
  createCommandSchema,
  createUserSchema,
  teamSettingsSchema,
  updateBotSchema,
  updateBotTemplateSchema,
  updatePermissionsSchema,
  tradeQuerySchema,
} from "./index.js";

describe("createBotSchema", () => {
  const valid = {
    name: "EURUSD breakout",
    strategy: "London open",
    symbol: "EURUSD",
    magicNumber: 10001,
    terminalId: "terminal_1",
    accountLogin: "51234567",
    accountServer: "Broker-Live01",
  };

  it("accepts a valid bot definition", () => {
    expect(createBotSchema.parse(valid)).toMatchObject(valid);
  });

  it("rejects non-numeric account logins", () => {
    expect(() => createBotSchema.parse({ ...valid, accountLogin: "51ABC" })).toThrow();
  });

  it("rejects invalid symbols and magic numbers", () => {
    expect(() => createBotSchema.parse({ ...valid, symbol: "EUR USD" })).toThrow();
    expect(() => createBotSchema.parse({ ...valid, magicNumber: 0 })).toThrow();
    expect(() => createBotSchema.parse({ ...valid, magicNumber: 1.5 })).toThrow();
  });

  it("accepts pre-creating a terminal by VPS + terminal key", () => {
    const { terminalId: _ignored, ...withoutTerminal } = valid;
    expect(
      createBotSchema.parse({
        ...withoutTerminal,
        vpsId: "vps_1",
        terminalKey: "mt5-main",
        terminalPath: "C:\\MT5\\terminal64.exe",
      }),
    ).toMatchObject({ vpsId: "vps_1", terminalKey: "mt5-main" });
  });

  it("requires exactly one terminal assignment", () => {
    const { terminalId: _ignored, ...withoutTerminal } = valid;
    expect(() => createBotSchema.parse(withoutTerminal)).toThrow();
    expect(() => createBotSchema.parse({ ...valid, vpsId: "vps_1", terminalKey: "mt5-main" })).toThrow();
    expect(() =>
      createBotSchema.parse({ ...valid, terminalPath: "C:\\MT5\\terminal64.exe" }),
    ).toThrow();
  });

  it("allows editing the symbol with the same rules as creation", () => {
    expect(updateBotSchema.parse({ symbol: "XAUUSD.c" })).toMatchObject({ symbol: "XAUUSD.c" });
    expect(() => updateBotSchema.parse({ symbol: "XAU USD" })).toThrow();
    expect(updateBotSchema.parse({ name: "Bot mới" })).toMatchObject({ name: "Bot mới" });
  });

  it("allows editing magic, account, mode and terminal key", () => {
    expect(
      updateBotSchema.parse({
        magicNumber: 990031,
        tradingMode: "HALF_MANUAL",
        accountLogin: "51234567",
        accountServer: "Broker-Live01",
        accountBroker: "Broker Ltd",
        accountCurrency: "usc",
        terminalId: "terminal_1",
        terminalKey: "mt5-main-2",
      }),
    ).toMatchObject({
      magicNumber: 990031,
      tradingMode: "HALF_MANUAL",
      accountLogin: "51234567",
      accountCurrency: "USC",
      terminalKey: "mt5-main-2",
    });
    expect(() => updateBotSchema.parse({ magicNumber: 0 })).toThrow();
    expect(() => updateBotSchema.parse({ accountLogin: "51ABC" })).toThrow();
    expect(() => updateBotSchema.parse({ terminalKey: "bad key!" })).toThrow();
    expect(() => updateBotSchema.parse({ tradingMode: "MANUAL" })).toThrow();
  });

  it("accepts an optional template and trading mode alongside a terminal", () => {
    expect(
      createBotSchema.parse({ ...valid, templateId: "template_1", tradingMode: "HALF_MANUAL" }),
    ).toMatchObject({ templateId: "template_1", tradingMode: "HALF_MANUAL" });
    expect(() => createBotSchema.parse({ ...valid, tradingMode: "MANUAL" })).toThrow();
  });
});

describe("bot template schemas", () => {
  const valid = {
    name: "Pincer XAUUSD",
    strategy: "STOP TWO SIDE",
    symbol: "XAUUSD.c",
    magicNumber: 990030,
    tradingMode: "AUTO" as const,
    broker: "EC Markets Ltd.",
    server: "ECMarketsLtd-MT5-Live06",
    currency: "USC",
  };

  it("accepts a valid template with an optional runtime config", () => {
    expect(createBotTemplateSchema.parse(valid)).toMatchObject(valid);
    expect(
      createBotTemplateSchema.parse({ ...valid, config: { riskPercent: 2 } }).config,
    ).toMatchObject({ riskPercent: 2 });
    expect(createBotTemplateSchema.parse({ ...valid, config: null }).config).toBeNull();
  });

  it("rejects invalid magic numbers and symbols", () => {
    expect(() => createBotTemplateSchema.parse({ ...valid, magicNumber: 0 })).toThrow();
    expect(() => createBotTemplateSchema.parse({ ...valid, symbol: "XAU USD" })).toThrow();
    expect(() => createBotTemplateSchema.parse({ ...valid, currency: "US" })).toThrow();
  });

  it("allows partial updates and clearing optional fields", () => {
    expect(updateBotTemplateSchema.parse({ magicNumber: 990031 })).toMatchObject({
      magicNumber: 990031,
    });
    expect(updateBotTemplateSchema.parse({ broker: null, config: null })).toMatchObject({
      broker: null,
      config: null,
    });
    expect(() => updateBotTemplateSchema.parse({ tradingMode: "MANUAL" })).toThrow();
  });
});

describe("createCommandSchema", () => {
  it("requires a scope for CLOSE_ALL", () => {
    expect(() => createCommandSchema.parse({ type: "CLOSE_ALL" })).toThrow();
    expect(createCommandSchema.parse({ type: "CLOSE_ALL", closeScope: "BOTH" })).toMatchObject({
      closeScope: "BOTH",
    });
  });

  it("rejects a scope on lifecycle commands", () => {
    expect(() => createCommandSchema.parse({ type: "START", closeScope: "BOTH" })).toThrow();
  });

  it("requires a valid mode for SET_MODE", () => {
    expect(() => createCommandSchema.parse({ type: "SET_MODE" })).toThrow();
    expect(() => createCommandSchema.parse({ type: "SET_MODE", mode: "MANUAL" })).toThrow();
    expect(createCommandSchema.parse({ type: "SET_MODE", mode: "HALF_MANUAL" })).toMatchObject({
      mode: "HALF_MANUAL",
    });
    expect(() => createCommandSchema.parse({ type: "STOP", mode: "AUTO" })).toThrow();
  });
});

describe("createUserSchema", () => {
  it("enforces a 12 character minimum password", () => {
    const base = { email: "user@example.com", name: "Test User" };
    expect(() => createUserSchema.parse({ ...base, password: "short", role: "USER" })).toThrow();
    expect(
      createUserSchema.parse({ ...base, password: "long-enough-password", role: "USER" }).role,
    ).toBe("USER");
  });

  it("defaults the role to viewer", () => {
    expect(
      createUserSchema.parse({
        email: "user@example.com",
        name: "Test User",
        password: "long-enough-password",
      }).role,
    ).toBe("VIEWER");
  });
});

describe("teamSettingsSchema", () => {
  const valid = {
    vpsOnlineThresholdSeconds: 30,
    vpsDelayedThresholdSeconds: 60,
    agentHeartbeatIntervalSeconds: 10,
    botHeartbeatIntervalSeconds: 10,
    telemetryRetentionDays: 7,
    agentLogRetentionDays: 30,
  };

  it("accepts sane thresholds", () => {
    expect(teamSettingsSchema.parse(valid)).toMatchObject(valid);
  });

  it("requires delayed to exceed online", () => {
    expect(() =>
      teamSettingsSchema.parse({ ...valid, vpsDelayedThresholdSeconds: 30 }),
    ).toThrow();
  });

  it("rejects negative or absurd retention", () => {
    expect(() => teamSettingsSchema.parse({ ...valid, telemetryRetentionDays: 0 })).toThrow();
    expect(() => teamSettingsSchema.parse({ ...valid, agentLogRetentionDays: 9999 })).toThrow();
  });
});

describe("updatePermissionsSchema", () => {
  it("rejects unknown capabilities", () => {
    expect(() =>
      updatePermissionsSchema.parse({
        permissions: [{ accountId: "a1", capabilities: ["SUPERUSER"] }],
      }),
    ).toThrow();
    expect(
      updatePermissionsSchema.parse({
        permissions: [{ accountId: "a1", capabilities: ["MONITOR", "CLOSE"] }],
      }).permissions[0]?.capabilities,
    ).toEqual(["MONITOR", "CLOSE"]);
  });
});

describe("tradeQuerySchema", () => {
  it("coerces pagination and rejects invalid dates", () => {
    expect(tradeQuerySchema.parse({ page: "2", pageSize: "50" })).toMatchObject({
      page: 2,
      pageSize: 50,
    });
    expect(() => tradeQuerySchema.parse({ from: "not-a-date" })).toThrow();
  });
});
