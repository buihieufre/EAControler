import path from "node:path";
import { config as loadEnv } from "dotenv";

loadEnv({ path: path.resolve(__dirname, "../../.env") });

if (!process.env.DATABASE_URL_TEST) {
  throw new Error("DATABASE_URL_TEST must be set for integration tests");
}

// Every integration test worker talks only to the disposable test database.
process.env.DATABASE_URL = process.env.DATABASE_URL_TEST;
process.env.NODE_ENV = "test";
