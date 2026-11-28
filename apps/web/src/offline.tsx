import { useEffect, useState, type ReactNode } from "react";
import { api, ApiError, connectionLost } from "./forms.js";
import { formatClinicDateTime } from "./clinic-dates.js";
import { clearMovementDrafts } from "./movement-drafts.js";

const key = "clinic-stock-snapshot";
const invalidationKey = "clinic-stock-invalidated";
const lifetime = 30 * 60 * 1000;
type Row = {
  sku: string;
  name: string;
  on_hand: number;
  unit: string;
  status: string;
};
type Snapshot = {
  updated: number;
  rows: Row[];
  total: number;
  clinicName?: string;
};
const stockStatuses: Record<string, string> = {
  OK: "In stock",
  LOW: "Low stock",
  OUT: "Out of stock",
};

export function clearStockSnapshot() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // The browser may disable storage.
  }
}

export function invalidateStockSnapshot() {
  clearStockSnapshot();
  clearMovementDrafts();
  try {
    localStorage.setItem(invalidationKey, crypto.randomUUID());
  } catch {
    // The browser may disable storage.
  }
}

function snapshotGeneration() {
  try {
    return localStorage.getItem(invalidationKey);
  } catch {
    return null;
  }
}

export async function rememberStock(signal: AbortSignal, clinicName: string) {
  const generation = snapshotGeneration();
  const { data, meta } = await api<{ data: Row[]; meta: { total: number } }>(
    "/stock?page=1",
    "GET",
    undefined,
    signal,
  ).catch((cause: unknown) => {
    if (
      cause instanceof ApiError &&
      (cause.status === 401 || cause.status === 403)
    )
      invalidateStockSnapshot();
    throw cause;
  });
  if (signal.aborted || generation !== snapshotGeneration()) return;
  const snapshot: Snapshot = {
    clinicName,
    updated: Date.now(),
    rows: data.map(({ sku, name, on_hand, unit, status }) => ({
      sku,
      name,
      on_hand,
      unit,
      status,
    })),
    total: meta.total,
  };
  try {
    sessionStorage.setItem(key, JSON.stringify(snapshot));
  } catch {
    // The browser may disable storage.
  }
}

function readSnapshot() {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return undefined;
    const snapshot = JSON.parse(raw) as Snapshot;
    if (Date.now() - snapshot.updated < lifetime) return snapshot;
  } catch {
    // An unavailable snapshot does not prevent opening the shell.
  }
  clearStockSnapshot();
  return undefined;
}

export function hasStockSnapshot() {
  return Boolean(readSnapshot());
}

function OfflineStock() {
  const [snapshot, setSnapshot] = useState(readSnapshot);
  useEffect(() => {
    const invalidate = (event: StorageEvent) => {
      if (event.key === invalidationKey) setSnapshot(undefined);
    };
    window.addEventListener("storage", invalidate);
    return () => window.removeEventListener("storage", invalidate);
  }, []);
  useEffect(() => {
    if (!snapshot) return;
    const timeout = window.setTimeout(
      () => {
        clearStockSnapshot();
        setSnapshot(undefined);
      },
      Math.max(0, snapshot.updated + lifetime - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [snapshot]);
  return (
    <div className="inventory-app">
      <header className="inventory-header">
        <h1 className="clinic-wordmark">
          <img src="/clinic-192.png" alt="" width="32" height="32" />
          {snapshot?.clinicName || "Clinic Inventory"}
        </h1>
      </header>
      <main className="ops-view offline-stock">
        <p className="ops-message" role="status">
          You are offline. Connect to save changes.
        </p>
        <h2>Stock</h2>
        {snapshot ? (
          <>
            <p>
              Last updated {formatClinicDateTime(snapshot.updated)}. Stock may
              be out of date.
            </p>
            {snapshot.total > snapshot.rows.length && (
              <p>
                Showing {snapshot.rows.length} of {snapshot.total} items.
              </p>
            )}
            {snapshot.rows.length ? (
              <ul className="offline-records">
                {snapshot.rows.map((row) => (
                  <li key={row.sku}>
                    <div>
                      <strong>{row.name}</strong>
                      <small>{row.sku}</small>
                    </div>
                    <div>
                      <strong>
                        {row.on_hand} {row.unit}
                      </strong>
                      <small>
                        {stockStatuses[row.status] ?? "Status unavailable"}
                      </small>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No active items in this snapshot.</p>
            )}
          </>
        ) : (
          <p>Connect to load the latest stock.</p>
        )}
        <fieldset disabled>
          <legend>Stock actions</legend>
          {["Receive", "Issue", "Adjust", "Dispose", "Approve"].map((label) => (
            <button key={label} type="button">
              {label}
            </button>
          ))}
        </fieldset>
      </main>
    </div>
  );
}

export function ConnectionBoundary({
  children,
}: {
  children: (reconnected: boolean) => ReactNode;
}) {
  const [online, setOnline] = useState(() => navigator.onLine);
  const [reconnected, setReconnected] = useState(false);
  useEffect(() => {
    function connect() {
      setReconnected(true);
      setOnline(true);
    }
    function disconnect() {
      setOnline(false);
    }
    function invalidate(event: StorageEvent) {
      if (event.key === invalidationKey) {
        clearStockSnapshot();
        clearMovementDrafts();
      }
    }
    window.addEventListener("storage", invalidate);
    window.addEventListener(connectionLost, disconnect);
    window.addEventListener("online", connect);
    window.addEventListener("offline", disconnect);
    return () => {
      window.removeEventListener("storage", invalidate);
      window.removeEventListener(connectionLost, disconnect);
      window.removeEventListener("online", connect);
      window.removeEventListener("offline", disconnect);
    };
  }, []);
  useEffect(() => {
    if (online) return;
    let active = true;
    const interval = window.setInterval(() => {
      if (!navigator.onLine) return;
      void fetch("/api/v1/health", {
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      })
        .then((response) => {
          if (!active || !response.ok) return;
          setReconnected(true);
          setOnline(true);
        })
        .catch(() => {});
    }, 5000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [online]);
  if (!online) return <OfflineStock />;
  return children(reconnected);
}
