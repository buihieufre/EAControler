import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createBotCommand } from "@/modules/commands/service";
import { createFixture, ctxFor, destroyFixture, grant, type Fixture } from "./helpers";

describe("command creation", () => {
  let fixture: Fixture;

  beforeAll(async () => {
    fixture = await createFixture();
    await grant(fixture, fixture.operatorId, ["START", "STOP", "CLOSE", "CONFIG"]);
    await grant(fixture, fixture.viewerId, ["MONITOR"]);
    // Commands are only accepted while the EA heartbeat is fresh.
    await prisma.botInstance.create({
      data: {
        botId: fixture.botId,
        accountId: fixture.accountId,
        terminalId: fixture.terminalId,
        eaInstanceId: `integration-${fixture.botId}`,
        status: "STOPPED",
        symbol: "EURUSD",
        magicNumber: 20001,
        lastHeartbeatAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    await prisma.outboxEvent.deleteMany({ where: { topic: "COMMAND_DISPATCH" } });
    await destroyFixture(fixture);
  });

  it("writes the command and outbox row atomically without advancing desired state", async () => {
    const ctx = await ctxFor(fixture, fixture.operatorId, "USER");
    const result = await createBotCommand(ctx, fixture.botId, {
      type: "START",
      idempotencyKey: "integration-start-1",
    });

    expect(result.duplicate).toBe(false);
    expect(result.command.state).toBe("PENDING");
    expect(result.command.expiresAt).not.toBeNull();

    const bot = await prisma.bot.findUniqueOrThrow({ where: { id: fixture.botId } });
    expect(bot.desiredState).toBe("STOPPED");

    const outbox = await prisma.outboxEvent.count({
      where: { topic: "COMMAND_DISPATCH", payload: { path: ["commandId"], equals: result.command.id } },
    });
    expect(outbox).toBe(1);

    const audit = await prisma.auditLog.count({
      where: {
        teamId: fixture.teamId,
        action: "command.create",
        resourceId: result.command.id,
      },
    });
    expect(audit).toBe(1);
  });

  it("returns the original command for a repeated idempotency key", async () => {
    const ctx = await ctxFor(fixture, fixture.operatorId, "USER");
    const first = await createBotCommand(ctx, fixture.botId, {
      type: "STOP",
      idempotencyKey: "integration-stop-duplicate",
    });
    const second = await createBotCommand(ctx, fixture.botId, {
      type: "STOP",
      idempotencyKey: "integration-stop-duplicate",
    });

    expect(second.duplicate).toBe(true);
    expect(second.command.id).toBe(first.command.id);
    const count = await prisma.command.count({
      where: { teamId: fixture.teamId, idempotencyKey: "integration-stop-duplicate" },
    });
    expect(count).toBe(1);
  });

  it("rejects reusing an idempotency key for a different command", async () => {
    const ctx = await ctxFor(fixture, fixture.operatorId, "USER");
    await createBotCommand(ctx, fixture.botId, {
      type: "START",
      idempotencyKey: "integration-key-reuse",
    });
    await expect(
      createBotCommand(ctx, fixture.botId, {
        type: "STOP",
        idempotencyKey: "integration-key-reuse",
      }),
    ).rejects.toMatchObject({ status: 409, code: "CONFLICT" });
  });

  it("scopes close payloads to the bot symbol and magic number", async () => {
    const ctx = await ctxFor(fixture, fixture.operatorId, "USER");
    const result = await createBotCommand(ctx, fixture.botId, {
      type: "CLOSE_ALL",
      closeScope: "BOTH",
      idempotencyKey: "integration-close-1",
    });
    expect(result.command.payload).toMatchObject({
      scope: "BOTH",
      symbol: "EURUSD",
      magicNumber: 20001,
    });
  });

  it("scopes profit-filtered closes to positions", async () => {
    const ctx = await ctxFor(fixture, fixture.operatorId, "USER");
    const profitable = await createBotCommand(ctx, fixture.botId, {
      type: "CLOSE_PROFITABLE",
      idempotencyKey: "integration-close-profitable",
    });
    expect(profitable.command.payload).toMatchObject({
      scope: "POSITIONS",
      symbol: "EURUSD",
      magicNumber: 20001,
    });

    const losing = await createBotCommand(ctx, fixture.botId, {
      type: "CLOSE_LOSING",
      idempotencyKey: "integration-close-losing",
    });
    expect(losing.command.payload).toMatchObject({ scope: "POSITIONS" });
  });

  it("queues a mode switch as a SET_MODE command", async () => {
    const admin = await ctxFor(fixture, fixture.adminId, "ADMIN");
    const result = await createBotCommand(admin, fixture.botId, {
      type: "SET_MODE",
      mode: "HALF_MANUAL",
      idempotencyKey: "integration-mode-1",
    });
    expect(result.command.type).toBe("SET_MODE");
    expect(result.command.payload).toEqual({ mode: "HALF_MANUAL" });
  });

  it("rejects commands while the EA heartbeat is stale and creates nothing", async () => {
    await prisma.botInstance.updateMany({
      where: { botId: fixture.botId },
      data: { status: "OFFLINE", lastHeartbeatAt: new Date(Date.now() - 60_000) },
    });
    const before = await prisma.command.count({ where: { teamId: fixture.teamId } });

    const ctx = await ctxFor(fixture, fixture.operatorId, "USER");
    await expect(
      createBotCommand(ctx, fixture.botId, {
        type: "START",
        idempotencyKey: "integration-offline-start",
      }),
    ).rejects.toMatchObject({ status: 409, code: "CONFLICT" });

    expect(await prisma.command.count({ where: { teamId: fixture.teamId } })).toBe(before);
  });

  it("denies commands when the capability is missing", async () => {
    const viewer = await ctxFor(fixture, fixture.viewerId, "VIEWER");
    await expect(
      createBotCommand(viewer, fixture.botId, {
        type: "START",
        idempotencyKey: "integration-viewer-start",
      }),
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("requires UPDATE_CONFIG to go through the configuration publisher", async () => {
    const ctx = await ctxFor(fixture, fixture.operatorId, "USER");
    await expect(
      createBotCommand(ctx, fixture.botId, { type: "UPDATE_CONFIG" }),
    ).rejects.toMatchObject({ status: 422, code: "VALIDATION_ERROR" });
  });

  it("does not allow commands against a bot in another team", async () => {
    const other = await createFixture();
    try {
      const ctx = await ctxFor(fixture, fixture.adminId, "ADMIN");
      await expect(
        createBotCommand(ctx, other.botId, { type: "START" }),
      ).rejects.toMatchObject({ status: 404 });
    } finally {
      await destroyFixture(other);
    }
  });
});
