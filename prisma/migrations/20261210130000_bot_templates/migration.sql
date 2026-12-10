-- Bot templates (reusable blueprints copied into new bots) and the saved
-- broker/server catalog used for dropdown choices in the create forms.
CREATE TABLE "BotTemplate" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "strategy" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "magicNumber" INTEGER NOT NULL,
    "tradingMode" "TradingMode" NOT NULL DEFAULT 'AUTO',
    "broker" TEXT,
    "server" TEXT,
    "currency" TEXT,
    "notes" TEXT,
    "config" JSONB,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BotTemplate_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BrokerServer" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "broker" TEXT NOT NULL,
    "server" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BrokerServer_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Bot" ADD COLUMN "templateId" TEXT;

CREATE UNIQUE INDEX "BotTemplate_teamId_name_key" ON "BotTemplate"("teamId", "name");
CREATE INDEX "BotTemplate_teamId_idx" ON "BotTemplate"("teamId");
CREATE UNIQUE INDEX "BrokerServer_teamId_broker_server_key" ON "BrokerServer"("teamId", "broker", "server");
CREATE INDEX "BrokerServer_teamId_idx" ON "BrokerServer"("teamId");
CREATE INDEX "Bot_templateId_idx" ON "Bot"("templateId");

ALTER TABLE "BotTemplate" ADD CONSTRAINT "BotTemplate_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BotTemplate" ADD CONSTRAINT "BotTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "BrokerServer" ADD CONSTRAINT "BrokerServer_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Bot" ADD CONSTRAINT "Bot_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "BotTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;
