import { LoadingRows } from "./loading-rows.js";
import { useEffect, useRef, useState } from "react";
import { allReferences, ItemPanel, type ItemDetail } from "./catalog.js";
import { ActionForm, api } from "./forms.js";
import { MovementForm } from "./stock-movements.js";
import {
  formatClinicDate as date,
  formatClinicDateTime,
} from "./clinic-dates.js";
import { lookupItem, ScanButton } from "./scanner.js";

const alertLabels = {
  EXPIRED_WITH_STOCK: "Expired with stock",
  OUT: "Out of stock",
  LOW: "Low stock",
  NEAR_EXPIRY: "Near expiry",
};
const stockLabels = {
  OK: "In stock",
  LOW: alertLabels.LOW,
  OUT: alertLabels.OUT,
};
const movementLabels: Record<string, string> = {
  RECEIVE: "Received",
  ISSUE: "Issued",
  ADJUST: "Adjusted",
  DISPOSE: "Disposed",
  RETURN: "Returned",
  REVERSAL: "Reversed",
};
const alertTypes = Object.keys(alertLabels) as AlertType[];
type AlertType = keyof typeof alertLabels;
type OpenItem = (id: string, batchId?: string) => void;
type Alert = {
  type: AlertType;
  item_id: string;
  name: string;
  sku: string;
  on_hand: number;
  batch_id: string | null;
  batch_number: string | null;
  expiry_date: string | null;
};
type StockRow = {
  item_id: string;
  name: string;
  sku: string;
  category_name: string;
  on_hand: number;
  unit: string;
  batch_count: number;
  reorder_level: number;
  location_name: string | null;
  nearest_expiry: string | null;
  status: keyof typeof stockLabels;
};
type Movement = {
  id: string;
  item_name: string;
  txn_type: string;
  qty_change: number;
  batch_number: string;
  occurred_at: string;
  performed_by_name: string;
  receipt_id: string | null;
};
type DashboardData = {
  near_expiry_days: number;
  counts: Record<AlertType, number>;
  alerts: Alert[];
  transactions: Movement[];
};
type Settings = {
  clinic_name: string;
  dpo_name: string;
  dpo_email: string;
  near_expiry_days: number;
  adjustment_approval_units: number;
  adjustment_approval_percent: number;
  currency: string;
};
type Page<T> = {
  data: T[];
  meta: { total: number; page_size: number; page: number };
};
function useData<Path extends string, T>(
  path: Path | null,
  load: (path: Path) => Promise<T>,
) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    path: string;
    revision: number;
    data?: T;
    failed?: boolean;
  }>();
  useEffect(() => {
    if (path === null) return;
    let active = true;
    void load(path).then(
      (data) => {
        if (active) setResult({ path, revision, data });
      },
      () => {
        if (active) setResult({ path, revision, failed: true });
      },
    );
    return () => {
      active = false;
    };
  }, [path, revision, load]);
  const current =
    result?.path === path && result.revision === revision ? result : undefined;
  return { ...current, retry: () => setRevision((value) => value + 1) };
}

function Wait({
  failed,
  retry,
  label,
}: {
  failed?: boolean;
  retry: () => void;
  label: string;
}) {
  return failed ? (
    <div className="ops-message">
      <p role="alert">Could not load {label}.</p>
      <button onClick={retry}>Try again</button>
    </div>
  ) : (
    <LoadingRows label={label} />
  );
}

function Severity({ type }: { type: AlertType | "OK" }) {
  return (
    <span className="ops-status" data-type={type}>
      {type === "OK" ? stockLabels.OK : alertLabels[type]}
    </span>
  );
}

function AlertList({
  alerts,
  openItem,
}: {
  alerts: Alert[];
  openItem: OpenItem;
}) {
  if (!alerts.length)
    return <p className="ops-message">No matching stock alerts.</p>;
  return (
    <ul className="ops-list">
      {alerts.map((alert) => (
        <li key={alert.type + (alert.batch_id ?? alert.item_id)}>
          <div>
            <button
              className="ops-item"
              aria-label={
                alert.batch_number
                  ? `${alert.name}, batch ${alert.batch_number}, ${alertLabels[alert.type]}`
                  : undefined
              }
              onClick={() =>
                openItem(alert.item_id, alert.batch_id ?? undefined)
              }
            >
              {alert.name}
            </button>
            <span className="ops-muted">
              {alert.batch_number
                ? `Batch ${alert.batch_number} · ${date(alert.expiry_date)}`
                : alert.sku}
            </span>
          </div>
          <div className="ops-list-status">
            <Severity type={alert.type} />
            <span>{alert.on_hand} on hand</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Dashboard({
  openTransactions,
  openTransaction,
  openAlerts,
  openItem,
  openReceive,
  openIssue,
}: {
  openAlerts: (type: AlertType | "") => void;
  openTransactions: () => void;
  openTransaction: (id: string) => void;
  openItem: OpenItem;
  openReceive?: () => void;
  openIssue?: () => void;
}) {
  const result = useData("/dashboard", api<DashboardData>);
  const data = result.data;
  return (
    <section className="ops-view dashboard-view">
      <div className="ops-heading dashboard-heading">
        <h2>Dashboard</h2>
        {(openReceive || openIssue) && (
          <div className="ops-heading">
            {openReceive && (
              <button onClick={openReceive}>Receive stock</button>
            )}
            {openIssue && (
              <button className="workspace-primary" onClick={openIssue}>
                Issue stock
              </button>
            )}
          </div>
        )}
      </div>
      {!data ? (
        <Wait {...result} label="dashboard" />
      ) : (
        <>
          <section
            aria-labelledby="stock-alert-summary-title"
            className="dashboard-summary"
          >
            <h3 id="stock-alert-summary-title">Stock alerts</h3>
            <div
              className="alert-register"
              role="group"
              aria-label="Stock alert counts"
            >
              {alertTypes.map((type) => (
                <button
                  key={type}
                  data-type={type}
                  data-active={data.counts[type] > 0}
                  onClick={() => openAlerts(type)}
                >
                  <span>
                    {alertLabels[type]}
                    {type === "NEAR_EXPIRY" && (
                      <small>Within {data.near_expiry_days} days</small>
                    )}
                  </span>
                  <strong>{data.counts[type].toLocaleString("en-PH")}</strong>
                </button>
              ))}
            </div>
          </section>
          <div className="dashboard-register">
            <section className="dashboard-attention">
              <div className="ops-section-heading">
                <h3>Needs attention</h3>
                <button onClick={() => openAlerts("")}>All alerts</button>
              </div>
              <AlertList alerts={data.alerts} openItem={openItem} />
            </section>
            <section className="dashboard-movements">
              <div className="ops-section-heading">
                <h3>Recent movements</h3>
                <button onClick={openTransactions}>View history</button>
              </div>
              {data.transactions.length ? (
                <ul className="ops-list">
                  {data.transactions.map((movement) => (
                    <li key={movement.id}>
                      <div>
                        {movement.receipt_id ? (
                          <a
                            className="ops-item"
                            href={`?receipt=${encodeURIComponent(movement.receipt_id)}`}
                          >
                            {movement.item_name}
                          </a>
                        ) : (
                          <button
                            className="ops-item"
                            onClick={() => openTransaction(movement.id)}
                          >
                            {movement.item_name}
                          </button>
                        )}
                        <span className="ops-muted">
                          {movement.performed_by_name} ·{" "}
                          {formatClinicDateTime(movement.occurred_at)}
                        </span>
                      </div>
                      <div className="ops-list-status">
                        <span>
                          {movementLabels[movement.txn_type] ??
                            movement.txn_type}{" "}
                          {movement.qty_change > 0 ? "+" : ""}
                          {movement.qty_change}
                        </span>
                        <span className="ops-muted">
                          {movement.batch_number}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ops-message">No stock movements recorded.</p>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  );
}

function Pagination({
  meta,
  change,
}: {
  meta: Page<unknown>["meta"];
  change: (page: number) => void;
}) {
  if (meta.page === 1 && meta.total <= meta.page_size) return null;
  return (
    <div className="ops-pagination">
      <button disabled={meta.page <= 1} onClick={() => change(meta.page - 1)}>
        Previous
      </button>
      <span>Page {meta.page}</span>
      <button
        disabled={meta.page * meta.page_size >= meta.total}
        onClick={() => change(meta.page + 1)}
      >
        Next
      </button>
    </div>
  );
}

export function Alerts({
  initialType,
  openItem,
}: {
  initialType: AlertType | "";
  openItem: OpenItem;
}) {
  const [type, setType] = useState(initialType);
  const [page, setPage] = useState(1);
  const result = useData(
    `/alerts?page=${page}${type ? "&type=" + type : ""}`,
    api<Page<Alert>>,
  );
  const total = result.data?.meta.total;
  return (
    <section className="ops-view alerts-view">
      <h2>Stock alerts</h2>
      <label className="ops-field">
        Alert type
        <select
          value={type}
          onChange={(event) => {
            setType(event.target.value as typeof type);
            setPage(1);
          }}
        >
          <option value="">All alerts</option>
          {alertTypes.map((entry) => (
            <option key={entry} value={entry}>
              {alertLabels[entry]}
            </option>
          ))}
        </select>
      </label>
      <span className="visually-hidden" role="status">
        {total === undefined
          ? ""
          : `${total} matching stock ${total === 1 ? "alert" : "alerts"}`}
      </span>
      {result.data ? (
        <>
          <AlertList alerts={result.data.data} openItem={openItem} />
          <Pagination meta={result.data.meta} change={setPage} />
        </>
      ) : (
        <Wait {...result} label="stock alerts" />
      )}
    </section>
  );
}

export function StockList({
  openItem,
  canExport,
}: {
  openItem: OpenItem;
  canExport: boolean;
}) {
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [scanError, setScanError] = useState("");
  const [scanning, setScanning] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const appliedCount = [...new URLSearchParams(filter).keys()].filter(
    (key) => key !== "q",
  ).length;
  const [page, setPage] = useState(1);
  const categories = useData("/categories", allReferences);
  const locations = useData("/storage-locations", allReferences);
  const result = useData(
    `/stock?page=${page}${filter && "&" + filter}`,
    api<Page<StockRow>>,
  );
  function clearFilters() {
    form.current?.reset();
    setFilter("");
    setPage(1);
  }
  async function scan(code: string) {
    setScanning(true);
    setScanError("");
    try {
      const item = await lookupItem<{ id: string }>(code);
      openItem(item.id);
    } catch (error) {
      setScanError(
        error instanceof Error
          ? error.message
          : "Unable to look up the scanned item. Enter the code to search.",
      );
    } finally {
      setScanning(false);
    }
  }
  return (
    <section className="ops-view stock-view">
      <h2>Stock</h2>
      <form
        className="ops-filters stock-filters"
        ref={form}
        onSubmit={(event) => {
          event.preventDefault();
          const query = new URLSearchParams();
          for (const [key, value] of new FormData(event.currentTarget))
            if (value) query.set(key, String(value));
          setPage(1);
          setFilter(query.toString());
          setScanError("");
        }}
      >
        <label className="ops-field">
          Search by item, SKU or barcode
          <input type="search" name="q" maxLength={200} />
        </label>
        <div className="stock-mobile-tools">
          <ScanButton disabled={scanning} onCode={(code) => void scan(code)} />
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="stock-filter-options"
            onClick={() => setExpanded(!expanded)}
          >
            Filters{appliedCount ? ` (${appliedCount})` : ""}
          </button>
        </div>
        <div
          className="stock-filter-options"
          id="stock-filter-options"
          data-expanded={expanded}
        >
          <label className="ops-field">
            Stock status
            <select name="status">
              <option value="">All statuses</option>
              {Object.entries(stockLabels).map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="ops-field">
            Category
            <select name="category_id">
              <option value="">All categories</option>
              {categories.data?.map((entry) => (
                <option value={entry.id} key={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          <label className="ops-field">
            Location
            <select name="storage_location_id">
              <option value="">All locations</option>
              {locations.data?.map((entry) => (
                <option value={entry.id} key={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button className="workspace-primary">
          <span className="stock-apply-label">Apply filters</span>
          <span className="stock-search-label">Search</span>
        </button>
        {filter && (
          <button type="button" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </form>
      {canExport && result.data && (
        <div className="report-actions">
          <a href={"/api/v1/export/stock.csv" + (filter ? "?" + filter : "")}>
            Export stock CSV
          </a>
        </div>
      )}
      {scanError && <p role="alert">{scanError}</p>}
      {(categories.failed || locations.failed) && (
        <p role="alert">
          Some filter options could not load.{" "}
          <button
            onClick={() => {
              categories.retry();
              locations.retry();
            }}
          >
            Retry filters
          </button>
        </p>
      )}
      {!result.data ? (
        <Wait {...result} label="stock" />
      ) : (
        <>
          {result.data.data.length ? (
            <div
              className="ops-table stock-table"
              tabIndex={0}
              role="region"
              aria-label="Stock items"
            >
              <table role="table" aria-label="Stock">
                <thead role="rowgroup">
                  <tr role="row">
                    <th scope="col" role="columnheader">
                      Item
                    </th>
                    <th scope="col" role="columnheader">
                      Category
                    </th>
                    <th scope="col" role="columnheader">
                      On hand
                    </th>
                    <th scope="col" role="columnheader">
                      Batches
                    </th>
                    <th scope="col" role="columnheader">
                      Reorder level
                    </th>
                    <th scope="col" role="columnheader">
                      Status
                    </th>
                    <th scope="col" role="columnheader">
                      Nearest expiry
                    </th>
                    <th scope="col" role="columnheader">
                      Location
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {result.data.data.map((item) => (
                    <tr role="row" key={item.item_id}>
                      <th scope="row" role="rowheader">
                        <button
                          className="ops-item"
                          onClick={() => openItem(item.item_id)}
                        >
                          {item.name}
                        </button>
                        <span className="ops-muted">{item.sku}</span>
                      </th>
                      <td role="cell">
                        <span className="stock-field-label" aria-hidden="true">
                          Category
                        </span>
                        <span>{item.category_name}</span>
                      </td>
                      <td role="cell">
                        <span className="stock-field-label" aria-hidden="true">
                          On hand
                        </span>
                        <span>
                          {item.on_hand} {item.unit}
                        </span>
                      </td>
                      <td role="cell">
                        <span className="stock-field-label" aria-hidden="true">
                          Batches
                        </span>
                        <span>{item.batch_count}</span>
                      </td>
                      <td role="cell">
                        <span className="stock-field-label" aria-hidden="true">
                          Reorder level
                        </span>
                        <span>{item.reorder_level}</span>
                      </td>
                      <td role="cell">
                        <span className="stock-field-label" aria-hidden="true">
                          Status
                        </span>
                        <span>
                          <Severity type={item.status} />
                        </span>
                      </td>
                      <td role="cell">
                        <span className="stock-field-label" aria-hidden="true">
                          Nearest expiry
                        </span>
                        <span>{date(item.nearest_expiry)}</span>
                      </td>
                      <td role="cell">
                        <span className="stock-field-label" aria-hidden="true">
                          Location
                        </span>
                        <span>{item.location_name ?? "—"}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="ops-message">
              {filter
                ? "No items match these filters. Clear filters to see all stock."
                : "No active stock items yet."}
            </p>
          )}
          <Pagination meta={result.data.meta} change={setPage} />
        </>
      )}
    </section>
  );
}

const loadEditReferences = () =>
  Promise.all([
    allReferences("/categories"),
    allReferences("/storage-locations"),
  ]);

export function StockDetail({
  id,
  batchId,
  openTransaction,
  canAdjust,
  close,
  editable,
  onUpdated,
  onReceive,
  onIssue,
}: {
  id: string;
  batchId?: string;
  openTransaction: (id: string) => void;
  canAdjust: boolean;
  close: () => void;
  editable: boolean;
  onUpdated: () => void;
  onReceive?: (item: ItemDetail) => void;
  onIssue?: (item: ItemDetail) => void;
}) {
  const result = useData("/items/" + encodeURIComponent(id), api<ItemDetail>);
  const [applied, setApplied] = useState<{
    itemId: string;
    transactionId: string;
  }>();
  const region = useRef<HTMLElement>(null);
  useEffect(() => {
    region.current?.focus();
  }, [id]);
  return (
    <section
      className="ops-view catalog ops-detail"
      ref={region}
      tabIndex={-1}
      aria-label="Stock item details"
    >
      {applied?.itemId === id && (
        <p className="ops-message" role="status">
          Movement recorded.{" "}
          <button onClick={() => openTransaction(applied.transactionId)}>
            View transaction
          </button>
        </p>
      )}
      {result.data ? (
        <StockItemPanel
          key={id}
          item={result.data}
          batchId={batchId}
          openTransaction={openTransaction}
          canAdjust={canAdjust}
          onMovementApplied={(transactionId) => {
            setApplied({ itemId: id, transactionId });
            result.retry();
            onUpdated();
          }}
          editable={editable}
          close={close}
          onReceive={onReceive}
          onIssue={onIssue}
          refresh={() => {
            result.retry();
            onUpdated();
          }}
        />
      ) : (
        <>
          <button onClick={close}>Close item</button>
          <Wait {...result} label="item details" />
        </>
      )}
    </section>
  );
}

function StockItemPanel({
  item,
  batchId,
  openTransaction,
  canAdjust,
  onMovementApplied,
  editable,
  close,
  refresh,
  onReceive,
  onIssue,
}: {
  item: ItemDetail;
  batchId?: string;
  openTransaction: (id: string) => void;
  canAdjust: boolean;
  onMovementApplied: (transactionId: string) => void;
  editable: boolean;
  close: () => void;
  refresh: () => void;
  onReceive?: (item: ItemDetail) => void;
  onIssue?: (item: ItemDetail) => void;
}) {
  const refs = useData(editable ? "catalog" : null, loadEditReferences);
  return (
    <>
      <ItemPanel
        item={item}
        batchId={batchId}
        openTransaction={openTransaction}
        headingLevel={2}
        actions={
          <>
            {item.is_active && (onReceive || onIssue) && (
              <div className="item-detail-actions">
                {onReceive && (
                  <button onClick={() => onReceive(item)}>
                    Receive this item
                  </button>
                )}
                {onIssue && (
                  <button
                    className="workspace-primary"
                    onClick={() => onIssue(item)}
                  >
                    Issue this item
                  </button>
                )}
              </div>
            )}
            {item.is_active && canAdjust && (
              <MovementForm
                key={batchId ?? item.id}
                draftKey={item.id}
                batches={item.batches}
                initialBatchId={batchId}
                onApplied={onMovementApplied}
              />
            )}
            {editable && !refs.data && (
              <Wait {...refs} label="item editing options" />
            )}
          </>
        }
        editable={editable && Boolean(refs.data)}
        categories={refs.data?.[0] ?? []}
        locations={refs.data?.[1] ?? []}
        close={close}
        refresh={refresh}
      />
    </>
  );
}

export function ClinicSettings({
  onSaved,
}: {
  onSaved: (name: string) => void;
}) {
  const result = useData("/settings", api<Settings>);
  const [saved, setSaved] = useState<Settings>();
  const data = saved ?? result.data;
  return (
    <section className="ops-view settings-view">
      <h2>Clinic settings</h2>
      {!data ? (
        <Wait {...result} label="clinic settings" />
      ) : (
        <>
          <p>Currency: {data.currency}</p>
          <ActionForm
            label="Save clinic settings"
            action={async (fields) => {
              const values = {
                clinic_name: String(fields.get("clinic_name")),
                dpo_name: String(fields.get("dpo_name")),
                dpo_email: String(fields.get("dpo_email")),
                near_expiry_days: Number(fields.get("near_expiry_days")),
                adjustment_approval_units: Number(
                  fields.get("adjustment_approval_units"),
                ),
                adjustment_approval_percent: Number(
                  fields.get("adjustment_approval_percent"),
                ),
              };
              const changes = Object.fromEntries(
                (Object.keys(values) as (keyof typeof values)[])
                  .filter((key) => values[key] !== data[key])
                  .map((key) => [key, values[key]]),
              );
              if (Object.keys(changes).length === 0) return;
              const updated = await api<Settings>(
                "/settings",
                "PATCH",
                changes,
              );
              setSaved(updated);
              onSaved(updated.clinic_name);
            }}
          >
            <fieldset className="ops-settings">
              <legend>Clinic details</legend>
              <label className="ops-field">
                Clinic name
                <input
                  name="clinic_name"
                  defaultValue={data.clinic_name}
                  maxLength={200}
                  required
                />
              </label>
              <label className="ops-field">
                Data protection officer name
                <input
                  name="dpo_name"
                  defaultValue={data.dpo_name}
                  maxLength={200}
                  required
                />
              </label>
              <label className="ops-field">
                Data protection officer email
                <input
                  name="dpo_email"
                  type="email"
                  defaultValue={data.dpo_email}
                  maxLength={254}
                  required
                />
              </label>
            </fieldset>
            <fieldset className="ops-settings">
              <legend>Stock thresholds</legend>
              <label className="ops-field">
                Near-expiry window (days)
                <input
                  name="near_expiry_days"
                  type="number"
                  min={0}
                  max={36500}
                  defaultValue={data.near_expiry_days}
                  required
                />
              </label>
              <label className="ops-field">
                Adjustment approval threshold (units)
                <input
                  name="adjustment_approval_units"
                  type="number"
                  min={0}
                  max={2147483647}
                  defaultValue={data.adjustment_approval_units}
                  required
                />
              </label>
              <label className="ops-field">
                Adjustment approval threshold (%)
                <input
                  name="adjustment_approval_percent"
                  type="number"
                  min={0}
                  max={2147483647}
                  defaultValue={data.adjustment_approval_percent}
                  required
                />
              </label>
            </fieldset>
          </ActionForm>
        </>
      )}
    </section>
  );
}
