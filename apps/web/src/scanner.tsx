import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "./forms.js";
import "./scanner.css";

export async function lookupItem<T>(raw: string): Promise<T> {
  const code = raw.trim();
  try {
    return await api<T>("/items/lookup?" + new URLSearchParams({ code }));
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 404)
      throw new ApiError(
        `No item with code ${code}`,
        cause.fields,
        cause.status,
      );
    throw cause;
  }
}

type SearchItem = { id: string; sku: string; name: string };

export function GlobalItemSearch({
  openItem,
}: {
  openItem: (id: string) => void;
}) {
  const [matches, setMatches] = useState<SearchItem[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  function open(id: string) {
    setMatches([]);
    setMessage("");
    openItem(id);
  }

  async function search(raw: string, allowNameSearch: boolean) {
    const code = raw.trim();
    if (!code) return;
    setBusy(true);
    setMessage("");
    setMatches([]);
    try {
      const item = await lookupItem<SearchItem>(code);
      open(item.id);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 404) {
        if (allowNameSearch) {
          try {
            const { data } = await api<{ data: SearchItem[] }>(
              "/items?" + new URLSearchParams({ q: code }),
            );
            if (data.length) {
              setMatches(data);
              return;
            }
          } catch {
            setMessage("Unable to search for items. Try again.");
            return;
          }
        }
        setMessage(`No item with code ${code}`);
      } else {
        setMessage(
          cause instanceof Error
            ? cause.message
            : "Unable to look up the item.",
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="global-item-search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setMatches([]);
          setMessage("");
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || (!matches.length && !message)) return;
        event.preventDefault();
        setMatches([]);
        setMessage("");
        input.current?.focus();
      }}
    >
      <form
        role="search"
        aria-label="Inventory item search"
        onSubmit={(event) => {
          event.preventDefault();
          const code = new FormData(event.currentTarget).get("code");
          if (!busy && typeof code === "string") {
            input.current?.focus();
            void search(code, true);
          }
        }}
      >
        <input
          ref={input}
          type="search"
          name="code"
          onChange={() => {
            setMatches([]);
            setMessage("");
          }}
          aria-label="Search inventory by name, SKU or barcode"
          placeholder="Find an item"
          maxLength={200}
          required
        />
        <button disabled={busy}>Find</button>
        <ScanButton
          disabled={busy}
          onCode={(code) => void search(code, false)}
        />
      </form>
      {!!matches.length && (
        <div className="global-search-results">
          <div className="global-search-summary">
            <p role="status">
              {matches.length} matching{" "}
              {matches.length === 1 ? "item" : "items"}
            </p>
            <button
              type="button"
              onClick={() => {
                setMatches([]);
                input.current?.focus();
              }}
            >
              Dismiss
            </button>
          </div>
          <ul aria-label="Matching items">
            {matches.map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => open(item.id)}>
                  <span>{item.name}</span>
                  <small>{item.sku}</small>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {message && (
        <p role="status" className="global-search-message">
          {message}
        </p>
      )}
    </div>
  );
}

export function ScanButton({
  onCode,
  disabled,
}: {
  onCode: (code: string) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="scan-action"
        aria-label="Scan with camera"
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <svg
          viewBox="0 0 24 24"
          width="18"
          height="18"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path d="M3 8V4h4m10 0h4v4m0 8v4h-4M7 20H3v-4M7 8v8m3-8v8m4-8v8m3-8v8" />
        </svg>
        <span>Scan</span>
      </button>
      {open && (
        <CameraScanner
          onClose={() => setOpen(false)}
          onCode={(code) => {
            setOpen(false);
            onCode(code);
          }}
        />
      )}
    </>
  );
}

function CameraScanner({
  onCode,
  onClose,
}: {
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const onCodeRef = useRef(onCode);
  useEffect(() => {
    onCodeRef.current = onCode;
  }, [onCode]);
  useEffect(() => {
    const element = dialog.current!;
    const preview = video.current!;
    element.showModal();
    let stopped = false;
    let stream: MediaStream | undefined;
    let stopReader: (() => void) | undefined;
    function stop() {
      stopped = true;
      stopReader?.();
      stream?.getTracks().forEach((track) => track.stop());
    }
    async function scan() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setError(
            "Camera access requires HTTPS or localhost. You can also enter the code manually.",
          );
          return;
        }
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (stopped) return;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" } },
        });
        if (stopped) {
          stop();
          return;
        }
        const controls = await new BrowserMultiFormatReader().decodeFromStream(
          stream,
          preview,
          (result, _error, reader) => {
            if (!result || stopped) return;
            reader.stop();
            stop();
            onCodeRef.current(result.getText());
          },
        );
        stopReader = () => controls.stop();
        if (stopped) stop();
      } catch (cause) {
        if (stopped) return;
        stop();
        setError(
          cause instanceof DOMException && cause.name === "NotAllowedError"
            ? "Camera access was denied. Allow camera access in your browser's site settings, then reopen the scanner."
            : "Unable to start the camera. Check that a camera is connected and available, or enter the code manually.",
        );
      }
    }
    void scan();
    return () => {
      stop();
      if (element.open) element.close();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="camera-scanner"
      aria-labelledby="camera-scanner-title"
      onCancel={(event) => {
        event.preventDefault();
        event.currentTarget.close();
        onClose();
      }}
    >
      <header>
        <h2 id="camera-scanner-title">Scan an item</h2>
        <button
          type="button"
          onClick={() => {
            dialog.current?.close();
            onClose();
          }}
        >
          Cancel
        </button>
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <p>Center the barcode or QR code in the camera view.</p>
      )}
      <video
        ref={video}
        hidden={Boolean(error)}
        muted
        playsInline
        aria-label="Camera preview"
      />
    </dialog>
  );
}
