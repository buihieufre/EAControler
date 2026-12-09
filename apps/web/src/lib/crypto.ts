import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { getEnv } from "./env";

const BCRYPT_ROUNDS = 12;

/** Used to equalize timing when an email does not exist. */
export const DUMMY_PASSWORD_HASH =
  "$2b$12$.N2k3mm5kh0hnShQuvsm2OTDJi88wTh3Cb1DewIJulO.nz6YrKJPS";

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

/** HMAC keeps high-entropy secrets (session/agent tokens) out of plaintext at rest. */
export function hashSecret(value: string): string {
  return createHmac("sha256", getEnv().AUTH_SECRET).update(value).digest("hex");
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function hashPasswordSync(password: string): string {
  return bcrypt.hashSync(password, BCRYPT_ROUNDS);
}
