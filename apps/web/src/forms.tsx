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

export async function api<T>(
  path: string,
  method = "GET",
  values?: object,
): Promise<T> {
  const csrf =
    document.cookie
      .split("; ")
      .find((cookie) => cookie.startsWith("csrf="))
      ?.slice(5) ?? "";
  const multipart = values instanceof FormData;
  const response = await fetch("/api/v1" + path, {
    method,
    headers: values
      ? {
          "X-CSRF-Token": csrf,
          ...(multipart ? {} : { "Content-Type": "application/json" }),
        }
      : undefined,
    body: multipart ? values : values ? JSON.stringify(values) : undefined,
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => undefined);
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
        <button className="workspace-primary">{label}</button>
        {feedback && (
          <p role={feedback.failed ? "alert" : "status"}>{feedback.text}</p>
        )}
      </fieldset>
    </form>
  );
}
