import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { auditFromContext } from "@/lib/audit";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { requireAdmin } from "@/lib/scope";
import { iso } from "@/lib/serialize";
import { runtimeConfigSchema, type RuntimeConfig } from "@mt5/protocol";
import type {
  CreateBotTemplateInput,
  UpdateBotTemplateInput,
} from "@mt5/validation";
import { Prisma, type BotTemplate } from "@prisma/client";

type DbClient = Prisma.TransactionClient | typeof prisma;

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function parseTemplateConfig(value: unknown): RuntimeConfig | null {
  if (value === null || value === undefined) return null;
  const parsed = runtimeConfigSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function requireValidConfig(value: unknown): RuntimeConfig | null {
  if (value === null || value === undefined) return null;
  const parsed = runtimeConfigSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError("Cấu hình runtime không hợp lệ", parsed.error.issues);
  }
  return parsed.data;
}

/**
 * Saves a broker/server pair into the team catalog so it can be picked from
 * a dropdown next time. No-op when either side is missing — the pair only
 * becomes a choice once both halves are known.
 */
export async function upsertBrokerServer(
  db: DbClient,
  teamId: string,
  broker: string | null | undefined,
  server: string | null | undefined,
): Promise<void> {
  const cleanBroker = clean(broker);
  const cleanServer = clean(server);
  if (!cleanBroker || !cleanServer || cleanBroker === "Unknown") return;
  await db.brokerServer.upsert({
    where: {
      teamId_broker_server: { teamId, broker: cleanBroker, server: cleanServer },
    },
    create: { teamId, broker: cleanBroker, server: cleanServer },
    update: {},
  });
}

function toTemplateDto(template: BotTemplate & { _count?: { bots: number } }) {
  return {
    id: template.id,
    name: template.name,
    strategy: template.strategy,
    symbol: template.symbol,
    magicNumber: template.magicNumber,
    tradingMode: template.tradingMode,
    broker: template.broker,
    server: template.server,
    currency: template.currency,
    notes: template.notes,
    config: parseTemplateConfig(template.config),
    botCount: template._count?.bots ?? 0,
    createdAt: iso(template.createdAt),
    updatedAt: iso(template.updatedAt),
  };
}

export async function listBotTemplates(ctx: AuthContext) {
  requireAdmin(ctx);
  const templates = await prisma.botTemplate.findMany({
    where: { teamId: ctx.team.id },
    include: { _count: { select: { bots: true } } },
    orderBy: { name: "asc" },
  });
  return { total: templates.length, items: templates.map(toTemplateDto) };
}

export async function createBotTemplate(ctx: AuthContext, input: CreateBotTemplateInput) {
  requireAdmin(ctx);
  const config = requireValidConfig(input.config);
  const existing = await prisma.botTemplate.findFirst({
    where: { teamId: ctx.team.id, name: input.name },
    select: { id: true },
  });
  if (existing) throw new ConflictError("Đã tồn tại mẫu bot với tên này");

  const template = await prisma.$transaction(async (tx) => {
    const created = await tx.botTemplate.create({
      data: {
        teamId: ctx.team.id,
        name: input.name,
        strategy: input.strategy,
        symbol: input.symbol,
        magicNumber: input.magicNumber,
        tradingMode: input.tradingMode ?? "AUTO",
        broker: clean(input.broker),
        server: clean(input.server),
        currency: clean(input.currency)?.toUpperCase() ?? null,
        notes: clean(input.notes),
        config: config ?? undefined,
        createdById: ctx.user.id,
      },
      include: { _count: { select: { bots: true } } },
    });
    await upsertBrokerServer(tx, ctx.team.id, created.broker, created.server);
    return created;
  });

  await auditFromContext(ctx, "botTemplate.create", "botTemplate", template.id, {
    name: template.name,
    symbol: template.symbol,
    magicNumber: template.magicNumber,
  });
  return toTemplateDto(template);
}

export async function updateBotTemplate(
  ctx: AuthContext,
  templateId: string,
  input: UpdateBotTemplateInput,
) {
  requireAdmin(ctx);
  const existing = await prisma.botTemplate.findFirst({
    where: { id: templateId, teamId: ctx.team.id },
  });
  if (!existing) throw new NotFoundError("Không tìm thấy mẫu bot");

  if (input.name && input.name !== existing.name) {
    const duplicate = await prisma.botTemplate.findFirst({
      where: { teamId: ctx.team.id, name: input.name, id: { not: templateId } },
      select: { id: true },
    });
    if (duplicate) throw new ConflictError("Đã tồn tại mẫu bot với tên này");
  }

  const configProvided = input.config !== undefined;
  const parsedConfig = configProvided ? requireValidConfig(input.config) : undefined;

  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.botTemplate.update({
      where: { id: templateId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.strategy !== undefined ? { strategy: input.strategy } : {}),
        ...(input.symbol !== undefined ? { symbol: input.symbol } : {}),
        ...(input.magicNumber !== undefined ? { magicNumber: input.magicNumber } : {}),
        ...(input.tradingMode !== undefined ? { tradingMode: input.tradingMode } : {}),
        ...(input.broker !== undefined ? { broker: clean(input.broker) } : {}),
        ...(input.server !== undefined ? { server: clean(input.server) } : {}),
        ...(input.currency !== undefined
          ? { currency: clean(input.currency)?.toUpperCase() ?? null }
          : {}),
        ...(input.notes !== undefined ? { notes: clean(input.notes) } : {}),
        ...(configProvided ? { config: parsedConfig ?? Prisma.JsonNull } : {}),
      },
      include: { _count: { select: { bots: true } } },
    });
    await upsertBrokerServer(tx, ctx.team.id, row.broker, row.server);
    return row;
  });

  await auditFromContext(ctx, "botTemplate.update", "botTemplate", templateId, {
    fields: Object.keys(input),
  });
  return toTemplateDto(updated);
}

export async function deleteBotTemplate(ctx: AuthContext, templateId: string) {
  requireAdmin(ctx);
  const existing = await prisma.botTemplate.findFirst({
    where: { id: templateId, teamId: ctx.team.id },
    select: { id: true, name: true },
  });
  if (!existing) throw new NotFoundError("Không tìm thấy mẫu bot");
  // Bots keep working (templateId is set to null by the FK), they only lose
  // the link back to the template they were created from.
  await prisma.botTemplate.delete({ where: { id: templateId } });
  await auditFromContext(ctx, "botTemplate.delete", "botTemplate", templateId, {
    name: existing.name,
  });
  return { id: templateId };
}

/**
 * Broker/server choices for the dropdowns: the saved catalog plus every
 * distinct pair already present on trading accounts and templates, so pairs
 * created before the catalog existed still show up.
 */
export async function listBrokerServers(ctx: AuthContext) {
  requireAdmin(ctx);
  const [catalog, accounts, templates] = await Promise.all([
    prisma.brokerServer.findMany({
      where: { teamId: ctx.team.id },
      select: { broker: true, server: true },
    }),
    prisma.tradingAccount.findMany({
      where: { teamId: ctx.team.id, deletedAt: null },
      select: { broker: true, server: true },
      distinct: ["broker", "server"],
    }),
    prisma.botTemplate.findMany({
      where: { teamId: ctx.team.id, broker: { not: null }, server: { not: null } },
      select: { broker: true, server: true },
      distinct: ["broker", "server"],
    }),
  ]);

  const seen = new Map<string, { broker: string; server: string }>();
  for (const pair of [...catalog, ...accounts, ...templates]) {
    const broker = clean(pair.broker);
    const server = clean(pair.server);
    if (!broker || !server || broker === "Unknown") continue;
    seen.set(`${broker} ${server}`, { broker, server });
  }
  const items = Array.from(seen.values()).sort((a, b) =>
    a.broker === b.broker ? a.server.localeCompare(b.server) : a.broker.localeCompare(b.broker),
  );
  return { total: items.length, items };
}
