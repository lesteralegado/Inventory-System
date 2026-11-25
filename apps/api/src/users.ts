import { verify } from "@node-rs/argon2";
import type { Pool } from "pg";
import type { Role } from "@clinic-inventory/shared";
import { hashPassword } from "./password-policy.js";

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
  const dummyHash = hashPassword("unused credential for timing equalization");
  return {
    async get(id: string): Promise<User | undefined> {
      const result = await database.query<User>(
        `SELECT ${publicFields} FROM users WHERE id = $1 AND is_active`,
        [id],
      );
      return result.rows[0];
    },
    async authenticate(email: string, password: string, requestId?: string) {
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
        const recordOutcomeAndCommit = async (
          outcome:
            "accepted" | "rejected" | "account_locked" | "locked_rejection",
        ) => {
          await connection.query(
            "INSERT INTO login_history (user_id, request_id, outcome) VALUES ($1, $2, $3)",
            [row?.id ?? null, requestId ?? null, outcome],
          );
          await connection.query("COMMIT");
          transactionOpen = false;
        };
        if (!row?.is_active) {
          await recordOutcomeAndCommit("rejected");
          return { kind: "invalid" } as const;
        }
        if (row.locked_until && row.locked_until.getTime() > Date.now()) {
          await recordOutcomeAndCommit("locked_rejection");
          return { kind: matched ? "locked" : "invalid" } as const;
        }
        if (!matched) {
          const failures = (row.locked_until ? 0 : row.failed_login_count) + 1;
          const lockAccount = failures >= 5;
          await connection.query(
            "UPDATE users SET failed_login_count = $2, locked_until = CASE WHEN $3 THEN clock_timestamp() + interval '15 minutes' ELSE NULL END WHERE id = $1",
            [row.id, failures, lockAccount],
          );
          await recordOutcomeAndCommit(
            lockAccount ? "account_locked" : "rejected",
          );
          return { kind: "invalid" } as const;
        }
        await connection.query(
          "UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = now() WHERE id = $1",
          [row.id],
        );
        await recordOutcomeAndCommit("accepted");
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
