import { lazy, Suspense, useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { AccountSettings, FirstLogin, type ClinicUser } from "./accounts.js";
import { Catalog } from "./catalog.js";
const Receiving = lazy(() => import("./receiving.js"));

function Inventory() {
  const [user, setUser] = useState<ClinicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showCatalog, setShowCatalog] = useState(false);
  const [receiptId, setReceiptId] = useState(() =>
    new URLSearchParams(window.location.search).get("receipt"),
  );
  const [showReceiving, setShowReceiving] = useState(Boolean(receiptId));
  function showReceipt(id: string | null) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("receipt", id);
    else url.searchParams.delete("receipt");
    window.history.replaceState(null, "", url);
    setReceiptId(id);
  }
  useEffect(() => {
    void fetch("/api/v1/auth/me")
      .then(async (response) => {
        if (response.ok) setUser((await response.json()) as ClinicUser);
        else if (response.status !== 401)
          setError("Unable to check your session.");
      })
      .catch(() => setError("Unable to connect to Clinic Inventory."))
      .finally(() => setLoading(false));
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const credentials = new FormData(event.currentTarget);
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: credentials.get("email"),
          password: credentials.get("password"),
        }),
      });
      if (!response.ok) {
        setError(
          response.status === 423
            ? "Account temporarily locked."
            : "Unable to sign in.",
        );
        return;
      }
      setUser((await response.json()) as ClinicUser);
    } catch {
      setError("Unable to connect to Clinic Inventory.");
    } finally {
      setLoading(false);
    }
  }

  async function signOut() {
    const csrf =
      document.cookie
        .split("; ")
        .find((cookie) => cookie.startsWith("csrf="))
        ?.slice(5) ?? "";
    try {
      const response = await fetch("/api/v1/auth/logout", {
        method: "POST",
        headers: { "X-CSRF-Token": csrf },
      });
      if (!response.ok && response.status !== 401)
        throw new Error("Logout failed");
      setUser(null);
      setShowCatalog(false);
      setShowReceiving(false);
      showReceipt(null);
      setError("");
    } catch {
      setError("Unable to sign out. Try again.");
    }
  }

  return (
    <main>
      <h1>Clinic Inventory</h1>
      {error && <p role="alert">{error}</p>}
      {user ? (
        <>
          {user.must_change_password || !user.privacy_acknowledged_at ? (
            <FirstLogin user={user} onChange={setUser} />
          ) : (
            <>
              <h2>Dashboard</h2>
              <p>{user.full_name}</p>
              <nav aria-label="Inventory">
                <button
                  aria-pressed={showCatalog}
                  onClick={() => {
                    setShowReceiving(false);
                    showReceipt(null);
                    setShowCatalog((value) => !value);
                  }}
                >
                  Catalog
                </button>
                {user.permissions.includes("move") && (
                  <>
                    <button
                      aria-pressed={showReceiving}
                      onClick={() => {
                        setShowCatalog(false);
                        if (showReceiving) showReceipt(null);
                        setShowReceiving((value) => !value);
                      }}
                    >
                      Receive
                    </button>{" "}
                    <span>Issue</span>
                  </>
                )}
                {user.permissions.includes("adjust") && <span>Adjust</span>}
              </nav>
              {showReceiving ? (
                <Suspense fallback={<p role="status">Loading receiving…</p>}>
                  <Receiving
                    receiptId={receiptId}
                    onReceipt={showReceipt}
                    canReceive={user.permissions.includes("move")}
                  />
                </Suspense>
              ) : showCatalog ? (
                <Catalog editable={user.permissions.includes("catalog")} />
              ) : (
                <AccountSettings user={user} onChange={setUser} />
              )}
            </>
          )}
          <button onClick={() => void signOut()}>Sign out</button>
        </>
      ) : (
        <form onSubmit={signIn}>
          <label>
            Email{" "}
            <input name="email" type="email" autoComplete="username" required />
          </label>
          <label>
            Password{" "}
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          <button disabled={loading}>Sign in</button>
        </form>
      )}
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Application root is missing");
createRoot(root).render(<Inventory />);
