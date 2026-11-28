import { useState, type ReactNode } from "react";
import { ApiError } from "./forms.js";

// A draft belongs to the current tab and signed-in user. Closing or reloading
// the tab releases its free-text fields, including staff receiver names.
const stores: { clear(): void }[] = [];

export function movementDrafts<T>() {
  const store = new Map<string, T>();
  stores.push(store);
  return store;
}

export function clearMovementDrafts() {
  for (const store of stores) store.clear();
}

const pendingSaves = movementDrafts<symbol>();
type Movement = "issue" | "receipt";
export function needsLedgerCheck(userId: string, movement: Movement) {
  return pendingSaves.has(userId + "/" + movement);
}

export async function saveMovement<T>(
  userId: string,
  movement: Movement,
  save: () => Promise<T>,
) {
  const key = userId + "/" + movement;
  const attempt = Symbol();
  pendingSaves.set(key, attempt);
  try {
    const result = await save();
    if (pendingSaves.get(key) === attempt) pendingSaves.delete(key);
    return result;
  } catch (cause) {
    if (cause instanceof ApiError && cause.status && cause.status < 500) {
      if (pendingSaves.get(key) === attempt) pendingSaves.delete(key);
      throw cause;
    }
    throw new Error(
      "Save could not be confirmed. Check Transactions for the movement before submitting it again.",
    );
  }
}
export function forgetMovement(userId: string, movement: Movement) {
  pendingSaves.delete(userId + "/" + movement);
}

export function DraftRecovery<T, R>({
  title,
  saved,
  checkHistory,
  discard,
  restore,
  children,
}: {
  title: string;
  saved: T | undefined;
  checkHistory: boolean;
  discard: () => void;
  restore: (saved: T) => Promise<R>;
  children: (restored?: R) => ReactNode;
}) {
  const [pending, setPending] = useState(saved);
  const [restored, setRestored] = useState<R>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!pending) return children(restored);

  async function resume(value: T) {
    setBusy(true);
    setError("");
    try {
      setRestored(await restore(value));
      setPending(undefined);
    } catch {
      setError(
        "Unable to refresh stock. Your draft is still here. Try again when connected.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="receiving">
      <h2>{title}</h2>
      <h3>Unfinished draft</h3>
      <p>
        Your entries are available in this tab. Resume to check current stock
        and review your entries.
      </p>
      {checkHistory && (
        <p role="alert">
          A previous save could not be confirmed. Check Transactions before
          submitting this movement again.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="receipt-controls">
        <button
          className="workspace-primary"
          disabled={busy}
          onClick={() => void resume(pending)}
        >
          {busy ? "Checking stock…" : "Resume draft"}
        </button>
        <button
          disabled={busy}
          onClick={() => {
            discard();
            setPending(undefined);
          }}
        >
          Discard draft
        </button>
      </div>
    </section>
  );
}
