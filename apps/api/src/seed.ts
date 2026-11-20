import { hash } from "@node-rs/argon2";
import pg from "pg";
import { z } from "zod";
import { newPassword } from "./password-policy.js";

const { DATABASE_URL, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD } =
  process.env;
const dpoName = process.env.DPO_NAME?.trim();
const dpoEmail = process.env.DPO_EMAIL?.trim();
const bootstrapPassword = newPassword.safeParse(BOOTSTRAP_ADMIN_PASSWORD);
if (!dpoName || !z.email().safeParse(dpoEmail).success)
  throw new Error("Provide DPO_NAME and a valid DPO_EMAIL");
if (!DATABASE_URL || !BOOTSTRAP_ADMIN_EMAIL || !bootstrapPassword.success) {
  throw new Error(
    "Provide DATABASE_URL, BOOTSTRAP_ADMIN_EMAIL, and an uncommon bootstrap password of 12 to 1024 characters",
  );
}
const database = new pg.Pool({ connectionString: DATABASE_URL });
try {
  await database.query(
    "INSERT INTO settings (id, clinic_name, dpo_name, dpo_email) VALUES (1, $1, $2, $3) ON CONFLICT (id) DO NOTHING",
    ["Clinic Inventory", dpoName, dpoEmail],
  );
  await database.query(
    "INSERT INTO users (full_name, email, password_hash, role, must_change_password) SELECT $1, $2, $3, 'ADMIN', true WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'ADMIN') ON CONFLICT (email) DO NOTHING",
    [
      "Clinic administrator",
      BOOTSTRAP_ADMIN_EMAIL.trim(),
      await hash(bootstrapPassword.data),
    ],
  );
} finally {
  await database.end();
}
