import { LoadingRows } from "./loading-rows.js";
import { useEffect, useRef, useState } from "react";
import { ActionForm, api } from "./forms.js";
import { formatClinicDateTime } from "./clinic-dates.js";
import "./transactions.css";

const types = {
  RECEIVE: "Receipt",
  ISSUE: "Issue",
  RETURN: "Return",
  ADJUST: "Adjustment",
  DISPOSE: "Disposal",
  REVERSAL: "Reversal",
};
type Row = {
  id: string;
  txn_type: keyof typeof types;
  item_name: string;
  sku: string;
  batch_number: string;
  qty_change: number;
  occurred_at: string;
  performed_by_name: string;
  unit_cost_centavos: number;
  unit_cost_centavos_exact?: string;
  reason?: string | null;
  destination?: string | null;
  reference?: string | null;
  note?: string | null;
  receipt_id?: string | null;
  approval_id?: string | null;
  related_txn_id?: string | null;
  reversal_id?: string | null;
  reversal_audited_at?: string | null;
};
type Choice = { id: string; label: string; item_id?: string };
type Options = { items: Choice[]; batches: Choice[]; users: Choice[] };
type Page = { data: Row[]; meta: { total: number } };
const money = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
});
const pageSize = 25;
function formatCost(row: Row) {
  const centavos = BigInt(
    row.unit_cost_centavos_exact ?? row.unit_cost_centavos,
  );
  return money
    .formatToParts(centavos / 100n)
    .map(({ type, value }) =>
      type === "fraction" ? String(centavos % 100n).padStart(2, "0") : value,
    )
    .join("");
}

function ChoiceField({
  name,
  label,
  choices,
  value,
  onChange,
}: {
  name: string;
  label: string;
  choices: Choice[];
  value?: string;
  onChange?: (value: string) => void;
}) {
  return (
    <label className="ops-field">
      {label}
      <select
        name={name}
        aria-label={label}
        value={value}
        onChange={onChange && ((event) => onChange(event.target.value))}
      >
        <option value="">All</option>
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function Transactions({
  initialTransactionId,
  canReverse,
  canExport,
  openReceipt,
  openApproval,
}: {
  initialTransactionId?: string;
  canReverse: boolean;
  canExport: boolean;
  openReceipt: (id: string) => void;
  openApproval: (id: string) => void;
}) {
  const [options, setOptions] = useState<Options>();
  const [optionsError, setOptionsError] = useState(false);
  const [optionRevision, setOptionRevision] = useState(0);
  const [item, setItem] = useState("");
  const [batch, setBatch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page>();
  const [selected, setSelected] = useState(initialTransactionId);
  const [detail, setDetail] = useState<Row>();
  const listHeading = useRef<HTMLHeadingElement>(null);
  const detailRegion = useRef<HTMLElement>(null);
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [reversedId, setReversedId] = useState<string>();
  const [revision, setRevision] = useState(0);
  const url = "/transactions?" + (query ? query + "&" : "") + "page=" + page;
  useEffect(() => {
    let active = true;
    void api<Options>("/transactions/options").then(
      (result) => {
        if (active) setOptions(result);
      },
      () => {
        if (active) setOptionsError(true);
      },
    );
    return () => {
      active = false;
    };
  }, [optionRevision]);
  useEffect(() => {
    let active = true;
    void api<Page>(url).then(
      (result) => {
        if (active) setData(result);
      },
      (cause: Error) => {
        if (active) setError(cause.message);
      },
    );
    return () => {
      active = false;
    };
  }, [url, revision]);
  useEffect(() => {
    if (!selected) return;
    let active = true;
    void api<Row>("/transactions/" + selected).then(
      (result) => {
        if (active) setDetail(result);
      },
      (cause: Error) => {
        if (active) setDetailError(cause.message);
      },
    );
    return () => {
      active = false;
    };
  }, [selected, revision]);

  useEffect(() => {
    if (selected) detailRegion.current?.focus();
  }, [selected]);

  function open(id: string) {
    if (selected === id && !detailError) return;
    setDetail(undefined);
    setDetailError("");
    setReversedId(undefined);
    if (selected === id) setRevision((value) => value + 1);
    else setSelected(id);
  }

  function reload() {
    setError("");
    setRevision((value) => value + 1);
  }

  return (
    <section className="ops-view transaction-history">
      <header className="transaction-heading">
        <h2 tabIndex={-1} ref={listHeading}>
          Transactions
        </h2>
        {canExport && !selected && (
          <a
            href={
              "/api/v1/export/transactions.csv" + (query ? "?" + query : "")
            }
          >
            Export CSV
          </a>
        )}
      </header>
      <div className="transaction-index" hidden={Boolean(selected)}>
        <form
          className="ops-filters transaction-filters"
          aria-label="Transaction filters"
          onSubmit={(event) => {
            event.preventDefault();
            const params = new URLSearchParams();
            for (const [name, value] of new FormData(event.currentTarget)) {
              if (typeof value === "string" && value) params.set(name, value);
            }
            setData(undefined);
            setPage(1);
            setQuery(params.toString());
            reload();
          }}
        >
          <label className="ops-field">
            From
            <input name="from" type="date" />
          </label>
          <label className="ops-field">
            To
            <input name="to" type="date" />
          </label>
          <label className="ops-field">
            Type
            <select name="type" aria-label="Type">
              <option value="">All</option>
              {Object.entries(types).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <ChoiceField
            name="item_id"
            label="Item"
            choices={options?.items ?? []}
            value={item}
            onChange={(value) => {
              setItem(value);
              setBatch("");
            }}
          />
          <ChoiceField
            name="batch_id"
            label="Batch"
            choices={(options?.batches ?? []).filter(
              (entry) => !item || entry.item_id === item,
            )}
            value={batch}
            onChange={setBatch}
          />
          <ChoiceField
            name="performed_by"
            label="Performed by"
            choices={options?.users ?? []}
          />
          <button className="workspace-primary">Apply filters</button>
        </form>
        {optionsError && (
          <p role="alert">
            Could not load item, batch, and user choices.{" "}
            <button
              onClick={() => {
                setOptionsError(false);
                setOptionRevision((value) => value + 1);
              }}
            >
              Retry choices
            </button>
          </p>
        )}
        {error && (
          <p role="alert">
            {error} <button onClick={reload}>Try again</button>
          </p>
        )}
        {!data && !error && <LoadingRows label="transactions" />}
        {data && data.data.length === 0 && (
          <p className="ops-message">No transactions match these filters.</p>
        )}
        {data && data.data.length > 0 && (
          <div
            className="ops-table transaction-table"
            tabIndex={0}
            role="region"
            aria-label="Transaction history table"
          >
            <table role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">
                    Item
                  </th>
                  <th scope="col" role="columnheader">
                    Date and time
                  </th>
                  <th scope="col" role="columnheader">
                    Type
                  </th>
                  <th scope="col" role="columnheader">
                    Batch
                  </th>
                  <th scope="col" role="columnheader">
                    Quantity
                  </th>
                  <th scope="col" role="columnheader">
                    Destination or reason
                  </th>
                  <th scope="col" role="columnheader">
                    Performed by
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {data.data.map((row) => (
                  <tr role="row" key={row.id}>
                    <th
                      scope="row"
                      role="rowheader"
                      className="transaction-item"
                    >
                      <button
                        className="ops-item"
                        aria-expanded={selected === row.id}
                        onClick={(event) => {
                          detailTrigger.current = event.currentTarget;
                          open(row.id);
                        }}
                      >
                        {row.item_name}
                      </button>
                      <small>{row.sku}</small>
                    </th>
                    <td role="cell">
                      <span
                        className="transaction-mobile-label"
                        aria-hidden="true"
                      >
                        Date and time
                      </span>
                      {formatClinicDateTime(row.occurred_at)}
                    </td>
                    <td role="cell">
                      <span
                        className="transaction-mobile-label"
                        aria-hidden="true"
                      >
                        Type
                      </span>
                      {types[row.txn_type]}
                    </td>
                    <td role="cell">
                      <span
                        className="transaction-mobile-label"
                        aria-hidden="true"
                      >
                        Batch
                      </span>
                      {row.batch_number}
                    </td>
                    <td
                      role="cell"
                      className={
                        row.qty_change < 0
                          ? "transaction-out"
                          : "transaction-in"
                      }
                    >
                      <span
                        className="transaction-mobile-label"
                        aria-hidden="true"
                      >
                        Quantity
                      </span>
                      {row.qty_change > 0 ? "+" : ""}
                      {row.qty_change}
                    </td>
                    <td role="cell">
                      <span
                        className="transaction-mobile-label"
                        aria-hidden="true"
                      >
                        Destination or reason
                      </span>
                      {row.destination ?? row.reason ?? "—"}
                    </td>
                    <td role="cell">
                      <span
                        className="transaction-mobile-label"
                        aria-hidden="true"
                      >
                        Performed by
                      </span>
                      {row.performed_by_name}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.meta.total > pageSize && (
          <nav className="ops-pagination" aria-label="Transaction pages">
            <button
              disabled={page === 1}
              onClick={() => {
                setData(undefined);
                setError("");
                setPage(page - 1);
              }}
            >
              Previous
            </button>
            <span>
              Page {page} of {Math.ceil(data.meta.total / pageSize)}
            </span>
            <button
              disabled={page * pageSize >= data.meta.total}
              onClick={() => {
                setData(undefined);
                setError("");
                setPage(page + 1);
              }}
            >
              Next
            </button>
          </nav>
        )}
      </div>
      {selected && (
        <section
          className="transaction-detail"
          aria-label="Transaction details"
          ref={detailRegion}
          tabIndex={-1}
        >
          <header className="transaction-heading">
            <h3>
              {detail
                ? types[detail.txn_type] + " · " + detail.item_name
                : "Transaction details"}
            </h3>
            <button
              onClick={() => {
                setSelected(undefined);
                const trigger = detailTrigger.current;
                requestAnimationFrame(() => {
                  if (trigger?.isConnected) trigger.focus();
                  else listHeading.current?.focus();
                });
                setDetail(undefined);
                setDetailError("");
                setReversedId(undefined);
              }}
            >
              Close details
            </button>
          </header>
          {reversedId === selected && <p role="status">Reversal recorded.</p>}
          {detailError && (
            <p role="alert">
              {detailError}{" "}
              <button onClick={() => open(selected)}>Retry details</button>
            </p>
          )}
          {!detail && !detailError && (
            <LoadingRows label="transaction details" />
          )}
          {detail && (
            <>
              <dl className="transaction-facts">
                <div>
                  <dt>Batch</dt>
                  <dd>{detail.batch_number}</dd>
                </div>
                <div>
                  <dt>Quantity change</dt>
                  <dd>
                    {detail.qty_change > 0 ? "+" : ""}
                    {detail.qty_change}
                  </dd>
                </div>
                <div>
                  <dt>Unit cost</dt>
                  <dd>{formatCost(detail)}</dd>
                </div>
                <div>
                  <dt>Recorded by</dt>
                  <dd>{detail.performed_by_name}</dd>
                </div>
                <div>
                  <dt>Occurred</dt>
                  <dd>{formatClinicDateTime(detail.occurred_at)}</dd>
                </div>
                {detail.reversal_audited_at && (
                  <div>
                    <dt>Audit log recorded</dt>
                    <dd>{formatClinicDateTime(detail.reversal_audited_at)}</dd>
                  </div>
                )}
                {detail.destination && (
                  <div>
                    <dt>Destination</dt>
                    <dd>{detail.destination}</dd>
                  </div>
                )}
                {detail.reason && (
                  <div>
                    <dt>Reason</dt>
                    <dd>{detail.reason}</dd>
                  </div>
                )}
                {detail.note && (
                  <div>
                    <dt>Note</dt>
                    <dd>{detail.note}</dd>
                  </div>
                )}
                {detail.reference && (
                  <div>
                    <dt>Reference</dt>
                    <dd>{detail.reference}</dd>
                  </div>
                )}
              </dl>
              <div className="transaction-links">
                {detail.receipt_id && (
                  <button onClick={() => openReceipt(detail.receipt_id!)}>
                    Open receipt
                  </button>
                )}
                {detail.approval_id &&
                  (canReverse ? (
                    <button onClick={() => openApproval(detail.approval_id!)}>
                      Open approval
                    </button>
                  ) : (
                    <span>Approval {detail.approval_id}</span>
                  ))}
                {detail.related_txn_id && (
                  <button onClick={() => open(detail.related_txn_id!)}>
                    {detail.txn_type === "REVERSAL"
                      ? "Open original transaction"
                      : "Open related transaction"}
                  </button>
                )}
                {detail.reversal_id && (
                  <button onClick={() => open(detail.reversal_id!)}>
                    Open reversal
                  </button>
                )}
              </div>
              {canReverse && !detail.reversal_id && (
                <details key={detail.id}>
                  <summary>Reverse transaction</summary>
                  <ActionForm
                    label="Confirm reversal"
                    action={async (values) => {
                      const reversal = await api<{ id: string }>(
                        "/transactions/" + detail.id + "/reverse",
                        "POST",
                        { reason: String(values.get("reason") ?? "").trim() },
                      );
                      setReversedId(detail.id);
                      setDetail((current) =>
                        current?.id === detail.id
                          ? { ...current, reversal_id: reversal.id }
                          : current,
                      );
                      reload();
                    }}
                  >
                    <p>
                      This records a quantity change of {-detail.qty_change} for
                      batch {detail.batch_number}.
                    </p>
                    <label className="ops-field">
                      Reversal reason
                      <textarea name="reason" required maxLength={1000} />
                    </label>
                  </ActionForm>
                </details>
              )}
            </>
          )}
        </section>
      )}
    </section>
  );
}
