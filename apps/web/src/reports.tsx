import { useEffect, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { api } from "./forms.js";
import {
  clinicDateInput,
  formatClinicDate,
  formatClinicDateTime,
} from "./clinic-dates.js";
import "./reports.css";

type Column = readonly [key: string, label: string];
type Row = Record<string, string | number | null>;
type Results = {
  data: Row[];
  categories?: Row[];
  groups?: Row[];
  total_value_centavos?: string;
};
type Category = { id: string; name: string };
const item = ["item_name", "Item"] as const;
const sku = ["sku", "SKU"] as const;
const quantity = ["on_hand", "On hand"] as const;
const value = ["value_centavos", "Value (PHP)"] as const;
const category = ["category_name", "Category"] as const;
const reason = ["reason", "Reason"] as const;
const changed = ["qty_change", "Quantity change"] as const;
const costChange = ["value_change_centavos", "Value change (PHP)"] as const;
const definitions = {
  valuation: {
    label: "Valuation",
    columns: [item, sku, category, quantity, value],
  },
  usage: {
    label: "Usage",
    columns: [
      item,
      sku,
      ["destination", "Destination"],
      ["quantity_issued", "Issued"],
    ],
  },
  expiry: {
    label: "Expiry",
    columns: [
      item,
      sku,
      ["batch_number", "Batch"],
      ["expiry_date", "Expires"],
      quantity,
      ["value_centavos", "Value at risk (PHP)"],
    ],
  },
  adjustments: {
    label: "Adjustments",
    columns: [
      item,
      sku,
      ["batch_number", "Batch"],
      ["txn_type", "Type"],
      reason,
      changed,
      costChange,
      ["occurred_at", "Occurred"],
      ["performed_by_name", "Performed by"],
    ],
  },
} satisfies Record<string, { label: string; columns: Column[] }>;
type Report = keyof typeof definitions;
const integer = new Intl.NumberFormat("en-PH");

function cell(key: string, value: Row[string] | undefined) {
  if (value == null) return "—";
  if (key.endsWith("_centavos")) {
    const cents = BigInt(value);
    const absolute = cents < 0n ? -cents : cents;
    return (
      (cents < 0n ? "−" : "") +
      integer.format(absolute / 100n) +
      "." +
      String(absolute % 100n).padStart(2, "0")
    );
  }
  if (key === "occurred_at") return formatClinicDateTime(value);
  if (key === "expiry_date") return formatClinicDate(value);
  if (key === "txn_type") return value === "ADJUST" ? "Adjustment" : "Disposal";
  return value;
}

const reportPageSize = 100;

function ReportTable({
  label,
  columns,
  rows,
  paginate = false,
}: {
  label: string;
  columns: Column[];
  rows: Row[];
  paginate?: boolean;
}) {
  const [page, setPage] = useState(0);
  const [printing, setPrinting] = useState(false);
  const first = page * reportPageSize;
  const end = Math.min(first + reportPageSize, rows.length);
  const paginated = paginate && rows.length > reportPageSize;
  useEffect(() => {
    if (!paginated) return;
    const expand = () => flushSync(() => setPrinting(true));
    const collapse = () => setPrinting(false);
    window.addEventListener("beforeprint", expand);
    window.addEventListener("afterprint", collapse);
    return () => {
      window.removeEventListener("beforeprint", expand);
      window.removeEventListener("afterprint", collapse);
    };
  }, [paginated]);
  const visibleRows = paginated && !printing ? rows.slice(first, end) : rows;
  return (
    <>
      <div
        className="ops-table report-table mobile-card-table"
        role="region"
        aria-label={label}
        tabIndex={0}
      >
        <table role="table">
          <caption>{label}</caption>
          <thead role="rowgroup">
            <tr role="row">
              {columns.map(([key, title]) => (
                <th
                  role="columnheader"
                  key={key}
                  scope="col"
                  data-numeric={numeric(key)}
                >
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {visibleRows.map((row) => (
              <tr
                role="row"
                key={
                  String(
                    row.transaction_id ??
                      row.batch_id ??
                      row.item_id ??
                      row.category_id ??
                      row.reason,
                  ) +
                  ":" +
                  (row.destination ?? "")
                }
              >
                {columns.map(([key, title]) => (
                  <td
                    role="cell"
                    key={key}
                    data-column={title}
                    data-numeric={numeric(key)}
                  >
                    {cell(key, row[key])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {paginated && !printing && (
        <nav className="report-actions" aria-label={label + " pages"}>
          <button onClick={() => setPage(page - 1)} disabled={page === 0}>
            Previous
          </button>
          <span role="status">
            {first + 1} to {end} of {rows.length}
          </span>
          <button
            onClick={() => setPage(page + 1)}
            disabled={end === rows.length}
          >
            Next
          </button>
        </nav>
      )}
    </>
  );
}

function numeric(key: string) {
  return (
    key.endsWith("_centavos") ||
    ["on_hand", "qty_change", "quantity_issued"].includes(key)
  );
}

function ReportPanel({
  report,
  canExport,
}: {
  report: Report;
  canExport: boolean;
}) {
  const today = clinicDateInput();
  const start = today.slice(0, 7) + "-01";
  const [categories, setCategories] = useState<Category[]>();
  const [categoryError, setCategoryError] = useState(false);
  const [applied, setApplied] = useState<{ params: string }>();
  const [result, setResult] = useState<Results>();
  const [error, setError] = useState("");
  useEffect(() => {
    if (report !== "valuation") return;
    let active = true;
    void api<{ data: Category[] }>("/reports/categories").then(
      ({ data }) => {
        if (active) setCategories(data);
      },
      () => {
        if (active) setCategoryError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [report]);
  useEffect(() => {
    if (!applied) return;
    let active = true;
    void api<Results>(
      "/reports/" + report + (applied.params ? "?" + applied.params : ""),
    ).then(
      (data) => {
        if (active) setResult(data);
      },
      (cause: unknown) => {
        if (active)
          setError(
            cause instanceof Error
              ? cause.message
              : "Unable to load the report.",
          );
      },
    );
    return () => {
      active = false;
    };
  }, [applied, report]);
  function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(event.currentTarget))
      if (typeof value === "string" && value) params.set(key, value);
    setResult(undefined);
    setError("");
    setApplied({ params: params.toString() });
  }
  const query = applied?.params ? "?" + applied.params : "";
  const filters = new URLSearchParams(applied?.params);
  const byDestination = filters.get("group_by") === "destination";
  const columns = definitions[report].columns.filter(
    ([key]) => key !== "destination" || byDestination,
  );
  let scope = `${formatClinicDate(filters.get("from"))} – ${formatClinicDate(filters.get("to"))}`;
  if (report === "valuation") {
    const selected = categories?.find(
      ({ id }) => id === filters.get("category_id"),
    );
    scope = `As of ${formatClinicDate(filters.get("as_of"))} · ${selected?.name ?? "All categories"}`;
  } else if (report === "expiry") {
    scope = `Expiring within ${filters.get("within_days")} days`;
  } else if (report === "usage") {
    scope += byDestination ? " · By item and destination" : " · By item";
  }

  return (
    <>
      <form
        className="ops-filters report-filters"
        aria-label={definitions[report].label + " filters"}
        onSubmit={run}
      >
        {report === "valuation" && (
          <>
            <label className="ops-field">
              As of
              <input
                type="date"
                name="as_of"
                max={today}
                defaultValue={today}
                required
              />
            </label>
            <label className="ops-field">
              Category
              <select
                aria-label="Category"
                name="category_id"
                disabled={!categories}
              >
                <option value="">All categories</option>
                {categories?.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {(report === "usage" || report === "adjustments") && (
          <>
            <label className="ops-field">
              From
              <input type="date" name="from" defaultValue={start} required />
            </label>
            <label className="ops-field">
              To
              <input type="date" name="to" defaultValue={today} required />
            </label>
          </>
        )}
        {report === "usage" && (
          <label className="ops-field">
            Group by
            <select name="group_by" aria-label="Group by">
              <option value="item">Item</option>
              <option value="destination">Item and destination</option>
            </select>
          </label>
        )}
        {report === "expiry" && (
          <label className="ops-field">
            Within days
            <input
              type="number"
              name="within_days"
              min={0}
              max={36500}
              defaultValue={30}
              required
            />
          </label>
        )}
        <button className="workspace-primary">Run report</button>
      </form>
      {categoryError && (
        <p role="alert">
          Category choices could not load. You can still run valuation for all
          categories.
        </p>
      )}
      {applied && !result && !error && (
        <p className="ops-message" role="status">
          Running report…
        </p>
      )}
      {error && (
        <div className="ops-message" role="alert">
          {error}
          {applied && (
            <button
              onClick={() => {
                setError("");
                setApplied({ ...applied });
              }}
            >
              Retry report
            </button>
          )}
        </div>
      )}
      {result && (
        <section
          className="report-results"
          aria-label={definitions[report].label + " results"}
        >
          <header className="ops-section-heading">
            <div>
              <h3>{definitions[report].label} results</h3>
              <p className="ops-muted">{scope}</p>
            </div>
            <div className="report-actions">
              {canExport && (
                <a href={"/api/v1/export/reports/" + report + ".csv" + query}>
                  Export {definitions[report].label.toLowerCase()} CSV
                </a>
              )}
              <button onClick={() => window.print()}>Print</button>
            </div>
          </header>
          {result.total_value_centavos != null && (
            <p>
              Total value{" "}
              <strong>
                PHP {cell("value_centavos", result.total_value_centavos)}
              </strong>
            </p>
          )}
          {result.data.length ? (
            <>
              <ReportTable
                label={
                  report === "adjustments"
                    ? "Movements by reason"
                    : report === "expiry"
                      ? "Expiring batches"
                      : byDestination
                        ? "Results by item and destination"
                        : "Results by item"
                }
                columns={columns}
                rows={result.data}
                paginate
              />
              {!!result.categories?.length && (
                <ReportTable
                  label="Totals by category"
                  columns={[category, quantity, value]}
                  rows={result.categories}
                />
              )}
              {!!result.groups?.length && (
                <ReportTable
                  label="Totals by reason"
                  columns={[reason, changed, costChange]}
                  rows={result.groups}
                />
              )}
            </>
          ) : (
            <p className="ops-message">No results match this report.</p>
          )}
        </section>
      )}
    </>
  );
}

export default function Reports({ canExport }: { canExport: boolean }) {
  const [report, setReport] = useState<Report>("valuation");
  return (
    <section className="ops-view reports-view">
      <div className="ops-heading">
        <h2>Reports</h2>
      </div>
      <nav className="report-tabs ledger-tabs" aria-label="Report types">
        {(Object.keys(definitions) as Report[])
          .filter((tab) => tab !== "adjustments" || canExport)
          .map((tab) => (
            <button
              key={tab}
              aria-pressed={report === tab}
              onClick={() => setReport(tab)}
            >
              {definitions[tab].label}
            </button>
          ))}
      </nav>
      <ReportPanel key={report} report={report} canExport={canExport} />
      {canExport && (
        <details className="report-downloads">
          <summary>Full inventory downloads</summary>
          <div className="report-actions">
            <a href="/api/v1/export/items.csv">Download full catalog CSV</a>
            <a href="/api/v1/export/stock.csv">Download current stock CSV</a>
          </div>
        </details>
      )}
    </section>
  );
}
