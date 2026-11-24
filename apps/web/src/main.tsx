import {
  invalidateStockSnapshot,
  ConnectionBoundary,
  rememberStock,
} from "./offline.js";
import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
} from "react";
import { createRoot } from "react-dom/client";
import { AccountSettings, FirstLogin, type ClinicUser } from "./accounts.js";
import { GlobalItemSearch } from "./scanner.js";
import { Catalog } from "./catalog.js";
import { api, reportConnectionFailure } from "./forms.js";
import "./operations.css";
import "./workspace.css";

const Reports = lazy(() => import("./reports.js"));
const Transactions = lazy(() => import("./transactions.js"));
const Approvals = lazy(() =>
  import("./stock-movements.js").then(({ Approvals }) => ({
    default: Approvals,
  })),
);
const ItemImport = lazy(() => import("./item-import.js"));
const IssueStock = lazy(() => import("./issue.js"));
const Receiving = lazy(() => import("./receiving.js"));
const Alerts = lazy(() =>
  import("./operations.js").then(({ Alerts }) => ({ default: Alerts })),
);
const ClinicSettings = lazy(() =>
  import("./operations.js").then(({ ClinicSettings }) => ({
    default: ClinicSettings,
  })),
);
const Dashboard = lazy(() =>
  import("./operations.js").then(({ Dashboard }) => ({ default: Dashboard })),
);
const StockDetail = lazy(() =>
  import("./operations.js").then(({ StockDetail }) => ({
    default: StockDetail,
  })),
);
const StockList = lazy(() =>
  import("./operations.js").then(({ StockList }) => ({ default: StockList })),
);
type View =
  | "dashboard"
  | "stock"
  | "alerts"
  | "catalog"
  | "receive"
  | "issue"
  | "settings"
  | "import"
  | "reports"
  | "transactions"
  | "approvals"
  | "account";
type AlertFilter = Parameters<typeof Alerts>[0]["initialType"];

function Inventory({ reconnected }: { reconnected: boolean }) {
  const [user, setUser] = useState<ClinicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState("");
  const [clinicName, setClinicName] = useState("");
  const [alertType, setAlertType] = useState<AlertFilter>("");
  const [itemId, setItemId] = useState<string>();
  const [approvalId, setApprovalId] = useState<string>();
  const [stockRevision, setStockRevision] = useState(0);
  const [recentIssueDestinations, setRecentIssueDestinations] = useState<
    string[]
  >([]);
  const [issueItem, setIssueItem] =
    useState<ComponentProps<typeof IssueStock>["initialItem"]>();
  const [receiveChoice, setReceiveChoice] =
    useState<ComponentProps<typeof Receiving>["initialChoice"]>();
  const itemTrigger = useRef<HTMLElement | null>(null);
  const [receiptId, setReceiptId] = useState(() =>
    new URLSearchParams(window.location.search).get("receipt"),
  );
  const [moreOpen, setMoreOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>(
    reconnected ? "stock" : receiptId ? "receive" : "dashboard",
  );
  const signedIn = Boolean(
    user && !user.must_change_password && user.privacy_acknowledged_at,
  );
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    void api<{ clinic_name: string }>("/settings").then(
      (settings) => {
        if (active) setClinicName(settings.clinic_name);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [signedIn]);
  useEffect(() => {
    if (!signedIn) return;
    const request = new AbortController();
    void rememberStock(request.signal).catch(() => {});
    return () => request.abort();
  }, [signedIn, stockRevision]);
  function navigate(next: View) {
    setMoreOpen(false);
    setApprovalId(undefined);
    if (next !== "receive" && receiptId) showReceipt(null);
    if (next === "alerts") setAlertType("");
    setReceiveChoice(undefined);
    setIssueItem(undefined);
    setItemId(undefined);
    setView(next);
  }
  function openItem(id: string) {
    itemTrigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setItemId(id);
  }
  function closeItem() {
    setItemId(undefined);
    requestAnimationFrame(() => {
      if (itemTrigger.current?.isConnected) itemTrigger.current.focus();
      else
        document
          .querySelector<HTMLElement>(".inventory-nav [aria-current]")
          ?.focus();
    });
  }
  function showReceipt(id: string | null) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("receipt", id);
    else url.searchParams.delete("receipt");
    window.history.replaceState(null, "", url);
    setReceiptId(id);
  }
  useEffect(() => {
    const request = new AbortController();
    void fetch("/api/v1/auth/me", { signal: request.signal })
      .then(async (response) => {
        if (response.ok) {
          const account = (await response.json()) as ClinicUser;
          if (request.signal.aborted) return;
          if (account.must_change_password || !account.privacy_acknowledged_at)
            invalidateStockSnapshot();
          setUser(account);
        } else if (!request.signal.aborted) {
          if (response.status === 401 || response.status === 403)
            invalidateStockSnapshot();
          if (response.status !== 401)
            setError("Unable to check your session.");
        }
      })
      .catch((cause: unknown) => {
        if (request.signal.aborted) return;
        reportConnectionFailure(cause);
        setError("Unable to connect to Clinic Inventory.");
      })
      .finally(() => {
        if (!request.signal.aborted) setLoading(false);
      });
    return () => request.abort();
  }, []);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const credentials = new FormData(event.currentTarget);
    setSigningIn(true);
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
            : "Unable to sign in. Check your email and password, then try again.",
        );
        return;
      }
      invalidateStockSnapshot();
      setUser((await response.json()) as ClinicUser);
    } catch {
      setError("Unable to connect to Clinic Inventory.");
    } finally {
      setSigningIn(false);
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
      invalidateStockSnapshot();
      setUser(null);
      setClinicName("");
      setRecentIssueDestinations([]);
      navigate("dashboard");
      showReceipt(null);
      setError("");
    } catch {
      setError("Unable to sign out. Try again.");
    }
  }

  return (
    <div className={signedIn ? "inventory-app" : "inventory-auth"}>
      {signedIn && (
        <a className="inventory-skip" href="#inventory-content">
          Skip to inventory content
        </a>
      )}
      <header className={signedIn ? "inventory-header" : "auth-header"}>
        <h1>{signedIn && clinicName ? clinicName : "Clinic Inventory"}</h1>
        {signedIn &&
          user &&
          !user.must_change_password &&
          user.privacy_acknowledged_at && (
            <GlobalItemSearch openItem={openItem} />
          )}
        {signedIn && user && (
          <div className="inventory-account">
            <button
              onClick={() => navigate("account")}
              aria-current={view === "account" ? "page" : undefined}
            >
              {user.full_name}
              <span>My profile</span>
            </button>
            <button onClick={() => void signOut()}>Sign out</button>
          </div>
        )}
      </header>
      <main className={signedIn ? "inventory-main" : "auth-panel"}>
        {error && <p role="alert">{error}</p>}
        {user ? (
          <>
            {user.must_change_password || !user.privacy_acknowledged_at ? (
              <FirstLogin user={user} onChange={setUser} />
            ) : (
              <>
                <nav
                  aria-label="Inventory"
                  className="inventory-nav"
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && moreOpen) {
                      setMoreOpen(false);
                      moreButton.current?.focus();
                    }
                  }}
                >
                  <div className="inventory-nav-group">
                    {(
                      [
                        ["dashboard", "Dashboard"],
                        ["stock", "Stock"],
                        ...(user.permissions.includes("move")
                          ? [
                              ["receive", "Receive"],
                              ["issue", "Issue"],
                            ]
                          : []),
                      ] as [View, string][]
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        aria-current={view === key ? "page" : undefined}
                        onClick={() => {
                          navigate(key);
                          content.current?.focus();
                        }}
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      className="inventory-more"
                      ref={moreButton}
                      aria-expanded={moreOpen}
                      aria-controls="inventory-secondary"
                      onClick={() => setMoreOpen(!moreOpen)}
                    >
                      More
                    </button>
                  </div>
                  <div
                    className="inventory-nav-group inventory-secondary"
                    id="inventory-secondary"
                    data-open={moreOpen}
                  >
                    {(
                      [
                        ["alerts", "Alerts"],
                        ["transactions", "Transactions"],
                        ["reports", "Reports"],
                        ["catalog", "Catalog"],
                        ...(user.permissions.includes("adjust")
                          ? [["approvals", "Approvals"]]
                          : []),
                        ...(user.permissions.includes("import")
                          ? [["import", "Import items"]]
                          : []),
                        ...(user.role === "ADMIN"
                          ? [["settings", "Settings"]]
                          : []),
                      ] as [View, string][]
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        aria-current={view === key ? "page" : undefined}
                        onClick={() => {
                          navigate(key);
                          content.current?.focus();
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </nav>
                <div
                  className="inventory-content"
                  id="inventory-content"
                  tabIndex={-1}
                  ref={content}
                >
                  <Suspense fallback={<p role="status">Loading inventory…</p>}>
                    {itemId ? (
                      <StockDetail
                        id={itemId}
                        canAdjust={user.permissions.includes("adjust")}
                        close={closeItem}
                        editable={user.permissions.includes("catalog")}
                        onUpdated={() =>
                          setStockRevision((revision) => revision + 1)
                        }
                        onIssue={
                          user.permissions.includes("move")
                            ? (item) => {
                                navigate("issue");
                                setIssueItem(item);
                              }
                            : undefined
                        }
                        onReceive={
                          user.permissions.includes("move")
                            ? (item) => {
                                navigate("receive");
                                setReceiveChoice({
                                  item,
                                  batches: item.batches,
                                });
                              }
                            : undefined
                        }
                      />
                    ) : null}
                    <div hidden={Boolean(itemId)} key={stockRevision}>
                      {view === "receive" ? (
                        <Suspense
                          fallback={<p role="status">Loading receiving…</p>}
                        >
                          <Receiving
                            receiptId={receiptId}
                            onReceipt={(id) => {
                              if (id) setReceiveChoice(undefined);
                              showReceipt(id);
                            }}
                            canReceive={user.permissions.includes("move")}
                            initialChoice={receiveChoice}
                          />
                        </Suspense>
                      ) : view === "issue" &&
                        user.permissions.includes("move") ? (
                        <IssueStock
                          initialItem={issueItem}
                          destinations={recentIssueDestinations}
                          onDestination={(value) =>
                            setRecentIssueDestinations((recent) =>
                              [
                                value,
                                ...recent.filter((entry) => entry !== value),
                              ].slice(0, 5),
                            )
                          }
                          canOverrideExpiry={user.permissions.includes(
                            "adjust",
                          )}
                        />
                      ) : view === "catalog" ? (
                        <Catalog
                          editable={user.permissions.includes("catalog")}
                        />
                      ) : view === "import" &&
                        user.permissions.includes("import") ? (
                        <ItemImport />
                      ) : view === "reports" ? (
                        <Reports
                          canExport={user.permissions.includes("export")}
                        />
                      ) : view === "transactions" ? (
                        <Transactions
                          canReverse={user.permissions.includes("adjust")}
                          canExport={user.permissions.includes("export")}
                          openReceipt={(id) => {
                            navigate("receive");
                            showReceipt(id);
                          }}
                          openApproval={(id) => {
                            navigate("approvals");
                            setApprovalId(id);
                          }}
                        />
                      ) : view === "approvals" &&
                        user.permissions.includes("adjust") ? (
                        <Approvals
                          key={approvalId ?? "queue"}
                          userId={user.id}
                          approvalId={approvalId}
                        />
                      ) : view === "stock" ? (
                        <StockList openItem={openItem} />
                      ) : view === "alerts" ? (
                        <Alerts initialType={alertType} openItem={openItem} />
                      ) : view === "settings" && user.role === "ADMIN" ? (
                        <ClinicSettings onSaved={setClinicName} />
                      ) : view === "account" ? (
                        <AccountSettings user={user} onChange={setUser} />
                      ) : (
                        <Dashboard
                          openTransactions={() => navigate("transactions")}
                          openItem={openItem}
                          openIssue={
                            user.permissions.includes("move")
                              ? () => navigate("issue")
                              : undefined
                          }
                          openReceive={
                            user.permissions.includes("move")
                              ? () => navigate("receive")
                              : undefined
                          }
                          openAlerts={(type) => {
                            setAlertType(type);
                            setView("alerts");
                          }}
                        />
                      )}
                    </div>
                  </Suspense>
                </div>
              </>
            )}
            {!signedIn && (
              <button onClick={() => void signOut()}>Sign out</button>
            )}
          </>
        ) : (
          <form className="sign-in-form" onSubmit={signIn}>
            <h2>Sign in to inventory</h2>
            <label>
              Email{" "}
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
              />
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
            <button
              className="workspace-primary"
              disabled={loading || signingIn}
              aria-busy={signingIn}
            >
              {signingIn ? "Signing in..." : "Sign in"}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Application root is missing");
createRoot(root).render(
  <ConnectionBoundary>
    {(reconnected) => <Inventory reconnected={reconnected} />}
  </ConnectionBoundary>,
);
