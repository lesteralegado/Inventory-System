import { LoadingRows } from "./loading-rows.js";
import { adjustmentReasons, disposalReasons } from "@clinic-inventory/shared";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ItemDetail } from "./catalog.js";
import { api, ApiError } from "./forms.js";
import { movementDrafts } from "./movement-drafts.js";
import { captureStockSession } from "./offline.js";
import { formatClinicDate } from "./clinic-dates.js";
import "./stock-movements.css";

type MovementType = "ADJUST" | "DISPOSE";
type Status = "PENDING" | "APPROVED" | "REJECTED";
type Batch = ItemDetail["batches"][number];
type Movement = {
  confirmation_id: string;
  batch_id: string;
  reason: string;
  note: string;
  change: number;
  batchNumber: string;
  expiryDate?: string | null;
};
interface Approval {
  id: string;
  status: Status;
  requested_txn_type: MovementType;
  requested_by: string;
  requester_name: string;
  qty_change: number;
  reason: string;
  request_note?: string | null;
  decision_note?: string | null;
  batch_number: string;
  item_name: string;
  sku: string;
  unit: string;
  on_hand: number;
  transaction_id?: string | null;
}
const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : "Unable to complete the request.";
const pendingMovements = movementDrafts<{
  type: MovementType;
  review: Movement;
}>();

export function MovementForm({
  batches,
  initialBatchId,
  draftKey,
  onApplied,
}: {
  batches: Batch[];
  initialBatchId?: string;
  draftKey: string;
  onApplied: (transactionId: string) => void;
}) {
  const [pending] = useState(() => pendingMovements.get(draftKey));
  const [open, setOpen] = useState(Boolean(pending));
  const [type, setType] = useState<MovementType>(pending?.type ?? "ADJUST");
  const [batchId, setBatchId] = useState(
    pending?.review.batch_id ?? initialBatchId,
  );
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [review, setReview] = useState(pending?.review);
  const [uncertain, setUncertain] = useState(Boolean(pending));
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const batch =
    batchId === undefined
      ? batches[0]
      : batches.find(({ id }) => id === batchId);
  const change = Number(quantity) * (type === "DISPOSE" ? -1 : 1);
  const resulting = (batch?.on_hand ?? 0) + change;

  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback("");
    setError("");
    if (
      !batch ||
      !Number.isInteger(change) ||
      !change ||
      Math.abs(change) > 2147483647 ||
      resulting < 0 ||
      (type === "DISPOSE" && change >= 0)
    ) {
      setError(
        "Enter a valid quantity that keeps the batch balance at zero or above.",
      );
      return;
    }
    const note = String(
      new FormData(event.currentTarget).get("note") ?? "",
    ).trim();
    if (reason === "other" && !note) {
      setError("Enter a note for Other.");
      return;
    }
    setReview({
      confirmation_id: crypto.randomUUID(),
      batch_id: batch.id,
      change,
      reason,
      note,
      batchNumber: batch.batch_number,
      expiryDate: batch.expiry_date,
    });
  }

  async function confirm() {
    if (!review || busy) return;
    const { change, confirmation_id, batch_id, reason, note } = review;
    const isCurrentSession = captureStockSession();
    pendingMovements.set(draftKey, { type, review });
    setBusy(true);
    setError("");
    try {
      const pending = await api<{ status?: Status; id: string }>(
        type === "DISPOSE" ? "/disposals" : "/adjustments",
        "POST",
        {
          confirmation_id,
          batch_id,
          reason,
          note,
          ...(type === "DISPOSE"
            ? { quantity: -change }
            : { qty_change: change }),
        },
      );
      if (!isCurrentSession()) return;
      pendingMovements.delete(draftKey);
      setUncertain(false);
      setReview(undefined);
      setQuantity("");
      setReason("");
      setOpen(false);
      if (pending.status === "PENDING") {
        setFeedback(
          "This needs approval from a manager or admin. Request sent.",
        );
      } else {
        onApplied(pending.id);
      }
    } catch (cause) {
      if (!isCurrentSession()) return;
      if (
        !(
          cause instanceof ApiError &&
          cause.status !== undefined &&
          cause.status < 500
        ) ||
        (uncertain && [401, 403, 429].includes(cause.status))
      ) {
        setUncertain(true);
        setError(
          "The movement could not be confirmed. Retry this confirmation to check whether it saved.",
        );
        return;
      }
      pendingMovements.delete(draftKey);
      setUncertain(false);
      setReview(undefined);
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  if (!batches.length && !review) return null;
  return (
    <section className="movement-panel" aria-label="Stock movement">
      {!open && (
        <button
          onClick={() => {
            setOpen(true);
            setFeedback("");
          }}
        >
          Adjust or dispose
        </button>
      )}
      {feedback && (
        <p className="ops-message" role="status">
          {feedback}
        </p>
      )}
      {error && (
        <p className="ops-message movement-error" role="alert">
          {error}
        </p>
      )}
      {open && (
        <>
          <form onSubmit={preview} hidden={Boolean(review)}>
            <div className="movement-fields">
              <label className="ops-field">
                Movement
                <select
                  value={type}
                  onChange={(event) => {
                    setType(
                      event.target.value === "DISPOSE" ? "DISPOSE" : "ADJUST",
                    );
                    setReason("");
                    setQuantity("");
                  }}
                >
                  <option value="ADJUST">Adjust stock</option>
                  <option value="DISPOSE">Dispose of stock</option>
                </select>
              </label>
              <label className="ops-field">
                Batch
                <select
                  value={batch?.id ?? ""}
                  onChange={(event) => setBatchId(event.target.value)}
                  required
                >
                  {!batch && <option value="">Select a batch</option>}
                  {batches.map(({ id, batch_number, on_hand }) => (
                    <option value={id} key={id}>
                      {batch_number} · {on_hand} on hand
                    </option>
                  ))}
                </select>
              </label>
              <label className="ops-field">
                Quantity{" "}
                {type === "ADJUST" && (
                  <span className="ops-muted">
                    Use a negative number to reduce stock.
                  </span>
                )}
                <input
                  type="number"
                  min={type === "DISPOSE" ? 1 : -2147483647}
                  max={2147483647}
                  step={1}
                  required
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
              </label>
              <label className="ops-field">
                Reason
                <select
                  required
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                >
                  <option value="">Choose a reason</option>
                  {(type === "DISPOSE"
                    ? disposalReasons
                    : adjustmentReasons
                  ).map((entry) => (
                    <option key={entry}>{entry}</option>
                  ))}
                </select>
              </label>
              <label className="ops-field">
                Note
                <textarea
                  name="note"
                  required={reason === "other"}
                  maxLength={1000}
                />
              </label>
              <div className="movement-balance">
                <p>Current on hand: {batch?.on_hand}</p>
                <p>Resulting on hand: {resulting}</p>
              </div>
              <div className="movement-actions">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setError("");
                  }}
                >
                  Cancel
                </button>
                <button className="workspace-primary">Review movement</button>
              </div>
            </div>
          </form>
          {review && (
            <div className="movement-fields">
              <h3>Review {type === "DISPOSE" ? "disposal" : "adjustment"}</h3>
              <p>
                Batch {review.batchNumber} · {Math.abs(review.change)} units{" "}
                {review.change < 0 ? "removed" : "added"}
              </p>
              {review.expiryDate && (
                <p>Expires {formatClinicDate(review.expiryDate)}</p>
              )}
              <p>Reason: {review.reason}</p>
              {review.note && <p>Note: {review.note}</p>}
              <div className="movement-actions">
                <button
                  disabled={busy || uncertain}
                  onClick={() => setReview(undefined)}
                >
                  Back to movement
                </button>
                <button
                  className="workspace-primary"
                  disabled={busy}
                  onClick={() => void confirm()}
                >
                  {busy
                    ? "Submitting…"
                    : uncertain
                      ? "Retry confirmation"
                      : "Confirm movement"}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function Approvals({
  userId,
  approvalId,
  openTransaction,
}: {
  userId: string;
  approvalId?: string;
  openTransaction: (id: string) => void;
}) {
  const [status, setStatus] = useState<Status>(
    approvalId ? "APPROVED" : "PENDING",
  );
  const [linkedApproval, setLinkedApproval] = useState(approvalId);
  const [rows, setRows] = useState<Approval[]>();
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(0);
  const [reviewId, setReviewId] = useState<string>();
  const [transactionId, setTransactionId] = useState<string>();
  const reviewHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (reviewId) reviewHeading.current?.focus();
  }, [reviewId]);

  useEffect(() => {
    let current = true;
    void api<Approval[]>("/approvals?status=" + status)
      .then((data) => {
        if (current) setRows(data);
      })
      .catch((cause: unknown) => {
        if (current) setError(errorMessage(cause));
      });
    return () => {
      current = false;
    };
  }, [status, retry]);

  async function decide(
    row: Approval,
    decision: "approve" | "reject",
    note?: string,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const outcome = await api<{ transaction?: { id: string } }>(
        "/approvals/" + row.id + "/" + decision,
        "POST",
        decision === "approve"
          ? { expected_on_hand: row.on_hand }
          : { decision_note: note },
      );
      setRows((previous) => previous?.filter((entry) => entry.id !== row.id));
      setReviewId(undefined);
      setTransactionId(outcome.transaction?.id);
      setFeedback(
        decision === "approve"
          ? `Request approved. Batch ${row.batch_number} now has ${row.on_hand + row.qty_change} ${row.unit} on hand.`
          : `Request rejected for batch ${row.batch_number}.`,
      );
    } catch (cause) {
      setReviewId(undefined);
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  const visibleRows = linkedApproval
    ? rows?.filter((row) => row.id === linkedApproval)
    : rows;
  return (
    <section className="ops-view approvals-view">
      <h2>Approvals</h2>
      {linkedApproval && (
        <button onClick={() => setLinkedApproval(undefined)}>
          Show all approved requests
        </button>
      )}
      <label className="ops-field">
        Request status
        <select
          disabled={busy}
          value={status}
          onChange={(event) => {
            setRows(undefined);
            setLinkedApproval(undefined);
            setError("");
            setFeedback("");
            setReviewId(undefined);
            setTransactionId(undefined);
            setStatus(event.target.value as Status);
          }}
        >
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
        </select>
      </label>
      {feedback && (
        <div className="ops-message movement-outcome" role="status">
          {feedback}
          {transactionId && (
            <button onClick={() => openTransaction(transactionId)}>
              View transaction
            </button>
          )}
        </div>
      )}
      {error && (
        <div className="ops-message movement-error">
          <p role="alert">{error}</p>
          <button
            onClick={() => {
              setError("");
              setRows(undefined);
              setReviewId(undefined);
              setRetry((value) => value + 1);
            }}
          >
            Refresh requests
          </button>
        </div>
      )}
      {!rows && !error && <LoadingRows label="approvals" />}
      {visibleRows?.length === 0 && (
        <p className="ops-message">
          {linkedApproval
            ? "The linked approval could not be found."
            : status === "PENDING"
              ? "No stock movements are waiting for approval."
              : `No ${status.toLowerCase()} requests.`}
        </p>
      )}
      {visibleRows && visibleRows.length > 0 && (
        <ul className="approval-requests">
          {visibleRows.map((row) => (
            <li key={row.id}>
              <h3>
                {row.item_name}{" "}
                <span className="ops-muted">
                  {row.sku} · Batch {row.batch_number}
                </span>
              </h3>
              <p>
                {row.requested_txn_type === "DISPOSE"
                  ? "Disposal"
                  : "Adjustment"}{" "}
                · {row.qty_change > 0 ? "+" : ""}
                {row.qty_change} · {row.reason}
              </p>
              <p className="ops-muted">Requested by {row.requester_name}</p>
              {row.request_note && <p>Request note: {row.request_note}</p>}
              {row.decision_note && <p>Decision note: {row.decision_note}</p>}
              {row.transaction_id && (
                <button onClick={() => openTransaction(row.transaction_id!)}>
                  View transaction
                </button>
              )}
              {status === "PENDING" &&
                (row.requested_by === userId ? (
                  <p className="ops-muted">
                    Waiting for another manager or administrator.
                  </p>
                ) : (
                  <div className="movement-actions">
                    {reviewId === row.id ? (
                      <section
                        className="approval-impact"
                        aria-label="Stock impact"
                      >
                        <h4 tabIndex={-1} ref={reviewHeading}>
                          Review batch {row.batch_number}
                        </h4>
                        <dl>
                          <div>
                            <dt>On hand</dt>
                            <dd>
                              {row.on_hand} {row.unit}
                            </dd>
                          </div>
                          <div>
                            <dt>Change</dt>
                            <dd>
                              {row.qty_change > 0 ? "+" : ""}
                              {row.qty_change} {row.unit}
                            </dd>
                          </div>
                          <div>
                            <dt>After approval</dt>
                            <dd>
                              {row.on_hand + row.qty_change} {row.unit}
                            </dd>
                          </div>
                        </dl>
                        {row.on_hand + row.qty_change < 0 && (
                          <p role="alert">
                            There is too little stock in this batch to approve
                            the request.
                          </p>
                        )}
                        <div className="movement-actions">
                          <button
                            disabled={busy}
                            onClick={() => {
                              setReviewId(undefined);
                              requestAnimationFrame(() =>
                                document
                                  .getElementById("review-" + row.id)
                                  ?.focus(),
                              );
                            }}
                          >
                            Cancel review
                          </button>
                          <button
                            className="workspace-primary"
                            disabled={busy || row.on_hand + row.qty_change < 0}
                            onClick={() => void decide(row, "approve")}
                          >
                            Confirm approval
                          </button>
                        </div>
                      </section>
                    ) : (
                      <button
                        className="workspace-primary"
                        disabled={busy || Boolean(error)}
                        id={"review-" + row.id}
                        onClick={() => {
                          setReviewId(row.id);
                          setFeedback("");
                        }}
                      >
                        Review approval
                      </button>
                    )}
                    {reviewId !== row.id && (
                      <details>
                        <summary>Reject request</summary>
                        <form
                          className="movement-fields"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const note = String(
                              new FormData(event.currentTarget).get("note") ??
                                "",
                            ).trim();
                            if (!note) {
                              setError("Enter a decision note.");
                              return;
                            }
                            void decide(row, "reject", note);
                          }}
                        >
                          <label className="ops-field">
                            Decision note
                            <textarea
                              name="note"
                              maxLength={1000}
                              required
                              disabled={busy}
                            />
                          </label>
                          <button disabled={busy}>Reject</button>
                        </form>
                      </details>
                    )}
                  </div>
                ))}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
