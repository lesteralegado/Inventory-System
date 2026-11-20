import { hash, verify } from "@node-rs/argon2";
import type { Pool } from "pg";
import type { Role } from "@clinic-inventory/shared";

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: Role;
  must_change_password: boolean;
  is_active: boolean;
  credential_version: number;
  privacy_acknowledged_at: Date | null;
}

interface LoginRow extends User {
  password_hash: string;
  is_active: boolean;
  failed_login_count: number;
  locked_until: Date | null;
}

export const publicFields =
  "id, email, full_name, role, must_change_password, is_active, credential_version, privacy_acknowledged_at";

export function createUsers(database: Pool) {
  const dummyHash = hash("unused credential for timing equalization");
  return {
    async get(id: string): Promise<User | undefined> {
      const result = await database.query<User>(
        `SELECT ${publicFields} FROM users WHERE id = $1 AND is_active`,
        [id],
      );
      return result.rows[0];
    },
    async authenticate(email: string, password: string) {
      const connection = await database.connect();
      let transactionOpen = false;
      try {
        await connection.query("BEGIN");
        transactionOpen = true;
        const result = await connection.query<LoginRow>(
          "SELECT * FROM users WHERE email = $1 FOR UPDATE",
          [email],
        );
        const row = result.rows[0];
        const matched = await verify(
          row?.password_hash ?? (await dummyHash),
          password,
        );
        if (!row?.is_active) return { kind: "invalid" } as const;
        if (row.locked_until && row.locked_until.getTime() > Date.now()) {
          return { kind: matched ? "locked" : "invalid" } as const;
        }
        if (!matched) {
          const failures = (row.locked_until ? 0 : row.failed_login_count) + 1;
          await connection.query(
            "UPDATE users SET failed_login_count = $2, locked_until = CASE WHEN $2 >= 5 THEN now() + interval '15 minutes' ELSE NULL END WHERE id = $1",
            [row.id, failures],
          );
          await connection.query("COMMIT");
          transactionOpen = false;
          return { kind: "invalid" } as const;
        }
        await connection.query(
          "UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = now() WHERE id = $1",
          [row.id],
        );
        await connection.query("COMMIT");
        transactionOpen = false;
        const {
          id,
          email: address,
          full_name,
          role,
          must_change_password,
          is_active,
          credential_version,
          privacy_acknowledged_at,
        } = row;
        return {
          kind: "valid",
          user: {
            id,
            email: address,
            full_name,
            role,
            must_change_password,
            is_active,
            credential_version,
            privacy_acknowledged_at,
          },
        } as const;
      } finally {
        try {
          if (transactionOpen) await connection.query("ROLLBACK");
        } finally {
          connection.release();
        }
      }
    },
  };
}
