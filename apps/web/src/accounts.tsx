import { useEffect, useState } from "react";
import { ActionForm, api } from "./forms.js";
import "./accounts.css";

const roles = ["ADMIN", "MANAGER", "STAFF", "VIEWER"] as const;

interface Account {
  id: string;
  email: string;
  full_name: string;
  role: (typeof roles)[number];
  is_active: boolean;
  must_change_password: boolean;
  privacy_acknowledged_at: string | null;
}

export interface ClinicUser extends Account {
  permissions: string[];
}

export function FirstLogin({
  user,
  onChange,
}: {
  user: ClinicUser;
  onChange: (user: ClinicUser | null) => void;
}) {
  const [notice, setNotice] = useState<{
    dpo_name: string;
    dpo_email: string;
  }>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (user.must_change_password) return;
    let canceled = false;
    void api<NonNullable<typeof notice>>("/auth/privacy-notice")
      .then((data) => {
        if (!canceled) setNotice(data);
      })
      .catch(() => {
        if (!canceled) setError("Unable to load the privacy notice.");
      });
    return () => {
      canceled = true;
    };
  }, [user.must_change_password]);
  if (user.must_change_password)
    return (
      <section className="account-onboarding">
        <h2>Change your temporary password</h2>
        <p>Sign in with your new password after saving it.</p>
        <PasswordChange onChanged={() => onChange(null)} />
      </section>
    );
  return (
    <section className="account-onboarding">
      <h2>Privacy notice</h2>
      <p>
        Clinic Inventory processes staff names, email addresses, phone numbers
        where provided, and sign-in records to manage access and support
        security investigations. Authorized staff have access according to their
        assigned roles.
      </p>
      {error && <p role="alert">{error}</p>}
      {!notice && !error && <p role="status">Loading privacy notice…</p>}
      {notice && (
        <>
          <p>
            For privacy questions and requests, contact {notice.dpo_name}, the
            clinic’s Data Protection Officer, at{" "}
            <a href={"mailto:" + notice.dpo_email}>{notice.dpo_email}</a>.
          </p>
          <ActionForm
            label="Acknowledge privacy notice"
            action={async () => {
              const updated = await api<Account>(
                "/auth/privacy-notice/acknowledge",
                "POST",
                {},
              );
              onChange({ ...user, ...updated });
            }}
          />
        </>
      )}
    </section>
  );
}

export function AccountSettings({
  user,
  onChange,
}: {
  user: ClinicUser;
  onChange: (user: ClinicUser | null) => void;
}) {
  return (
    <section className="account-panel">
      <h2>My profile</h2>
      <ActionForm
        label="Save profile"
        action={async (data) => {
          const updated = await api<Account>(
            "/auth/me",
            "PATCH",
            Object.fromEntries(data),
          );
          onChange({ ...user, ...updated });
        }}
      >
        <NameField name={user.full_name} />
        <EmailField email={user.email} />
      </ActionForm>
      <details>
        <summary>Password</summary>
        <p>Sign in with your new password after saving it.</p>
        <PasswordChange onChanged={() => onChange(null)} />
      </details>
    </section>
  );
}

function PasswordChange({ onChanged }: { onChanged: () => void }) {
  return (
    <ActionForm
      label="Change password"
      action={async (data) => {
        await api("/auth/change-password", "POST", Object.fromEntries(data));
        onChanged();
      }}
    >
      <p id="password-change-help">
        Enter the password you used to sign in, then choose a different password
        with at least 12 characters.
      </p>
      <label>
        Current password{" "}
        <input
          name="current_password"
          type="password"
          autoComplete="current-password"
          maxLength={1024}
          required
        />
      </label>
      <label>
        New password{" "}
        <input
          name="new_password"
          type="password"
          autoComplete="new-password"
          aria-describedby="password-change-help"
          minLength={12}
          maxLength={1024}
          required
        />
      </label>
    </ActionForm>
  );
}

function NameField({ name }: { name?: string }) {
  return (
    <label>
      Full name{" "}
      <input name="full_name" defaultValue={name} maxLength={200} required />
    </label>
  );
}

function EmailField({ email }: { email?: string }) {
  return (
    <label>
      Email{" "}
      <input
        name="email"
        type="email"
        defaultValue={email}
        maxLength={254}
        required
      />
    </label>
  );
}

function RoleField({ role }: { role: Account["role"] }) {
  return (
    <label>
      Role{" "}
      <select name="role" defaultValue={role}>
        {roles.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
    </label>
  );
}

function TemporaryPassword() {
  return (
    <label>
      Temporary password{" "}
      <input
        name="temporary_password"
        type="password"
        autoComplete="new-password"
        minLength={12}
        maxLength={1024}
        required
      />
    </label>
  );
}

export function UserManagement({ currentId }: { currentId: string }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    let canceled = false;
    void api<Account[]>("/users")
      .then((data) => {
        if (!canceled) setAccounts(data);
      })
      .catch(() => {
        if (!canceled) setError("Unable to load user accounts.");
      })
      .finally(() => {
        if (!canceled) setLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [attempt]);
  function save(account: Account) {
    setAccounts((previous) =>
      [...previous.filter((entry) => entry.id !== account.id), account].sort(
        (left, right) => left.full_name.localeCompare(right.full_name),
      ),
    );
  }
  return (
    <section className="account-panel">
      <h2>Users</h2>
      {error && (
        <div>
          <p role="alert">{error}</p>
          <button
            type="button"
            onClick={() => {
              setError("");
              setLoading(true);
              setAttempt((count) => count + 1);
            }}
          >
            Retry loading users
          </button>
        </div>
      )}
      <details className="account-create">
        <summary>Add a user</summary>
        <ActionForm
          label="Create user"
          reset
          action={async (data) => {
            save(
              await api<Account>("/users", "POST", Object.fromEntries(data)),
            );
          }}
        >
          <NameField />
          <EmailField />
          <RoleField role="VIEWER" />
          <TemporaryPassword />
        </ActionForm>
      </details>
      {loading && <p role="status">Loading user accounts…</p>}
      {!loading && !error && accounts.length === 0 && (
        <p>
          No accounts to display. Use Add a user to create a clinic account.
        </p>
      )}
      {accounts.map((account) => (
        <details key={account.id}>
          <summary>
            <span className="account-summary">
              <strong>{account.full_name}</strong>
              <span>{account.email}</span>
              <span>
                {account.role} · {account.is_active ? "Active" : "Inactive"}
              </span>
            </span>
          </summary>
          {account.id === currentId && (
            <p>You can edit your details in My profile.</p>
          )}
          {account.id !== currentId && (
            <>
              <ActionForm
                label="Save user"
                action={async (data) => {
                  save(
                    await api<Account>(
                      "/users/" + account.id,
                      "PATCH",
                      Object.fromEntries(data),
                    ),
                  );
                }}
              >
                <NameField name={account.full_name} />
                <RoleField role={account.role} />
              </ActionForm>
              <ActionForm
                label={
                  account.is_active ? "Deactivate user" : "Reactivate user"
                }
                action={async () => {
                  save(
                    await api<Account>("/users/" + account.id, "PATCH", {
                      is_active: !account.is_active,
                    }),
                  );
                }}
              />
              <ActionForm
                label="Reset password"
                reset
                action={async (data) => {
                  save(
                    await api<Account>(
                      "/users/" + account.id + "/reset-password",
                      "POST",
                      Object.fromEntries(data),
                    ),
                  );
                }}
              >
                <TemporaryPassword />
              </ActionForm>
            </>
          )}
        </details>
      ))}
    </section>
  );
}
