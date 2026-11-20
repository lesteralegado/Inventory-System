import { z } from "zod";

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
    (password) => !commonPasswords.has(password.trim().toLowerCase()),
    "Choose a less common password",
  );
