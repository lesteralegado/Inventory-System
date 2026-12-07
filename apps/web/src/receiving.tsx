import { lookupItem, ScanButton } from "./scanner.js";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, ApiError } from "./forms.js";
import { clinicDateInput, formatClinicDate } from "./clinic-dates.js";
import { DraftRecovery, movementDrafts } from "./movement-drafts.js";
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
type ReviewedReceipt = ReceiptDraft & { confirmation_id: string };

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

interface ReceiptEntry {
  lineKeys: number[];
  itemIds: Record<number, string>;
  fields: Record<string, string>;
}
const receiptEntries = movementDrafts<ReceiptEntry>();
type RestoredReceipt = Awaited<ReturnType<typeof restoreReceipt>>;
const receiptConfirmations = movementDrafts<{
  draft: ReviewedReceipt;
  entry: RestoredReceipt;
}>();
const retryMessage =
  "Receipt confirmation is pending. Retry to recover or save this delivery.";

async function restoreReceipt(entry: ReceiptEntry) {
  const choices: Record<number, LineChoice | undefined> = {};
  const fields = { ...entry.fields };
  const messages: string[] = [];
  for (const [index, key] of entry.lineKeys.entries()) {
    const id = entry.itemIds[key];
    if (!id) continue;
    let item: (ItemOption & { is_active: boolean }) | undefined;
    try {
      item = await api("/items/" + encodeURIComponent(id));
    } catch (cause) {
      if (!(cause instanceof ApiError && cause.status === 404)) throw cause;
    }
    if (!item?.is_active) {
      messages.push(`Line ${index + 1}: select an active item.`);
      fields[`batch-${key}`] = "";
      fields[`expiry-${key}`] = "";
      continue;
    }
    const batches = await api<BatchOption[]>(
      "/items/" + encodeURIComponent(id) + "/batches?include_empty=true",
    );
    choices[key] = { item, batches };
    const batch = batches.find(
      (row) =>
        row.batch_number.toLowerCase() ===
        fields[`batch-${key}`]?.trim().toLowerCase(),
    );
    if (batch && (batch.expiry_date ?? "") !== fields[`expiry-${key}`]) {
      fields[`expiry-${key}`] = batch.expiry_date ?? "";
      messages.push(
        `Line ${index + 1}: the expiry date was refreshed for batch ${batch.batch_number}.`,
      );
    }
  }
  return { lineKeys: entry.lineKeys, choices, fields, messages };
}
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
  userId,
  openTransaction,
  receiptId,
  onReceipt,
  canReceive,
  initialChoice,
}: {
  userId: string;
  openTransaction: (id: string) => void;
  receiptId: string | null;
  onReceipt: (id: string | null) => void;
  canReceive: boolean;
  initialChoice?: LineChoice;
}) {
  const [receipt, setReceipt] = useState<SavedReceipt>();
  const [error, setError] = useState<{ id: string; message: string }>();
  const [attempt, setAttempt] = useState(0);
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
  }, [receiptId, receipt?.id, attempt]);

  if (receiptId) {
    return (
      <section className="receiving">
        {receipt?.id === receiptId ? (
          <ReceiptView receipt={receipt} openTransaction={openTransaction} />
        ) : error?.id === receiptId ? (
          <>
            <p role="alert">{error.message}</p>
            <button
              onClick={() => {
                setError(undefined);
                setAttempt((value) => value + 1);
              }}
            >
              Retry receipt
            </button>
          </>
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
    <DraftRecovery
      key={userId}
      title="Receive stock"
      saved={
        receiptConfirmations.has(userId)
          ? undefined
          : receiptEntries.get(userId)
      }
      checkHistory={false}
      discard={() => receiptEntries.delete(userId)}
      restore={restoreReceipt}
    >
      {(restored) => (
        <ReceiptForm
          userId={userId}
          restored={restored}
          initialChoice={restored ? undefined : initialChoice}
          onSaved={(saved) => {
            receiptEntries.delete(userId);
            setReceipt(saved);
            onReceipt(saved.id);
          }}
        />
      )}
    </DraftRecovery>
  );
}

function ReceiptForm({
  userId,
  restored,
  onSaved,
  initialChoice,
}: {
  userId: string;
  restored?: RestoredReceipt;
  onSaved: (receipt: SavedReceipt) => void;
  initialChoice?: LineChoice;
}) {
  const [pending] = useState(() => receiptConfirmations.get(userId));
  const entry = pending?.entry ?? restored;
  const [lineKeys, setLineKeys] = useState(entry?.lineKeys ?? [1]);
  const nextKey = useRef(Math.max(...lineKeys) + 1);
  const [fields, setFields] = useState<Record<string, string>>(
    entry?.fields ?? {},
  );
  const [choices, setChoices] = useState<
    Record<number, LineChoice | undefined>
  >(() => entry?.choices ?? { 1: initialChoice });
  useEffect(() => {
    const itemIds: Record<number, string> = {};
    for (const key of lineKeys) {
      const item = choices[key]?.item;
      if (item) itemIds[key] = item.id;
    }
    if (
      Object.values(fields).some(Boolean) ||
      Object.keys(itemIds).length ||
      lineKeys.length > 1
    ) {
      receiptEntries.set(userId, { lineKeys, itemIds, fields });
    } else {
      receiptEntries.delete(userId);
    }
  }, [userId, lineKeys, choices, fields]);
  function updateField(name: string, value: string) {
    setFields((previous) => ({ ...previous, [name]: value }));
  }
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [supplierError, setSupplierError] = useState("");
  const [draft, setDraft] = useState(pending?.draft);
  const [confirmation, setConfirmation] = useState(
    pending ? { message: retryMessage, pending: true } : undefined,
  );
  const reviewRegion = useRef<HTMLElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const resumeEditing = useRef(false);
  useEffect(() => {
    if (draft) {
      reviewRegion.current?.focus();
    } else if (resumeEditing.current) {
      resumeEditing.current = false;
      reviewButton.current?.focus();
    }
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
          if (!canceled) {
            setSuppliers(active);
            if (
              restored?.fields.supplier &&
              !active.some(
                (supplier) => supplier.id === restored.fields.supplier,
              )
            ) {
              setFields((previous) => ({ ...previous, supplier: "" }));
              setSupplierError(
                "The saved supplier is inactive or unavailable. Choose a supplier or continue without one.",
              );
            }
          }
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
  }, [restored]);

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const errors: ApiError["fields"] = [];
    if (
      read(fields, "supplier") &&
      !suppliers.some((supplier) => supplier.id === read(fields, "supplier"))
    ) {
      errors.push({
        path: "supplier",
        message: "Choose an available supplier or select No supplier.",
      });
    }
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
      if (expiry && expiry < clinicDateInput())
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
      confirmation_id: crypto.randomUUID(),
      delivery_reference: read(fields, "reference"),
      supplier_id: read(fields, "supplier") || null,
      received_on: read(fields, "received-on"),
      notes: read(fields, "notes"),
      lines,
    });
  }

  async function confirm() {
    if (!draft || busy) return;
    const retrying = receiptConfirmations.has(userId);
    const attempt = {
      draft,
      entry: { lineKeys, choices, fields, messages: [] },
    };
    receiptConfirmations.set(userId, attempt);
    const stillReviewing = () =>
      receiptConfirmations.get(userId) === attempt && reviewRegion.current;
    setBusy(true);
    try {
      const saved = await api<SavedReceipt>("/receipts", "POST", draft);
      if (stillReviewing()) {
        receiptConfirmations.delete(userId);
        onSaved(saved);
      }
    } catch (error) {
      if (receiptConfirmations.get(userId) !== attempt) return;
      const rejected =
        error instanceof ApiError &&
        error.status !== undefined &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 408;
      if (rejected && !retrying) {
        receiptConfirmations.delete(userId);
        if (!reviewRegion.current) return;
        if (error.fields.length) {
          setConfirmation(undefined);
          setErrors(error.fields);
          resumeEditing.current = true;
          setDraft(undefined);
        } else {
          setConfirmation({ message: error.message, pending: false });
        }
      } else if (reviewRegion.current) {
        setConfirmation({
          message: rejected ? error.message + " " + retryMessage : retryMessage,
          pending: true,
        });
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="receiving">
      <h2>Receive stock</h2>
      {restored?.messages.map((message) => (
        <p role="status" key={message}>
          {message}
        </p>
      ))}
      <form onSubmit={review} hidden={Boolean(draft)}>
        <fieldset>
          <legend>Delivery</legend>
          <label>
            Delivery reference{" "}
            <input
              name="reference"
              value={fields.reference ?? ""}
              onChange={(event) => updateField("reference", event.target.value)}
              maxLength={200}
            />
          </label>
          <label>
            Supplier{" "}
            <select
              name="supplier"
              value={fields.supplier ?? ""}
              onChange={(event) => updateField("supplier", event.target.value)}
            >
              <option value="">No supplier</option>
              {fields.supplier &&
                !suppliers.some(
                  (supplier) => supplier.id === fields.supplier,
                ) && (
                  <option value={fields.supplier}>
                    Saved supplier (unverified)
                  </option>
                )}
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
              max={clinicDateInput()}
              value={fields["received-on"] ?? clinicDateInput()}
              onChange={(event) =>
                updateField("received-on", event.target.value)
              }
              required
            />
          </label>
          <label>
            Notes{" "}
            <textarea
              name="notes"
              value={fields.notes ?? ""}
              onChange={(event) => updateField("notes", event.target.value)}
              maxLength={4000}
            />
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
            initialChoice={choices[key]}
            fields={fields}
            updateField={updateField}
            onChoice={(choice) =>
              setChoices((previous) => ({ ...previous, [key]: choice }))
            }
            remove={
              lineKeys.length > 1
                ? () => {
                    setLineKeys((keys) =>
                      keys.filter((value) => value !== key),
                    );
                    setFields((previous) =>
                      Object.fromEntries(
                        Object.entries(previous).filter(
                          ([name]) => !name.endsWith("-" + key),
                        ),
                      ),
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
              const key = nextKey.current++;
              setLineKeys((keys) => [...keys, key]);
            }}
          >
            Add line
          </button>
          <button className="workspace-primary" ref={reviewButton}>
            Review receipt
          </button>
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
            <dd>{formatClinicDate(draft.received_on)}</dd>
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
                      {line.expiry_date &&
                        ` · Expires ${formatClinicDate(line.expiry_date)}`}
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
          {confirmation && <p role="alert">{confirmation.message}</p>}
          <div className="receipt-controls">
            {!confirmation?.pending && (
              <button
                disabled={busy}
                onClick={() => {
                  resumeEditing.current = true;
                  setConfirmation(undefined);
                  setDraft(undefined);
                }}
              >
                Back to editing
              </button>
            )}
            <button
              className="workspace-primary"
              disabled={busy}
              onClick={() => void confirm()}
            >
              {busy
                ? "Saving receipt…"
                : confirmation?.pending
                  ? "Retry confirmation"
                  : "Confirm receipt"}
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
  fields,
  updateField,
}: {
  lineKey: number;
  index: number;
  errors: ApiError["fields"];
  onChoice: (choice: LineChoice | undefined) => void;
  remove?: () => void;
  initialChoice?: LineChoice;
  fields: Record<string, string>;
  updateField: (name: string, value: string) => void;
}) {
  const listId = useId();
  const search = fields["search-" + lineKey] ?? "";
  const setSearch = (value: string) => updateField("search-" + lineKey, value);
  const [selected, setSelected] = useState(initialChoice?.item);
  const selection = useRef(0);
  const [options, setOptions] = useState<{
    query: string;
    data: ItemOption[];
  }>();
  const [batches, setBatches] = useState<BatchOption[]>(
    initialChoice?.batches ?? [],
  );
  const batchNumber = fields["batch-" + lineKey] ?? "";
  const expiry = fields["expiry-" + lineKey] ?? "";
  const setBatchNumber = (value: string) =>
    updateField("batch-" + lineKey, value);
  const setExpiry = (value: string) => updateField("expiry-" + lineKey, value);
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
              setBatchNumber("");
              setExpiry("");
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
          value={fields["quantity-" + lineKey] ?? ""}
          onChange={(event) =>
            updateField("quantity-" + lineKey, event.target.value)
          }
          type="number"
          min={1}
          max={2147483647}
          step={1}
          required
        />
      </label>
      <label>
        Unit cost (PHP){" "}
        <input
          name={`price-${lineKey}`}
          value={fields["price-" + lineKey] ?? ""}
          onChange={(event) =>
            updateField("price-" + lineKey, event.target.value)
          }
          inputMode="decimal"
          required
        />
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

function ReceiptView({
  receipt,
  openTransaction,
}: {
  receipt: SavedReceipt;
  openTransaction: (id: string) => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [receipt.id]);
  return (
    <article className="receipt-print">
      <h2 ref={heading} tabIndex={-1}>
        Receipt {receipt.delivery_reference || receipt.id}
      </h2>
      <dl>
        <dt>Received on</dt>
        <dd>{formatClinicDate(receipt.received_on)}</dd>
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
              <th role="columnheader" scope="col">
                Transaction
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
                  {formatClinicDate(line.expiry_date ?? null)}
                </td>
                <td role="cell" data-column="Quantity">
                  {line.quantity}
                </td>
                <td role="cell" data-column="Unit cost">
                  {money(BigInt(line.unit_cost_centavos))}
                </td>
                <td role="cell" data-column="Transaction">
                  <button
                    type="button"
                    className="receipt-controls"
                    onClick={() => openTransaction(line.transaction_id)}
                  >
                    View transaction
                    <span className="sign-in-status">
                      {" "}
                      for {line.item_name}, batch {line.batch_number}
                    </span>
                  </button>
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
