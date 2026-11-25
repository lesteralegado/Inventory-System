import { lookupItem, ScanButton } from "./scanner.js";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "./forms.js";
import "./receiving.css";

interface ItemOption {
  id: string;
  name: string;
  sku: string;
  has_expiry: boolean;
}
interface Supplier {
  id: string;
  name: string;
  is_active: boolean;
}
interface BatchOption {
  batch_number: string;
  expiry_date: string | null;
}
interface DraftLine {
  item_id: string;
  batch_number: string;
  expiry_date: string | null;
  quantity: number;
  unit_cost_centavos: number;
}
interface ReceiptDraft {
  delivery_reference: string;
  supplier_id: string | null;
  received_on: string;
  notes: string;
  lines: DraftLine[];
}
interface ReceiptLine extends Pick<
  DraftLine,
  "batch_number" | "quantity" | "unit_cost_centavos"
> {
  transaction_id: string;
  item_name: string;
  expiry_date?: string | null;
}
interface SavedReceipt {
  id: string;
  delivery_reference: string | null;
  received_on: string;
  supplier_name: string | null;
  receiver_name: string;
  notes?: string | null;
  lines: ReceiptLine[];
}
interface LineChoice {
  item: ItemOption;
  batches: BatchOption[];
}

const today = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format();
const number = new Intl.NumberFormat("en-PH");
function money(centavos: bigint) {
  return (
    "₱" +
    number.format(centavos / 100n) +
    "." +
    String(centavos % 100n).padStart(2, "0")
  );
}
function total(lines: Pick<DraftLine, "quantity" | "unit_cost_centavos">[]) {
  return money(
    lines.reduce(
      (sum, line) =>
        sum + BigInt(line.quantity) * BigInt(line.unit_cost_centavos),
      0n,
    ),
  );
}
function read(form: FormData, key: string) {
  return String(form.get(key) ?? "").trim();
}

export default function Receiving({
  receiptId,
  onReceipt,
  canReceive,
  initialChoice,
}: {
  receiptId: string | null;
  onReceipt: (id: string | null) => void;
  canReceive: boolean;
  initialChoice?: LineChoice;
}) {
  const [receipt, setReceipt] = useState<SavedReceipt>();
  const [error, setError] = useState<{ id: string; message: string }>();
  useEffect(() => {
    if (!receiptId || receiptId === receipt?.id) return;
    let canceled = false;
    void api<SavedReceipt>("/receipts/" + encodeURIComponent(receiptId))
      .then((value) => {
        if (!canceled) setReceipt(value);
      })
      .catch((reason) => {
        if (!canceled)
          setError({
            id: receiptId,
            message:
              reason instanceof Error
                ? reason.message
                : "Unable to load receipt.",
          });
      });
    return () => {
      canceled = true;
    };
  }, [receiptId, receipt?.id]);

  if (receiptId) {
    return (
      <section className="receiving">
        {receipt?.id === receiptId ? (
          <ReceiptView receipt={receipt} />
        ) : error?.id === receiptId ? (
          <p role="alert">{error.message}</p>
        ) : (
          <p role="status">Loading receipt…</p>
        )}
        {canReceive && (
          <button
            className="receipt-controls"
            onClick={() => {
              setReceipt(undefined);
              setError(undefined);
              onReceipt(null);
            }}
          >
            Receive another delivery
          </button>
        )}
      </section>
    );
  }
  if (!canReceive) return null;
  return (
    <ReceiptForm
      initialChoice={initialChoice}
      onSaved={(saved) => {
        setReceipt(saved);
        onReceipt(saved.id);
      }}
    />
  );
}

function ReceiptForm({
  onSaved,
  initialChoice,
}: {
  onSaved: (receipt: SavedReceipt) => void;
  initialChoice?: LineChoice;
}) {
  const [lineKeys, setLineKeys] = useState([1]);
  const [nextKey, setNextKey] = useState(2);
  const [choices, setChoices] = useState<
    Record<number, LineChoice | undefined>
  >(() => ({ 1: initialChoice }));
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierError, setSupplierError] = useState("");
  const [draft, setDraft] = useState<ReceiptDraft>();
  const reviewRegion = useRef<HTMLElement>(null);
  useEffect(() => {
    if (draft) reviewRegion.current?.focus();
  }, [draft]);
  const [errors, setErrors] = useState<ApiError["fields"]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let canceled = false;
    async function loadSuppliers() {
      const active: Supplier[] = [];
      for (let page = 1; !canceled; page++) {
        const response = await api<{
          data: Supplier[];
          meta: { total: number; page_size: number };
        }>(`/suppliers?page=${page}&page_size=100`);
        active.push(...response.data.filter((supplier) => supplier.is_active));
        if (page * response.meta.page_size >= response.meta.total) {
          if (!canceled) setSuppliers(active);
          return;
        }
      }
    }
    void loadSuppliers().catch(() => {
      if (!canceled) setSupplierError("Unable to load suppliers.");
    });
    return () => {
      canceled = true;
    };
  }, []);

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const errors: ApiError["fields"] = [];
    const lines = lineKeys.map((key, index) => {
      const item = choices[key]?.item;
      const expiry = read(fields, `expiry-${key}`);
      const batch = read(fields, `batch-${key}`);
      const price = read(fields, `price-${key}`);
      const [pesos, fraction = ""] = price.split(".");
      const centavos = /^\d+(\.\d{1,2})?$/.test(price)
        ? Number(pesos) * 100 + Number(fraction.padEnd(2, "0"))
        : NaN;
      if (!item)
        errors.push({
          path: `lines.${index}.item_id`,
          message: "Select an item.",
        });
      if (!batch)
        errors.push({
          path: `lines.${index}.batch_number`,
          message: "Enter a batch number.",
        });
      if (item?.has_expiry && !expiry)
        errors.push({
          path: `lines.${index}.expiry_date`,
          message: "Enter an expiry date.",
        });
      if (expiry && expiry < today())
        errors.push({
          path: `lines.${index}.expiry_date`,
          message: "Expiry date is in the past.",
        });
      if (!Number.isSafeInteger(centavos))
        errors.push({
          path: `lines.${index}.unit_cost_centavos`,
          message: "Enter a cost with up to two decimal places.",
        });
      return {
        item_id: item?.id ?? "",
        batch_number: batch,
        expiry_date: expiry || null,
        quantity: Number(read(fields, `quantity-${key}`)),
        unit_cost_centavos: centavos,
      };
    });
    setErrors(errors);
    if (errors.length) return;
    setDraft({
      delivery_reference: read(fields, "reference"),
      supplier_id: read(fields, "supplier") || null,
      received_on: read(fields, "received-on"),
      notes: read(fields, "notes"),
      lines,
    });
  }

  async function confirm() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      onSaved(await api<SavedReceipt>("/receipts", "POST", draft));
    } catch (error) {
      setErrors(
        error instanceof ApiError && error.fields.length
          ? error.fields
          : [
              {
                path: "",
                message:
                  error instanceof Error
                    ? error.message
                    : "Unable to save receipt.",
              },
            ],
      );
      setDraft(undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="receiving">
      <h2>Receive stock</h2>
      <form onSubmit={review} hidden={Boolean(draft)}>
        <fieldset>
          <legend>Delivery</legend>
          <label>
            Delivery reference <input name="reference" maxLength={200} />
          </label>
          <label>
            Supplier{" "}
            <select name="supplier">
              <option value="">No supplier</option>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </label>
          {supplierError && <p role="alert">{supplierError}</p>}
          <label>
            Received on{" "}
            <input
              name="received-on"
              type="date"
              defaultValue={today()}
              required
            />
          </label>
          <label>
            Notes <textarea name="notes" maxLength={4000} />
          </label>
        </fieldset>
        {lineKeys.map((key, index) => (
          <ReceivingLine
            key={key}
            lineKey={key}
            index={index}
            errors={errors.filter((error) =>
              error.path.startsWith(`lines.${index}.`),
            )}
            initialChoice={key === 1 ? initialChoice : undefined}
            onChoice={(choice) =>
              setChoices((previous) => ({ ...previous, [key]: choice }))
            }
            remove={
              lineKeys.length > 1
                ? () => {
                    setLineKeys((keys) =>
                      keys.filter((value) => value !== key),
                    );
                    setErrors([]);
                  }
                : undefined
            }
          />
        ))}
        {errors
          .filter((error) => !/^lines\.\d+\./.test(error.path))
          .map((error, index) => (
            <p role="alert" key={index}>
              {error.message}
            </p>
          ))}
        <div className="receipt-controls">
          <button
            type="button"
            disabled={lineKeys.length === 50}
            onClick={() => {
              setLineKeys((keys) => [...keys, nextKey]);
              setNextKey((value) => value + 1);
            }}
          >
            Add line
          </button>
          <button className="workspace-primary">Review receipt</button>
        </div>
      </form>
      {draft && (
        <section
          className="receipt-review"
          aria-label="Review receipt"
          ref={reviewRegion}
          tabIndex={-1}
        >
          <h3>Review receipt</h3>
          <dl>
            <dt>Delivery reference</dt>
            <dd>{draft.delivery_reference || "None"}</dd>
            <dt>Supplier</dt>
            <dd>
              {suppliers.find((supplier) => supplier.id === draft.supplier_id)
                ?.name ?? "None"}
            </dd>
            <dt>Received on</dt>
            <dd>{draft.received_on}</dd>
            {draft.notes && (
              <>
                <dt>Notes</dt>
                <dd>{draft.notes}</dd>
              </>
            )}
          </dl>
          <ol className="receipt-lines">
            {draft.lines.map((line, index) => {
              const choice = choices[lineKeys[index]!];
              const exists = choice?.batches.some(
                (batch) =>
                  batch.batch_number.toLowerCase() ===
                  line.batch_number.toLowerCase(),
              );
              return (
                <li key={lineKeys[index]}>
                  <div>
                    <strong>{choice?.item.name}</strong>
                    <span>
                      Batch {line.batch_number}
                      {exists ? "" : " (new batch)"}
                      {line.expiry_date && ` · Expires ${line.expiry_date}`}
                    </span>
                  </div>
                  <span>
                    {line.quantity} × {money(BigInt(line.unit_cost_centavos))}
                  </span>
                </li>
              );
            })}
          </ol>
          <p className="receipt-total">
            Total value <strong>{total(draft.lines)}</strong>
          </p>
          <div className="receipt-controls">
            <button disabled={busy} onClick={() => setDraft(undefined)}>
              Back to editing
            </button>
            <button
              className="workspace-primary"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy ? "Saving receipt…" : "Confirm receipt"}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}

function ReceivingLine({
  lineKey,
  index,
  errors,
  onChoice,
  remove,
  initialChoice,
}: {
  lineKey: number;
  index: number;
  errors: ApiError["fields"];
  onChoice: (choice: LineChoice | undefined) => void;
  remove?: () => void;
  initialChoice?: LineChoice;
}) {
  const listId = useId();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(initialChoice?.item);
  const selection = useRef(0);
  const [options, setOptions] = useState<{
    query: string;
    data: ItemOption[];
  }>();
  const [batches, setBatches] = useState<BatchOption[]>(
    initialChoice?.batches ?? [],
  );
  const [batchNumber, setBatchNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!search.trim() || selected) return;
    let canceled = false;
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({ q: search.trim() });
      void api<{ data: ItemOption[] }>("/items?" + query)
        .then((result) => {
          if (!canceled) setOptions({ query: search, data: result.data });
        })
        .catch(() => {
          if (!canceled) setError("Unable to search items.");
        });
    }, 200);
    return () => {
      canceled = true;
      window.clearTimeout(timer);
    };
  }, [search, selected]);

  async function select(item: ItemOption) {
    const requestId = ++selection.current;
    setSelected(item);
    setSearch("");
    setError("");
    setBatchNumber("");
    setExpiry("");
    setBatches([]);
    onChoice({ item, batches: [] });
    try {
      const batches = await api<BatchOption[]>(
        "/items/" + item.id + "/batches?include_empty=true",
      );
      if (requestId !== selection.current) return;
      setBatches(batches);
      onChoice({ item, batches });
    } catch {
      if (requestId === selection.current)
        setError(
          "Unable to load existing batches. You can enter the batch number.",
        );
    }
  }

  async function selectCode(code: string) {
    if (!code.trim()) return;
    const requestId = ++selection.current;
    setError("");
    try {
      const item = await lookupItem<ItemOption>(code);
      if (requestId === selection.current) await select(item);
    } catch (cause) {
      if (requestId === selection.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to look up the item.",
        );
    }
  }

  return (
    <fieldset>
      <legend>Line {index + 1}</legend>
      {selected ? (
        <p className="receipt-selected">
          <strong>
            {selected.name} ({selected.sku})
          </strong>
          <button
            type="button"
            onClick={() => {
              selection.current++;
              setSelected(undefined);
              setBatches([]);
              setError("");
              onChoice(undefined);
            }}
          >
            Change item
          </button>
        </p>
      ) : (
        <>
          <label>
            Search for item{" "}
            <input
              value={search}
              maxLength={200}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing)
                  return;
                event.preventDefault();
                void selectCode(search);
              }}
              onChange={(event) => {
                selection.current++;
                setSearch(event.target.value);
                setError("");
              }}
            />
          </label>
          <ScanButton onCode={(code) => void selectCode(code)} />
          {search.trim() &&
            options?.query === search &&
            (options.data.length ? (
              <ul>
                {options.data.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => void select(item)}>
                      {item.name} ({item.sku})
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No active items match.</p>
            ))}
        </>
      )}
      <label>
        Batch number{" "}
        <input
          name={`batch-${lineKey}`}
          value={batchNumber}
          list={listId}
          maxLength={200}
          required
          onChange={(event) => {
            const value = event.target.value;
            setBatchNumber(value);
            const matchingBatch = batches.find(
              (batch) =>
                batch.batch_number.toLowerCase() === value.trim().toLowerCase(),
            );
            if (matchingBatch) setExpiry(matchingBatch.expiry_date ?? "");
          }}
        />
      </label>
      <datalist id={listId}>
        {batches.map((batch) => (
          <option key={batch.batch_number} value={batch.batch_number} />
        ))}
      </datalist>
      <label>
        Expiry date{" "}
        <input
          name={`expiry-${lineKey}`}
          type="date"
          value={expiry}
          required={selected?.has_expiry}
          onChange={(event) => setExpiry(event.target.value)}
        />
      </label>
      <label>
        Quantity{" "}
        <input
          name={`quantity-${lineKey}`}
          type="number"
          min={1}
          max={2147483647}
          step={1}
          required
        />
      </label>
      <label>
        Unit cost (PHP){" "}
        <input name={`price-${lineKey}`} inputMode="decimal" required />
      </label>
      {remove && (
        <button type="button" onClick={remove}>
          Remove line {index + 1}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {errors.map((error, index) => (
        <p key={index} role="alert">
          {error.message}
        </p>
      ))}
    </fieldset>
  );
}

function ReceiptView({ receipt }: { receipt: SavedReceipt }) {
  return (
    <article className="receipt-print">
      <h2>Receipt {receipt.delivery_reference || receipt.id}</h2>
      <dl>
        <dt>Received on</dt>
        <dd>{receipt.received_on}</dd>
        <dt>Received by</dt>
        <dd>{receipt.receiver_name}</dd>
        <dt>Supplier</dt>
        <dd>{receipt.supplier_name || "None"}</dd>
        {receipt.notes && (
          <>
            <dt>Notes</dt>
            <dd>{receipt.notes}</dd>
          </>
        )}
      </dl>
      <div className="receipt-table mobile-card-table">
        <table role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">
                Item
              </th>
              <th role="columnheader" scope="col">
                Batch
              </th>
              <th role="columnheader" scope="col">
                Expiry
              </th>
              <th role="columnheader" scope="col">
                Quantity
              </th>
              <th role="columnheader" scope="col">
                Unit cost
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {receipt.lines.map((line) => (
              <tr role="row" key={line.transaction_id}>
                <td role="cell" data-column="Item">
                  {line.item_name}
                </td>
                <td role="cell" data-column="Batch">
                  {line.batch_number}
                </td>
                <td role="cell" data-column="Expiry">
                  {line.expiry_date || "—"}
                </td>
                <td role="cell" data-column="Quantity">
                  {line.quantity}
                </td>
                <td role="cell" data-column="Unit cost">
                  {money(BigInt(line.unit_cost_centavos))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="receipt-total">
        Total value <strong>{total(receipt.lines)}</strong>
      </p>
      <div className="receipt-controls">
        <a href={`?receipt=${encodeURIComponent(receipt.id)}`}>
          Open saved receipt
        </a>
        <button onClick={() => window.print()}>Print receipt</button>
      </div>
    </article>
  );
}
