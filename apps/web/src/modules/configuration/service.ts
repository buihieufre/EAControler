import { prisma } from "@/lib/prisma";
import type { AuthContext } from "@/lib/auth";
import { auditFromContext } from "@/lib/audit";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { requireBotAccess } from "@/lib/scope";
import { iso } from "@/lib/serialize";
import { runtimeConfigSchema, type RuntimeConfig } from "@mt5/protocol";
import type { ConfigurationDraftInput, PublishConfigurationInput, RollbackConfigurationInput } from "@mt5/validation";
import {
  commandInclude,
  insertUpdateConfigCommand,
  toCommandDto,
} from "@/modules/commands/service";

function parseConfig(value: unknown): RuntimeConfig {
  const result = runtimeConfigSchema.safeParse(value);
  if (!result.success) {
    throw new ValidationError("Cấu hình runtime không hợp lệ", result.error.issues);
  }
  return result.data;
}

export async function getBotConfiguration(ctx: AuthContext, botId: string) {
  const { bot } = await requireBotAccess(ctx, botId, "MONITOR");
  const configuration = await prisma.botConfiguration.findUnique({
    where: { botId },
    include: {
      versions: {
        orderBy: { version: "desc" },
        take: 50,
        include: { createdBy: { select: { id: true, name: true } } },
      },
    },
  });

  const versions = configuration?.versions ?? [];
  const published = versions.find((version) => version.publishedAt !== null) ?? null;
  const latestDraft = versions.find((version) => version.publishedAt === null) ?? null;

  return {
    botId: bot.id,
    runtimeConfigVersion: bot.runtimeConfigVersion,
    published: published
      ? {
          version: published.version,
          config: parseConfig(published.config),
          publishedAt: iso(published.publishedAt),
          createdBy: published.createdBy?.name ?? null,
          changeNote: published.changeNote,
        }
      : null,
    latestDraft: latestDraft
      ? {
          version: latestDraft.version,
          config: parseConfig(latestDraft.config),
          createdAt: iso(latestDraft.createdAt),
          createdBy: latestDraft.createdBy?.name ?? null,
          changeNote: latestDraft.changeNote,
        }
      : null,
    versions: versions.map((version) => ({
      version: version.version,
      config: version.config,
      changeNote: version.changeNote,
      createdBy: version.createdBy?.name ?? null,
      createdAt: iso(version.createdAt),
      publishedAt: iso(version.publishedAt),
      isPublished: version.publishedAt !== null,
    })),
  };
}

async function botDeliveryTarget(ctx: AuthContext, botId: string) {
  const { bot } = await requireBotAccess(ctx, botId, "CONFIG");
  const terminal = await prisma.terminal.findFirst({
    where: { id: bot.terminalId, teamId: ctx.team.id },
    select: { id: true, vpsId: true },
  });
  if (!terminal) throw new NotFoundError("Không tìm thấy terminal của bot");
  const instance = await prisma.botInstance.findFirst({
    where: { botId: bot.id, terminalId: bot.terminalId },
    orderBy: [{ lastHeartbeatAt: "desc" }, { connectedAt: "desc" }],
    select: { id: true },
  });
  return { bot, terminal, instance };
}

async function loadCommandWithRelations(commandId: string) {
  return prisma.command.findUniqueOrThrow({
    where: { id: commandId },
    include: commandInclude,
  });
}

export async function saveConfigurationDraft(
  ctx: AuthContext,
  botId: string,
  input: ConfigurationDraftInput,
) {
  const { bot } = await requireBotAccess(ctx, botId, "CONFIG");
  const config = parseConfig(input.config);

  try {
    const version = await prisma.$transaction(async (tx) => {
      const configuration = await tx.botConfiguration.upsert({
        where: { botId: bot.id },
        create: { botId: bot.id, currentVersion: 0 },
        update: {},
      });
      const latest = await tx.botConfigurationVersion.findFirst({
        where: { botId: bot.id },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      const nextVersion = (latest?.version ?? 0) + 1;
      const created = await tx.botConfigurationVersion.create({
        data: {
          teamId: ctx.team.id,
          botId: bot.id,
          configurationId: configuration.id,
          version: nextVersion,
          config,
          changeNote: input.changeNote ?? null,
          createdById: ctx.user.id,
          publishedAt: null,
        },
      });
      await tx.botConfiguration.update({
        where: { id: configuration.id },
        data: { currentVersion: nextVersion },
      });
      return created;
    });

    await auditFromContext(ctx, "config.draft", "bot", bot.id, { version: version.version });
    return { version: version.version, publishedAt: null as string | null };
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError("Xung đột phiên bản cấu hình. Tải lại và thử lần nữa.");
    }
    throw error;
  }
}

export async function publishConfiguration(
  ctx: AuthContext,
  botId: string,
  input: PublishConfigurationInput,
) {
  const { bot, terminal, instance } = await botDeliveryTarget(ctx, botId);
  const version = await prisma.botConfigurationVersion.findUnique({
    where: { botId_version: { botId: bot.id, version: input.version } },
  });
  if (!version) throw new NotFoundError("Không tìm thấy phiên bản cấu hình");
  if (version.publishedAt) throw new ConflictError("Phiên bản này đã được publish");
  const config = parseConfig(version.config);

  const commandId = await prisma.$transaction(async (tx) => {
    const now = new Date();
    await tx.botConfigurationVersion.update({
      where: { id: version.id },
      data: { publishedAt: now },
    });
    await tx.bot.update({
      where: { id: bot.id },
      data: { runtimeConfigVersion: version.version },
    });
    await tx.botConfiguration.update({
      where: { botId: bot.id },
      data: { currentVersion: Math.max(version.version, (await currentVersionNumber(tx, bot.id))) },
    });
    const command = await insertUpdateConfigCommand(tx, {
      ctx,
      bot,
      terminalVpsId: terminal.vpsId,
      botInstanceId: instance?.id ?? null,
      configVersion: version.version,
      config,
    });
    return command.id;
  });

  await auditFromContext(ctx, "config.publish", "bot", bot.id, {
    version: version.version,
    commandId,
  });

  const command = await loadCommandWithRelations(commandId);
  return {
    version: version.version,
    command: toCommandDto(command),
    note: "Đã publish. EA chỉ đồng bộ sau khi báo cáo đúng phiên bản này.",
  };
}

export async function rollbackConfiguration(
  ctx: AuthContext,
  botId: string,
  input: RollbackConfigurationInput,
) {
  const { bot, terminal, instance } = await botDeliveryTarget(ctx, botId);
  const source = await prisma.botConfigurationVersion.findUnique({
    where: { botId_version: { botId: bot.id, version: input.version } },
  });
  if (!source) throw new NotFoundError("Không tìm thấy phiên bản cấu hình");
  const config = parseConfig(source.config);

  let newVersionNumber = 0;
  let commandId = "";
  try {
    await prisma.$transaction(async (tx) => {
      const configuration = await tx.botConfiguration.upsert({
        where: { botId: bot.id },
        create: { botId: bot.id, currentVersion: 0 },
        update: {},
      });
      const latest = await tx.botConfigurationVersion.findFirst({
        where: { botId: bot.id },
        orderBy: { version: "desc" },
        select: { version: true },
      });
      newVersionNumber = (latest?.version ?? 0) + 1;
      const created = await tx.botConfigurationVersion.create({
        data: {
          teamId: ctx.team.id,
          botId: bot.id,
          configurationId: configuration.id,
          version: newVersionNumber,
          config,
          changeNote: input.changeNote ?? `Rollback to version ${source.version}`,
          createdById: ctx.user.id,
          publishedAt: new Date(),
        },
      });
      await tx.bot.update({
        where: { id: bot.id },
        data: { runtimeConfigVersion: newVersionNumber },
      });
      await tx.botConfiguration.update({
        where: { id: configuration.id },
        data: { currentVersion: newVersionNumber },
      });
      const command = await insertUpdateConfigCommand(tx, {
        ctx,
        bot,
        terminalVpsId: terminal.vpsId,
        botInstanceId: instance?.id ?? null,
        configVersion: created.version,
        config,
      });
      commandId = command.id;
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError("Xung đột phiên bản cấu hình. Tải lại và thử lần nữa.");
    }
    throw error;
  }

  await auditFromContext(ctx, "config.rollback", "bot", bot.id, {
    sourceVersion: source.version,
    newVersion: newVersionNumber,
    commandId,
  });

  const command = await loadCommandWithRelations(commandId);
  return {
    version: newVersionNumber,
    rolledBackFrom: source.version,
    command: toCommandDto(command),
  };
}

async function currentVersionNumber(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  botId: string,
): Promise<number> {
  const row = await tx.botConfiguration.findUnique({ where: { botId } });
  return row?.currentVersion ?? 0;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2002"
  );
}
