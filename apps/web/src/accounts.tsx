import { useEffect, useState, type FormEvent, type ReactNode } from "react";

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

async function api<T>(
  path: string,
  method = "GET",
  values?: object,
): Promise<T> {
  const csrf =
    document.cookie
      .split("; ")
      .find((cookie) => cookie.startsWith("csrf="))
      ?.slice(5) ?? "";
  const response = await fetch("/api/v1" + path, {
    method,
    headers: values
      ? { "Content-Type": "application/json", "X-CSRF-Token": csrf }
      : undefined,
    body: values ? JSON.stringify(values) : undefined,
  });
  if (!response.ok) {
    const failure = await response.json();
    throw new Error(failure.error.message);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

function ActionForm({
  label,
  action,
  children,
  reset = false,
}: {
  label: string;
  action: (data: FormData) => Promise<void>;
  children?: ReactNode;
  reset?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; failed: boolean }>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setFeedback(undefined);
    try {
      await action(new FormData(form));
      if (reset) form.reset();
      setFeedback({ text: "Saved.", failed: false });
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : "Unable to save.",
        failed: true,
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        {children}
        <button>{label}</button>
        {feedback && (
          <p role={feedback.failed ? "alert" : "status"}>{feedback.text}</p>
        )}
      </fieldset>
    </form>
  );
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
      <section>
        <h2>Change your temporary password</h2>
        <p>Sign in with your new password after saving it.</p>
        <PasswordChange onChanged={() => onChange(null)} />
      </section>
    );
  return (
    <section>
      <h2>Privacy notice</h2>
      <p>
        Clinic Inventory processes staff names, email addresses, phone numbers
        where provided, and sign-in records to manage access and support
        security investigations. Authorized staff have access according to their
        assigned roles.
      </p>
      {error && <p role="alert">{error}</p>}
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
    <>
      <section>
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
      {user.permissions.includes("users") && (
        <UserManagement currentId={user.id} />
      )}
    </>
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

function UserManagement({ currentId }: { currentId: string }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    let canceled = false;
    void api<Account[]>("/users")
      .then((data) => {
        if (!canceled) setAccounts(data);
      })
      .catch(() => {
        if (!canceled) setError("Unable to load user accounts.");
      });
    return () => {
      canceled = true;
    };
  }, []);
  function save(account: Account) {
    setAccounts((previous) =>
      [...previous.filter((entry) => entry.id !== account.id), account].sort(
        (left, right) => left.full_name.localeCompare(right.full_name),
      ),
    );
  }
  return (
    <section>
      <h2>User management</h2>
      {error && <p role="alert">{error}</p>}
      <ActionForm
        label="Create user"
        reset
        action={async (data) => {
          save(await api<Account>("/users", "POST", Object.fromEntries(data)));
        }}
      >
        <NameField />
        <EmailField />
        <RoleField role="VIEWER" />
        <TemporaryPassword />
      </ActionForm>
      {accounts.map((account) => (
        <details key={account.id}>
          <summary>
            {account.full_name} ({account.email}) ·{" "}
            {account.is_active ? "Active" : "Inactive"}
          </summary>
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
