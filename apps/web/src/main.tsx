import { LoadingRows } from "./loading-rows.js";
import {
  invalidateStockSnapshot,
  hasOfflineStockState,
  ConnectionBoundary,
  watchStock,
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
import {
  AccountSettings,
  FirstLogin,
  UserManagement,
  type ClinicUser,
} from "./accounts.js";
import { clearMovementDrafts } from "./movement-drafts.js";
import { GlobalItemSearch } from "./scanner.js";
import {
  api,
  reportApiFailure,
  reportConnectionFailure,
  resetApiSession,
  sessionExpired,
} from "./forms.js";
import "./operations.css";
import "./workspace.css";
import { WorkspaceNavigation, type View } from "./workspace-navigation.js";

const Reports = lazy(() => import("./reports.js"));
const Catalog = lazy(() =>
  import("./catalog.js").then(({ Catalog }) => ({ default: Catalog })),
);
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
type AlertFilter = Parameters<typeof Alerts>[0]["initialType"];

const sessionChangeKey = "clinic-account-changed";
function notifyAccountChange() {
  try {
    localStorage.setItem(sessionChangeKey, crypto.randomUUID());
  } catch {
    // Authentication still works when the browser disables storage.
  }
}

function Inventory({ reconnected }: { reconnected: boolean }) {
  const [user, setUser] = useState<ClinicUser | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const [sessionUnavailable, setSessionUnavailable] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const main = useRef<HTMLElement>(null);
  const focusAfterSignIn = useRef(false);
  const [retrySignIn, setRetrySignIn] = useState(false);
  const [error, setError] = useState("");
  const [clinicName, setClinicName] = useState("");
  const [alertType, setAlertType] = useState<AlertFilter>("");
  const [itemId, setItemId] = useState<string>();
  const [selectedBatchId, setSelectedBatchId] = useState<string>();
  const [transactionId, setTransactionId] = useState<string>();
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
    return watchStock(clinicName);
  }, [signedIn, stockRevision, clinicName]);
  useEffect(() => {
    if (user && focusAfterSignIn.current) {
      focusAfterSignIn.current = false;
      main.current?.focus();
    }
  }, [user]);
  function navigate(next: View) {
    setApprovalId(undefined);
    setSelectedBatchId(undefined);
    setTransactionId(undefined);
    if (next !== "receive" && receiptId) showReceipt(null);
    if (next === "alerts") setAlertType("");
    setReceiveChoice(undefined);
    setIssueItem(undefined);
    setItemId(undefined);
    setView(next);
    content.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function openTransaction(id: string) {
    navigate("transactions");
    setTransactionId(id);
  }
  function openItem(id: string, batchId?: string) {
    itemTrigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setItemId(id);
    setSelectedBatchId(batchId);
  }
  function closeItem() {
    setItemId(undefined);
    requestAnimationFrame(() => {
      const trigger = itemTrigger.current;
      if (trigger?.isConnected && trigger.getClientRects().length) {
        trigger.focus();
      } else {
        const lookup = document.querySelector<HTMLElement>(
          ".global-item-search input",
        );
        (lookup?.getClientRects().length ? lookup : content.current)?.focus();
      }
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
          if (
            account.must_change_password ||
            !account.privacy_acknowledged_at
          ) {
            invalidateStockSnapshot();
          }
          setUser(account);
        } else if (!request.signal.aborted) {
          reportApiFailure(response);
          if (response.status === 401 || response.status === 403) {
            invalidateStockSnapshot();
          } else {
            setSessionUnavailable(true);
          }
        }
      })
      .catch((cause: unknown) => {
        if (request.signal.aborted) return;
        if (!navigator.onLine || hasOfflineStockState())
          reportConnectionFailure(cause);
        setSessionUnavailable(true);
      })
      .finally(() => {
        if (!request.signal.aborted) setCheckingSession(false);
      });
    return () => request.abort();
  }, [sessionAttempt]);

  function retrySession() {
    setCheckingSession(true);
    setSessionUnavailable(false);
    setError("");
    setSessionAttempt((previous) => previous + 1);
  }
  useEffect(() => {
    function recheckAccount(event: StorageEvent) {
      if (event.key !== sessionChangeKey) return;
      resetApiSession();
      clearMovementDrafts();
      setUser(null);
      setClinicName("");
      setRecentIssueDestinations([]);
      setItemId(undefined);
      setIssueItem(undefined);
      setReceiveChoice(undefined);
      setView("dashboard");
      showReceipt(null);
      retrySession();
    }
    window.addEventListener("storage", recheckAccount);
    return () => window.removeEventListener("storage", recheckAccount);
  }, []);
  function changeAccount(account: ClinicUser | null) {
    if (!account) {
      invalidateStockSnapshot();
      setClinicName("");
      setRecentIssueDestinations([]);
      navigate("dashboard");
      showReceipt(null);
      notifyAccountChange();
    }
    setUser(account);
  }

  useEffect(() => {
    function expireSession() {
      invalidateStockSnapshot();
      setUser(null);
      setClinicName("");
      setRecentIssueDestinations([]);
      setItemId(undefined);
      setIssueItem(undefined);
      setReceiveChoice(undefined);
      setView("dashboard");
      showReceipt(null);
      setRetrySignIn(false);
      setError("Your session expired. Sign in again to continue.");
      notifyAccountChange();
    }
    if (!user) return;
    window.addEventListener(sessionExpired, expireSession);
    return () => window.removeEventListener(sessionExpired, expireSession);
  }, [user]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signingIn) return;
    const credentials = new FormData(event.currentTarget);
    setSigningIn(true);
    setRetrySignIn(false);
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
        reportApiFailure(response);
        if (response.status === 403) {
          const failure: { error?: { code?: string } } | null = await response
            .json()
            .catch(() => null);
          if (failure?.error?.code === "ORIGIN_MISMATCH") {
            setError(
              "Clinic Inventory is configured for a different address. Open the app using the link provided by your clinic, or ask the person who set it up for the correct address.",
            );
            return;
          }
        }
        setRetrySignIn(response.status >= 500);
        setError(
          response.status === 423
            ? "Account temporarily locked. Try again in 15 minutes."
            : response.status === 429
              ? "Too many sign-in attempts. Wait a few minutes and try again."
              : response.status >= 500
                ? "Sign-in service is unavailable. Try again shortly."
                : "Unable to sign in. Check your email and password, then try again.",
        );
        return;
      }
      const account = (await response.json()) as ClinicUser;
      invalidateStockSnapshot();
      focusAfterSignIn.current = true;
      setUser(account);
      notifyAccountChange();
    } catch {
      setRetrySignIn(true);
      setError(
        "Unable to connect to Clinic Inventory. Check your connection and try again.",
      );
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
      if (!response.ok && response.status !== 401) {
        reportApiFailure(response);
        throw new Error("Logout failed");
      }
      changeAccount(null);
      setRetrySignIn(false);
      setError("");
    } catch {
      setError("Unable to sign out. Try again.");
    }
  }

  return (
    <div
      className={
        signedIn
          ? "inventory-app"
          : user
            ? "inventory-auth"
            : "inventory-auth sign-in"
      }
    >
      {signedIn && (
        <a className="inventory-skip" href="#inventory-content">
          Skip to inventory content
        </a>
      )}
      <header
        data-view={itemId ? "detail" : view}
        className={
          signedIn
            ? "inventory-header"
            : user
              ? "auth-header"
              : "sign-in-header"
        }
      >
        {user ? (
          <h1 className="clinic-wordmark">
            <img src="/clinic-192.png" alt="" width="32" height="32" />
            {signedIn && clinicName ? clinicName : "Clinic Inventory"}
          </h1>
        ) : (
          <div className="sign-in-brand">
            <img src="/clinic-192.png" alt="" width="36" height="36" />
            <span>Clinic Inventory</span>
          </div>
        )}
        {signedIn && user && (
          <div className="workspace-toolbar">
            <GlobalItemSearch openItem={openItem} />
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
          </div>
        )}
      </header>
      <main
        ref={main}
        tabIndex={-1}
        aria-label={signedIn ? "Inventory workspace" : undefined}
        className={
          signedIn ? "inventory-main" : user ? "auth-panel" : "sign-in-panel"
        }
      >
        {user && error && <p role="alert">{error}</p>}
        {checkingSession ? (
          <div role="status">
            <h1>Checking session…</h1>
          </div>
        ) : sessionUnavailable ? (
          <section>
            <h1>Unable to check your session</h1>
            <p role="alert">Check your connection and try again.</p>
            <button className="workspace-primary" onClick={retrySession}>
              Retry connection
            </button>
          </section>
        ) : user ? (
          <>
            {user.must_change_password || !user.privacy_acknowledged_at ? (
              <FirstLogin user={user} onChange={changeAccount} />
            ) : (
              <>
                <WorkspaceNavigation
                  user={user}
                  view={view}
                  onNavigate={navigate}
                />
                <div
                  className="inventory-content"
                  id="inventory-content"
                  tabIndex={-1}
                  ref={content}
                >
                  <Suspense fallback={<LoadingRows label="inventory" />}>
                    {itemId ? (
                      <StockDetail
                        id={itemId}
                        batchId={selectedBatchId}
                        openTransaction={openTransaction}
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
                        <Suspense fallback={<LoadingRows label="receiving" />}>
                          <Receiving
                            userId={user.id}
                            openTransaction={openTransaction}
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
                          userId={user.id}
                          openTransaction={openTransaction}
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
                          openStockDetail={
                            user.permissions.includes("move")
                              ? openItem
                              : undefined
                          }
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
                          key={transactionId ?? "history"}
                          initialTransactionId={transactionId}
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
                          openTransaction={openTransaction}
                        />
                      ) : view === "stock" ? (
                        <StockList
                          openItem={openItem}
                          canExport={user.permissions.includes("export")}
                        />
                      ) : view === "alerts" ? (
                        <Alerts initialType={alertType} openItem={openItem} />
                      ) : view === "settings" && user.role === "ADMIN" ? (
                        <ClinicSettings onSaved={setClinicName} />
                      ) : view === "account" ? (
                        <AccountSettings user={user} onChange={changeAccount} />
                      ) : view === "users" &&
                        user.permissions.includes("users") ? (
                        <UserManagement currentId={user.id} />
                      ) : (
                        <Dashboard
                          openTransaction={openTransaction}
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
                            navigate("alerts");
                            setAlertType(type);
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
          <SignInForm
            error={error}
            signingIn={signingIn}
            retry={retrySignIn}
            onSubmit={signIn}
          />
        )}
      </main>
    </div>
  );
}

function SignInForm({
  error,
  signingIn,
  retry,
  onSubmit,
}: {
  error: string;
  signingIn: boolean;
  retry: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <>
      <h1>Sign in</h1>
      <form className="sign-in-form" onSubmit={onSubmit}>
        {error && <p role="alert">{error}</p>}
        <label htmlFor="sign-in-email">Email</label>
        <input
          id="sign-in-email"
          name="email"
          type="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
        />
        <label htmlFor="sign-in-password">Password</label>
        <PasswordInput />
        <button className="workspace-primary" aria-disabled={signingIn}>
          {signingIn ? "Signing in…" : retry ? "Retry sign-in" : "Sign in"}
        </button>
        <span className="sign-in-status" role="status">
          {signingIn ? "Signing in" : ""}
        </span>
      </form>
      <p className="sign-in-help">
        Need a password reset? Contact your clinic administrator.
      </p>
    </>
  );
}

function PasswordInput() {
  const [visible, setVisible] = useState(false);
  return (
    <div className="sign-in-password">
      <input
        id="sign-in-password"
        name="password"
        type={visible ? "text" : "password"}
        autoComplete="current-password"
        autoCapitalize="none"
        spellCheck={false}
        required
      />
      <button
        type="button"
        aria-controls="sign-in-password"
        onClick={() => setVisible(!visible)}
      >
        {visible ? "Hide" : "Show"}
        <span className="sign-in-status"> password</span>
      </button>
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
