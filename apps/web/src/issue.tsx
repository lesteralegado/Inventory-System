import { lookupItem, ScanButton } from "./scanner.js";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ItemDetail } from "./catalog.js";
import { api, ApiError } from "./forms.js";
import { captureStockSession, invalidateStockAfterIssue } from "./offline.js";
import { clinicDateInput, formatClinicDate } from "./clinic-dates.js";
import {
  DraftRecovery,
  forgetMovement,
  movementDrafts,
  needsLedgerCheck,
  saveMovement,
} from "./movement-drafts.js";
import "./issue.css";

type Item = Pick<
  ItemDetail,
  "id" | "sku" | "barcode" | "name" | "unit" | "is_controlled"
>;
type Batch = ItemDetail["batches"][number];
type Allocation = {
  batch_id: string;
  batch_number: string;
  expiry_date: string | null;
  available: number;
  take: number;
};
type Review = {
  confirmation_id: string;
  allocations: Allocation[];
  destination: string;
  reference: string;
  line: {
    item_id: string;
    quantity: number;
    batch_id?: string;
    authorized_receiver?: string;
    expired_override_reason?: string;
  };
};

type IssueProps = {
  userId: string;
  openTransaction: (id: string) => void;
  initialItem?: ItemDetail;
  canOverrideExpiry: boolean;
  destinations: string[];
  onDestination: (value: string) => void;
};

const emptyFields = {
  destination: "",
  reference: "",
  receiver: "",
  reason: "",
};
type IssueDraft = {
  itemId?: string;
  search: string;
  batchId: string;
  quantityText: string;
  fields: typeof emptyFields;
};
const issueDrafts = movementDrafts<IssueDraft>();
const pendingIssues = movementDrafts<{ item: Item; review: Review }>();
async function restoreIssue(saved: IssueDraft) {
  let item: ItemDetail | undefined;
  if (saved.itemId) {
    try {
      item = await api<ItemDetail>(
        "/items/" + encodeURIComponent(saved.itemId),
      );
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
  }
  const initialItem = item?.is_active ? item : undefined;
  const batchId = initialItem?.batches.some(
    (batch) => batch.id === saved.batchId && batch.on_hand > 0,
  )
    ? saved.batchId
    : "";
  const warning =
    saved.itemId && !initialItem
      ? "The saved item is unavailable. Choose an active item."
      : saved.batchId && !batchId
        ? "The saved batch is unavailable. Review the batch allocation before issuing."
        : "";
  return { ...saved, initialItem, batchId, warning };
}
export default function IssueStock(props: IssueProps) {
  const [pending] = useState(() => pendingIssues.get(props.userId));
  if (pending) return <IssueForm {...props} pending={pending} />;
  return (
    <DraftRecovery
      key={props.userId}
      title="Issue stock"
      saved={issueDrafts.get(props.userId)}
      checkHistory={needsLedgerCheck(props.userId, "issue")}
      discard={() => {
        issueDrafts.delete(props.userId);
        forgetMovement(props.userId, "issue");
      }}
      restore={restoreIssue}
    >
      {(restored) => (
        <IssueForm
          {...props}
          initialItem={restored ? restored.initialItem : props.initialItem}
          restored={restored}
        />
      )}
    </DraftRecovery>
  );
}
function IssueForm({
  userId,
  openTransaction,
  initialItem,
  canOverrideExpiry,
  destinations,
  onDestination,
  restored,
  pending,
}: IssueProps & {
  restored?: Awaited<ReturnType<typeof restoreIssue>>;
  pending?: { item: Item; review: Review };
}) {
  const [item, setItem] = useState<Item | undefined>(
    pending?.item ?? initialItem,
  );
  const [batches, setBatches] = useState(initialItem?.batches ?? []);
  const [batchId, setBatchId] = useState(restored?.batchId ?? "");
  const [search, setSearch] = useState(restored?.search ?? "");
  const [candidates, setCandidates] = useState<Item[]>();
  const [quantityText, setQuantityText] = useState(
    restored?.quantityText ?? "",
  );
  const [fields, setFields] = useState(restored?.fields ?? emptyFields);
  const focusDestination = useRef(Boolean(initialItem));
  const destinationInput = useRef<HTMLInputElement>(null);
  const [suggestion, setSuggestion] = useState<{
    key: string;
    batches: Allocation[];
  }>();
  const [review, setReview] = useState(pending?.review);
  const [uncertain, setUncertain] = useState(Boolean(pending));
  const reviewRegion = useRef<HTMLElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const resumeEditing = useRef(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (busy) return;
    if (review) {
      reviewRegion.current?.focus();
    } else if (resumeEditing.current) {
      resumeEditing.current = false;
      reviewButton.current?.focus();
    }
  }, [busy, review]);
  const [error, setError] = useState(restored?.warning ?? "");
  useEffect(() => {
    if (!busy && item && focusDestination.current) {
      destinationInput.current?.focus();
      focusDestination.current = false;
    }
  }, [item, busy]);
  useEffect(() => {
    if (item || search || quantityText || Object.values(fields).some(Boolean)) {
      issueDrafts.set(userId, {
        itemId: item?.id,
        search,
        quantityText,
        batchId,
        fields,
      });
    } else {
      issueDrafts.delete(userId);
    }
  }, [userId, item, search, quantityText, batchId, fields]);
  const [success, setSuccess] = useState<{
    quantity: number;
    unit: string;
    ids: string[];
  }>();
  const successRegion = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (success) successRegion.current?.focus();
  }, [success]);
  const chosen = batches.find((batch) => batch.id === batchId);
  const today = clinicDateInput();
  const isExpired = (batch: Batch) =>
    Boolean(batch.expiry_date && batch.expiry_date < today);
  const expired = chosen && isExpired(chosen);

  const quantity = Number(quantityText);
  const suggestionPath =
    item && Number.isInteger(quantity) && quantity > 0 && quantity <= 2147483647
      ? "/items/" + item.id + "/issue-suggestion?quantity=" + quantity
      : undefined;

  useEffect(() => {
    if (!suggestionPath) return;
    let current = true;
    const timer = window.setTimeout(() => {
      void api<Allocation[]>(suggestionPath)
        .then((batches) => {
          if (current) setSuggestion({ key: suggestionPath, batches });
        })
        .catch(() => {
          if (current) setSuggestion(undefined);
        });
    }, 200);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [suggestionPath]);

  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to complete the issue.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function select(next: Item) {
    const stock = await api<Batch[]>("/items/" + next.id + "/batches");
    focusDestination.current = true;
    setItem(next);
    setBatchId("");
    setBatches(stock);
    setCandidates(undefined);
    setSuccess(undefined);
  }

  function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.trim();
    if (!query) return;
    void run(async () => {
      setCandidates(undefined);
      let matched: Item | undefined;
      try {
        matched = await lookupItem<Item>(query);
      } catch (cause) {
        if (!(cause instanceof ApiError && cause.status === 404)) throw cause;
      }
      if (matched) {
        await select(matched);
        return;
      }
      const result = await api<{ data: Item[] }>(
        "/items?" + new URLSearchParams({ q: query }),
      );
      setCandidates(result.data);
    });
  }

  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!item || busy || (expired && !canOverrideExpiry)) return;
    const fields = new FormData(event.currentTarget);
    const destination = String(fields.get("destination")).trim();
    const receiver = String(fields.get("receiver") ?? "").trim();
    const reason = String(fields.get("reason") ?? "").trim();
    const quantity = Number(fields.get("quantity"));
    void run(async () => {
      if (!destination) throw new Error("Enter a destination or purpose.");
      if (item.is_controlled && !receiver)
        throw new Error("Enter the authorized clinic staff receiver.");
      if (expired && !reason)
        throw new Error("Enter the expiry override reason.");
      let allocations: Allocation[];
      if (chosen) {
        const updated = await api<Batch[]>("/items/" + item.id + "/batches");
        setBatches(updated);
        const current = updated.find((batch) => batch.id === chosen.id);
        if (!current || quantity > current.on_hand) {
          if (!current) setBatchId("");
          throw new Error(
            `Only ${current?.on_hand ?? 0} available in this batch. Requested ${quantity}.`,
          );
        }
        allocations = [
          {
            batch_id: current.id,
            batch_number: current.batch_number,
            expiry_date: current.expiry_date,
            available: current.on_hand,
            take: quantity,
          },
        ];
      } else {
        allocations = await api<Allocation[]>(
          "/items/" + item.id + "/issue-suggestion?quantity=" + quantity,
        );
      }
      setReview({
        confirmation_id: crypto.randomUUID(),
        destination,
        reference: String(fields.get("reference") ?? "").trim(),
        allocations,
        line: {
          item_id: item.id,
          quantity,
          batch_id: chosen?.id,
          authorized_receiver: item.is_controlled ? receiver : undefined,
          expired_override_reason: expired ? reason : undefined,
        },
      });
    });
  }

  function confirm() {
    if (!review || !item) return;
    const isCurrentSession = captureStockSession();
    void run(async () => {
      pendingIssues.set(userId, { item, review });
      try {
        const result = await saveMovement(userId, "issue", () =>
          api<{ id: string }[]>("/issues", "POST", {
            confirmation_id: review.confirmation_id,
            destination: review.destination,
            reference: review.reference,
            lines: [review.line],
            expected_allocation: review.allocations.map(
              ({ batch_id, take }) => ({
                batch_id,
                take,
              }),
            ),
          }),
        );
        if (!isCurrentSession()) return;
        pendingIssues.delete(userId);
        setUncertain(false);
        invalidateStockAfterIssue();
        onDestination(review.destination);
        issueDrafts.delete(userId);
        setFields(emptyFields);
        setBatchId("");
        setQuantityText("");
        setSuccess({
          quantity: review.line.quantity,
          unit: item.unit,
          ids: result.map(({ id }) => id),
        });
        setReview(undefined);
        setItem(undefined);
        setSearch("");
      } catch (error) {
        if (!isCurrentSession()) return;
        if (
          !(
            error instanceof ApiError &&
            error.status !== undefined &&
            error.status < 500
          ) ||
          (uncertain && [401, 403, 429].includes(error.status))
        ) {
          setUncertain(true);
          throw new Error(
            "The issue could not be confirmed. Retry this confirmation to check whether it saved.",
          );
        }
        pendingIssues.delete(userId);
        setUncertain(false);
        resumeEditing.current = true;
        setReview(undefined);
        if (chosen) {
          try {
            setBatches(await api<Batch[]>("/items/" + item.id + "/batches"));
          } catch {
            /* Keep the last details if refreshing fails. */
          }
          setBatchId("");
        }
        throw error;
      }
    });
  }

  return (
    <section className="ops-view issue-stock">
      <h2>Issue stock</h2>
      {error && (
        <p className="ops-message issue-error" role="alert">
          {error}
        </p>
      )}
      {success && (
        <div
          className="ops-message"
          role="group"
          aria-labelledby="issue-result"
          tabIndex={-1}
          ref={successRegion}
        >
          <div id="issue-result" role="status">
            Issued {success.quantity} {success.unit}.
          </div>
          <ul>
            {success.ids.map((id, index) => (
              <li key={id}>
                <button type="button" onClick={() => openTransaction(id)}>
                  {success.ids.length === 1
                    ? "View transaction"
                    : `View transaction ${index + 1}`}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!item && (
        <>
          <form className="ops-filters" onSubmit={find}>
            <label className="ops-field">
              Search by item, SKU or barcode
              <input
                required
                maxLength={200}
                value={search}
                disabled={busy}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setCandidates(undefined);
                  setError("");
                }}
              />
            </label>
            <button disabled={busy} className="workspace-primary">
              Find item
            </button>
            <ScanButton
              disabled={busy}
              onCode={(code) =>
                void run(async () => {
                  setCandidates(undefined);
                  await select(await lookupItem<Item>(code));
                })
              }
            />
          </form>
          {candidates &&
            (candidates.length ? (
              <ul className="ops-list">
                {candidates.map((candidate) => (
                  <li key={candidate.id}>
                    <button
                      disabled={busy}
                      className="ops-item"
                      onClick={() => void run(() => select(candidate))}
                    >
                      {candidate.name} ({candidate.sku})
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p role="status">No item with code {search.trim()}</p>
            ))}
        </>
      )}
      {item && (
        <>
          <div className="ops-heading">
            <h3>
              {item.name} <span className="ops-muted">{item.sku}</span>
            </h3>
            <button
              disabled={busy || Boolean(review)}
              onClick={() => {
                setItem(undefined);
                setSearch("");
                setError("");
              }}
            >
              Change item
            </button>
          </div>
          <form hidden={Boolean(review)} onSubmit={prepare}>
            <fieldset
              className="issue-fields"
              disabled={busy || Boolean(review)}
            >
              <legend>Issue details</legend>
              <label className="ops-field">
                Destination or purpose
                <input
                  name="destination"
                  ref={destinationInput}
                  value={fields.destination}
                  onChange={(event) =>
                    setFields({ ...fields, destination: event.target.value })
                  }
                  list="issue-destinations"
                  required
                  maxLength={100}
                  aria-describedby="issue-privacy"
                />
              </label>
              <datalist id="issue-destinations">
                {destinations.map((value) => (
                  <option key={value} value={value} />
                ))}
              </datalist>
              <label className="ops-field">
                Reference (optional)
                <input
                  name="reference"
                  value={fields.reference}
                  onChange={(event) =>
                    setFields({ ...fields, reference: event.target.value })
                  }
                  maxLength={200}
                  aria-describedby="issue-privacy"
                />
              </label>
              <p id="issue-privacy" className="ops-muted">
                Do not enter patient names or identifiers.
              </p>
              <label className="ops-field">
                Quantity
                <input
                  name="quantity"
                  value={quantityText}
                  onChange={(event) => setQuantityText(event.target.value)}
                  type="number"
                  min={1}
                  max={2147483647}
                  step={1}
                  required
                />
              </label>
              <label className="ops-field">
                Batch allocation
                <select
                  value={batchId}
                  onChange={(event) => setBatchId(event.target.value)}
                >
                  <option value="">Earliest expiry first (FEFO)</option>
                  {batches
                    .filter((batch) => batch.on_hand > 0)
                    .map((batch) => (
                      <option key={batch.id} value={batch.id}>
                        {batch.batch_number} ·{" "}
                        {batch.expiry_date
                          ? formatClinicDate(batch.expiry_date)
                          : "No expiry"}{" "}
                        · {batch.on_hand} available
                        {isExpired(batch) ? " · Expired" : ""}
                      </option>
                    ))}
                </select>
              </label>
              {!chosen &&
                suggestionPath &&
                suggestion?.key === suggestionPath && (
                  <p className="issue-allocation" role="status">
                    Earliest expiry first:{" "}
                    {suggestion.batches
                      .map(
                        ({ batch_number, take }) =>
                          batch_number + " (" + take + ")",
                      )
                      .join(", ")}
                  </p>
                )}
              {item.is_controlled && (
                <label className="ops-field">
                  Authorized receiver name
                  <input
                    name="receiver"
                    value={fields.receiver}
                    onChange={(event) =>
                      setFields({ ...fields, receiver: event.target.value })
                    }
                    required
                    maxLength={200}
                    aria-describedby="issue-receiver-help"
                  />
                  <span id="issue-receiver-help" className="ops-muted">
                    Enter the authorized clinic staff member’s name. Do not
                    enter patient information.
                  </span>
                </label>
              )}
              {expired &&
                (canOverrideExpiry ? (
                  <label className="ops-field">
                    Reason for issuing expired stock
                    <textarea
                      name="reason"
                      value={fields.reason}
                      onChange={(event) =>
                        setFields({ ...fields, reason: event.target.value })
                      }
                      required
                      maxLength={500}
                      aria-describedby="issue-expiry-help"
                    />
                    <span id="issue-expiry-help" className="ops-muted">
                      This batch has expired. The reason will be recorded with
                      the issue.
                    </span>
                  </label>
                ) : (
                  <p className="issue-error" role="status">
                    Only managers and administrators can issue expired stock.
                  </p>
                ))}
              <button
                className="workspace-primary"
                ref={reviewButton}
                disabled={expired && !canOverrideExpiry}
              >
                Review issue
              </button>
            </fieldset>
          </form>
        </>
      )}
      {review && (
        <section
          className="issue-review"
          aria-label="Review issue"
          ref={reviewRegion}
          tabIndex={-1}
        >
          <h3>Review issue</h3>
          <p>Destination: {review.destination}</p>
          {review.reference && <p>Reference: {review.reference}</p>}
          {review.line.authorized_receiver && (
            <p>Authorized receiver: {review.line.authorized_receiver}</p>
          )}
          {review.line.expired_override_reason && (
            <p>Expired batch override: {review.line.expired_override_reason}</p>
          )}
          <div className="ops-table mobile-card-table">
            <table role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col">
                    Batch
                  </th>
                  <th role="columnheader" scope="col">
                    Expiry
                  </th>
                  <th role="columnheader" scope="col">
                    Available
                  </th>
                  <th role="columnheader" scope="col">
                    Quantity to issue
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {review.allocations.map((batch) => (
                  <tr role="row" key={batch.batch_id}>
                    <td role="cell" data-column="Batch">
                      {batch.batch_number}
                    </td>
                    <td role="cell" data-column="Expiry">
                      {batch.expiry_date
                        ? formatClinicDate(batch.expiry_date)
                        : "No expiry"}
                    </td>
                    <td role="cell" data-column="Available">
                      {batch.available}
                    </td>
                    <td role="cell" data-column="Quantity to issue">
                      {batch.take}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="receipt-total">
            Total to issue{" "}
            <strong>
              {review.line.quantity} {item?.unit}
            </strong>
          </p>
          <div className="issue-actions">
            <button
              disabled={busy || uncertain}
              onClick={() => {
                resumeEditing.current = true;
                setReview(undefined);
              }}
            >
              Back to issue
            </button>
            <button
              disabled={busy}
              className="workspace-primary"
              onClick={confirm}
            >
              {busy
                ? "Saving issue…"
                : uncertain
                  ? "Retry confirmation"
                  : "Confirm issue"}
            </button>
          </div>
        </section>
      )}
    </section>
  );
}
