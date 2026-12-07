import { useState, type FormEvent, type ReactNode } from "react";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly fields: { path: string; message: string }[],
    readonly status?: number,
  ) {
    super(message);
  }
}

let apiSessionRevision = 0;
export const sessionExpired = "clinic:session-expired";

export function resetApiSession() {
  apiSessionRevision++;
}

export const connectionLost = "clinic:connection-lost";

export function reportConnectionFailure(cause: unknown) {
  if (cause instanceof TypeError)
    window.dispatchEvent(new Event(connectionLost));
}

export function reportApiFailure(response: Response) {
  if (response.status < 500) return;
  const requestId = response.headers.get("X-Request-ID");
  const serverRequestId =
    requestId &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      requestId,
    );
  const failure = {
    status: response.status,
    ...(serverRequestId ? { requestId } : {}),
  };
  console.error({ event: "browser_api_failure", ...failure });
  void fetch("/api/_diagnostics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(failure),
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    keepalive: true,
  }).catch(() => {});
}

export async function api<T>(
  path: string,
  method = "GET",
  values?: object,
  signal?: AbortSignal,
): Promise<T> {
  if (!navigator.onLine && method !== "GET")
    throw new Error("You are offline. Connect to save changes.");
  const csrf =
    document.cookie
      .split("; ")
      .find((cookie) => cookie.startsWith("csrf="))
      ?.slice(5) ?? "";
  const revision = apiSessionRevision;
  const multipart = values instanceof FormData;
  const response = await fetch("/api/v1" + path, {
    method,
    ...(signal ? { signal } : {}),
    headers: values
      ? {
          "X-CSRF-Token": csrf,
          ...(multipart ? {} : { "Content-Type": "application/json" }),
        }
      : undefined,
    body: multipart ? values : values ? JSON.stringify(values) : undefined,
  }).catch((cause: unknown) => {
    reportConnectionFailure(cause);
    throw cause;
  });
  if (!response.ok) {
    reportApiFailure(response);
    const failure = await response.json().catch(() => undefined);
    if (
      response.status === 401 &&
      failure?.error?.code === "UNAUTHENTICATED" &&
      revision === apiSessionRevision &&
      !signal?.aborted
    ) {
      window.dispatchEvent(new Event(sessionExpired));
    }
    const { message = "Unable to complete the request. Try again.", details } =
      failure?.error ?? {};
    const fields: ApiError["fields"] = Array.isArray(details) ? details : [];
    const detailMessage = fields.length
      ? details
          .map((detail: { path: string; message: string }) =>
            detail.path ? `${detail.path}: ${detail.message}` : detail.message,
          )
          .join(" ")
      : "";
    throw new ApiError(detailMessage || message, fields, response.status);
  }
  return response.status === 204 ? (undefined as T) : response.json();
}

export function ActionForm({
  label,
  action,
  children,
  reset = false,
}: {
  label: string;
  action: (data: FormData) => Promise<void | false>;
  children?: ReactNode;
  reset?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; failed: boolean }>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setFeedback(undefined);
    try {
      if ((await action(new FormData(form))) === false) return;
      if (reset) form.reset();
      setFeedback({ text: "Saved.", failed: false });
    } catch (error) {
      setFeedback({
        text: error instanceof Error ? error.message : "Unable to save.",
        failed: true,
      });
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="workspace-form" onSubmit={submit}>
      <fieldset disabled={busy}>
        {children}
        <button className="workspace-primary" aria-busy={busy}>
          {label}
        </button>
        {busy && <p role="status">Saving changes…</p>}
        {feedback && (
          <p role={feedback.failed ? "alert" : "status"}>{feedback.text}</p>
        )}
      </fieldset>
    </form>
  );
}
