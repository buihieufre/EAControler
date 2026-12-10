-- Trading mode per bot (AUTO loops cycles, HALF_MANUAL runs one cycle per START).
CREATE TYPE "TradingMode" AS ENUM ('AUTO', 'HALF_MANUAL');

ALTER TABLE "Bot" ADD COLUMN "tradingMode" "TradingMode" NOT NULL DEFAULT 'AUTO';

-- Immediate stop with liquidation, split close helpers, and mode switching.
ALTER TYPE "CommandType" ADD VALUE 'FORCE_STOP';
ALTER TYPE "CommandType" ADD VALUE 'CLOSE_PROFITABLE';
ALTER TYPE "CommandType" ADD VALUE 'CLOSE_LOSING';
ALTER TYPE "CommandType" ADD VALUE 'SET_MODE';
