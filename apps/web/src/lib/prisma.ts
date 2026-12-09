import { PrismaClient } from "@prisma/client";
import { stripSurroundingQuotes } from "@mt5/config";

// Prisma reads DATABASE_URL straight from process.env. If the value was
// pasted into a hosting dashboard with surrounding quotes (as in .env
// files), the connection string is unparseable and every query fails —
// normalize it in place before the client is created.
if (process.env.DATABASE_URL) {
  process.env.DATABASE_URL = stripSurroundingQuotes(process.env.DATABASE_URL);
}

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
