import { hash } from "@node-rs/argon2";
import pg from "pg";

const { DATABASE_URL, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD } =
  process.env;
if (
  !DATABASE_URL ||
  !BOOTSTRAP_ADMIN_EMAIL ||
  !BOOTSTRAP_ADMIN_PASSWORD ||
  BOOTSTRAP_ADMIN_PASSWORD.length < 12
) {
  throw new Error(
    "Provide DATABASE_URL, BOOTSTRAP_ADMIN_EMAIL, and a bootstrap password of at least 12 characters",
  );
}
const database = new pg.Pool({ connectionString: DATABASE_URL });
try {
  await database.query(`CREATE EXTENSION IF NOT EXISTS citext;
    DO $$ BEGIN
      CREATE TYPE user_role AS ENUM ('ADMIN','MANAGER','STAFF','VIEWER');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    CREATE TABLE IF NOT EXISTS users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), full_name text NOT NULL,
      email citext NOT NULL UNIQUE, password_hash text NOT NULL, role user_role NOT NULL,
      is_active boolean NOT NULL DEFAULT true, must_change_password boolean NOT NULL DEFAULT false,
      failed_login_count integer NOT NULL DEFAULT 0, locked_until timestamptz,
      totp_secret text, last_login_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
    );`);
  await database.query(
    "INSERT INTO users (full_name, email, password_hash, role, must_change_password) VALUES ($1, $2, $3, 'ADMIN', true) ON CONFLICT (email) DO NOTHING",
    [
      "Clinic administrator",
      BOOTSTRAP_ADMIN_EMAIL.trim(),
      await hash(BOOTSTRAP_ADMIN_PASSWORD),
    ],
  );
} finally {
  await database.end();
}
