import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  getAccessScope,
  requireAccountAccess,
  requireAdmin,
  requireCapability,
  requireVpsAccess,
} from "@/lib/scope";
import { NotFoundError } from "@/lib/errors";
import { createFixture, ctxFor, destroyFixture, grant, unique, type Fixture } from "./helpers";

describe("account-scoped authorization", () => {
  let fixture: Fixture;
  let otherAccountId: string;

  beforeAll(async () => {
    fixture = await createFixture();
    await grant(fixture, fixture.operatorId, ["START", "STOP"]);
    await grant(fixture, fixture.viewerId, ["START", "CLOSE"]);
    const other = await prisma.tradingAccount.create({
      data: {
        teamId: fixture.teamId,
        login: unique("other").replace(/\D/g, "").slice(0, 8) || "99999999",
        broker: "Other",
        server: "Other-Live",
      },
    });
    otherAccountId = other.id;
  });

  afterAll(async () => {
    await destroyFixture(fixture);
  });

  it("lets an admin read every account in the team", async () => {
    const ctx = await ctxFor(fixture, fixture.adminId, "ADMIN");
    const access = await requireAccountAccess(ctx, otherAccountId);
    expect(access.capabilities).toHaveLength(6);
    const scope = await getAccessScope(ctx);
    expect(scope.accountIds).toContain(otherAccountId);
    expect(() => requireAdmin(ctx)).not.toThrow();
  });

  it("returns 404 (not 403) for an account the user has no permission on", async () => {
    const ctx = await ctxFor(fixture, fixture.operatorId, "USER");
    await expect(requireAccountAccess(ctx, otherAccountId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(requireAccountAccess(ctx, otherAccountId)).rejects.toMatchObject({ status: 404 });
  });

  it("enforces specific capabilities on a granted account", async () => {
    const ctx = await ctxFor(fixture, fixture.operatorId, "USER");
    const access = await requireAccountAccess(ctx, fixture.accountId);
    expect(access.capabilities).toEqual(["MONITOR", "START", "STOP"]);
    await expect(requireCapability(ctx, fixture.accountId, "START")).resolves.toBeTruthy();
    await expect(requireCapability(ctx, fixture.accountId, "CLOSE")).rejects.toMatchObject({
      status: 403,
    });
  });

  it("caps a viewer to monitoring even when control capabilities are stored", async () => {
    const ctx = await ctxFor(fixture, fixture.viewerId, "VIEWER");
    const access = await requireAccountAccess(ctx, fixture.accountId);
    expect(access.capabilities).toEqual(["MONITOR"]);
    await expect(requireCapability(ctx, fixture.accountId, "CLOSE")).rejects.toMatchObject({
      status: 403,
    });
  });

  it("denies team administration to non-admins", async () => {
    const ctx = await ctxFor(fixture, fixture.operatorId, "USER");
    expect(() => requireAdmin(ctx)).toThrowError(/Administrator/);
  });

  it("derives VPS visibility from account permissions", async () => {
    const operator = await ctxFor(fixture, fixture.operatorId, "USER");
    const vps = await requireVpsAccess(operator, fixture.vpsId);
    expect(vps.id).toBe(fixture.vpsId);

    const outsider = await prisma.user.create({
      data: { email: `${unique("outsider")}@example.test`, name: "Outsider", passwordHash: "x" },
    });
    await prisma.teamMembership.create({
      data: { teamId: fixture.teamId, userId: outsider.id, role: "USER" },
    });
    const outsiderCtx = await ctxFor(fixture, outsider.id, "USER");
    await expect(requireVpsAccess(outsiderCtx, fixture.vpsId)).rejects.toMatchObject({
      status: 404,
    });
    await prisma.user.delete({ where: { id: outsider.id } });
  });

  it("keeps account scopes separate across teams", async () => {
    const otherFixture = await createFixture();
    try {
      const ctx = await ctxFor(fixture, fixture.adminId, "ADMIN");
      await expect(requireAccountAccess(ctx, otherFixture.accountId)).rejects.toMatchObject({
        status: 404,
      });
    } finally {
      await destroyFixture(otherFixture);
    }
  });
});
