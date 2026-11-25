import { verify } from "@node-rs/argon2";
import type { Pool, PoolClient } from "pg";
import type { Role } from "@clinic-inventory/shared";
import { publicFields, type User } from "./users.js";
import { hashPassword } from "./password-policy.js";

export function createLifecycle(database: Pool) {
  async function transaction<T>(work: (connection: PoolClient) => Promise<T>) {
    const connection = await database.connect();
    try {
      await connection.query("BEGIN");
      const result = await work(connection);
      await connection.query("COMMIT");
      return result;
    } catch (error) {
      await connection.query("ROLLBACK");
      throw error;
    } finally {
      connection.release();
    }
  }

  async function change(
    actor: string,
    id: string,
    apply: (
      connection: PoolClient,
      before: User & { password_hash: string },
    ) => Promise<string | false | null>,
  ) {
    return transaction(async (connection) => {
      const before = (
        await connection.query<User & { password_hash: string }>(
          `SELECT ${publicFields}, password_hash FROM users WHERE id=$1 FOR UPDATE`,
          [id],
        )
      ).rows[0];
      if (!before) return { status: 404 } as const;
      const action = await apply(connection, before);
      if (action === false) return { status: 403 } as const;
      const { password_hash: discarded, ...previous } = before;
      void discarded;
      if (action === null) return { status: 200, user: previous } as const;
      const after = (
        await connection.query<User>(
          `SELECT ${publicFields} FROM users WHERE id=$1`,
          [id],
        )
      ).rows[0];
      if (!after) throw new Error("Updated user missing");
      await audit(connection, actor, id, action, previous, after);
      return { status: 200, user: after } as const;
    });
  }

  return {
    async list() {
      return (
        await database.query<User>(
          `SELECT ${publicFields} FROM users ORDER BY full_name, id`,
        )
      ).rows;
    },
    async create(
      actor: string,
      input: {
        full_name: string;
        email: string;
        role: Role;
        temporary_password: string;
      },
    ) {
      const passwordHash = await hashPassword(input.temporary_password);
      return transaction(async (connection) => {
        const { rows } = await connection.query<User>(
          `INSERT INTO users (full_name,email,role,password_hash,must_change_password) VALUES ($1,$2,$3,$4,true) RETURNING ${publicFields}`,
          [input.full_name, input.email, input.role, passwordHash],
        );
        const user = rows[0];
        if (!user) throw new Error("Created user missing");
        await audit(connection, actor, user.id, "CREATE", null, user);
        return user;
      });
    },
    update(
      actor: string,
      id: string,
      input: {
        full_name?: string;
        email?: string;
        role?: Role;
        is_active?: boolean;
      },
    ) {
      return change(actor, id, async (connection, before) => {
        if (
          actor === before.id &&
          (input.role !== undefined || input.is_active === false)
        )
          return false;
        await connection.query(
          "UPDATE users SET full_name=COALESCE($2, full_name), email=COALESCE($3, email), role=COALESCE($4, role), is_active=COALESCE($5, is_active), credential_version=credential_version+CASE WHEN $5=false AND is_active THEN 1 ELSE 0 END, updated_at=now() WHERE id=$1",
          [id, input.full_name, input.email, input.role, input.is_active],
        );
        return input.is_active === false && before.is_active
          ? "DEACTIVATE"
          : "UPDATE";
      });
    },
    async password(actor: string, id: string, next: string, current?: string) {
      const replacement = await hashPassword(next);
      return change(actor, id, async (connection, before) => {
        if (current === undefined && actor === before.id) return false;
        if (
          current !== undefined &&
          (!(await verify(before.password_hash, current)) || current === next)
        )
          return false;
        await connection.query(
          "UPDATE users SET password_hash=$2, must_change_password=$3, credential_version=credential_version+1, failed_login_count=0, locked_until=NULL, updated_at=now() WHERE id=$1",
          [id, replacement, current === undefined],
        );
        return "PASSWORD_CHANGE";
      });
    },
    async notice() {
      return (
        await database.query<{ dpo_name: string; dpo_email: string }>(
          "SELECT dpo_name, dpo_email FROM settings WHERE id=1",
        )
      ).rows[0];
    },
    acknowledge(id: string) {
      return change(id, id, async (connection, before) => {
        if (before.privacy_acknowledged_at) return null;
        await connection.query(
          "UPDATE users SET privacy_acknowledged_at=now(), updated_at=now() WHERE id=$1",
          [id],
        );
        return "PRIVACY_ACKNOWLEDGE";
      });
    },
  };
}

async function audit(
  connection: PoolClient,
  actor: string,
  id: string,
  action: string,
  before: User | null,
  after: User,
) {
  const snapshot = (user: User | null) =>
    user && {
      full_name: user.full_name,
      email: user.email,
      role: user.role,
      is_active: user.is_active,
      must_change_password: user.must_change_password,
      privacy_acknowledged_at: user.privacy_acknowledged_at,
    };
  await connection.query(
    "INSERT INTO audit_log (entity, entity_id, action, before_data, after_data, performed_by) VALUES ('users',$1,$2,$3,$4,$5)",
    [id, action, snapshot(before), snapshot(after), actor],
  );
}
