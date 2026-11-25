import { createHash } from "node:crypto";
import { hash, type Algorithm, type Version } from "@node-rs/argon2";
import { z } from "zod";
import { commonPasswordDigests } from "./common-password-digests.js";

const commonPasswords = new Set([
  "123456789012",
  "123456789012345",
  "12345678901234567890",
  "111111111111",
  "000000000000",
  "qwertyuiopasdf",
  "qwertyuiop123",
  "qwerty123456",
  "password1234",
  "password12345",
  "password123!",
  "passwordpassword",
  "administrator",
  "admin123456789",
  "changeme1234",
]);

export const newPassword = z
  .string()
  .min(12)
  .max(1024)
  .refine(
    (password) => password.trim().length >= 12,
    "Use at least 12 characters excluding leading and trailing spaces",
  )
  .refine((password) => {
    const normalized = password.trim().toLowerCase();
    const digest = createHash("sha256").update(normalized).digest("hex");
    return (
      !commonPasswords.has(normalized) && !commonPasswordDigests.has(digest)
    );
  }, "Choose a less common password");

export function hashPassword(password: string) {
  const argon2id: Algorithm.Argon2id = 2;
  const version19: Version.V0x13 = 1;
  return hash(password, {
    algorithm: argon2id,
    version: version19,
    memoryCost: 19 * 1024,
    timeCost: 2,
    parallelism: 1,
    outputLen: 32,
  });
}
