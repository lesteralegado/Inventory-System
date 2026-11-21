import { useState, type FormEvent } from "react";
import { api } from "./forms.js";
import "./item-import.css";

interface Preview {
  import_id: string;
  valid_rows: { row: number; sku: string; name: string }[];
  errors: { row: number; field: string; message: string }[];
}

const path = "/import/items";

export default function ItemImport() {
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<Preview>();
  const [excludeInvalid, setExcludeInvalid] = useState(false);
  const [busy, setBusy] = useState<"preview" | "commit">();
  const [error, setError] = useState("");
  const [imported, setImported] = useState<number>();

  function selectFile(next?: File) {
    setFile(next);
    setPreview(undefined);
    setExcludeInvalid(false);
    setError("");
    setImported(undefined);
  }

  async function previewFile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    setError("");
    setPreview(undefined);
    setExcludeInvalid(false);
    setImported(undefined);
    if (!/\.csv$/i.test(file.name) || file.size > 5_000_000) {
      setError("Choose a CSV file no larger than 5 MB.");
      return;
    }
    setBusy("preview");
    try {
      const body = new FormData();
      body.set("file", file);
      setPreview(await api<Preview>(path + "/preview", "POST", body));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to preview this file.",
      );
    } finally {
      setBusy(undefined);
    }
  }

  async function commit() {
    if (
      busy ||
      !preview?.valid_rows.length ||
      (preview.errors.length && !excludeInvalid)
    )
      return;
    setBusy("commit");
    setError("");
    try {
      const result = await api<{ imported: number }>(
        path + "/" + preview.import_id + "/commit",
        "POST",
        { exclude_invalid: excludeInvalid },
      );
      setImported(result.imported);
      setPreview(undefined);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to import these items.",
      );
    } finally {
      setBusy(undefined);
    }
  }

  const count = preview?.valid_rows.length ?? 0;
  const invalid = new Set(preview?.errors.map(({ row }) => row)).size;

  return (
    <section className="ops-view item-import">
      <div className="ops-heading">
        <h2>Import items</h2>
        <a href={"/api/v1" + path + "/template"} download>
          Download CSV template
        </a>
      </div>
      <p>
        Use the template, match existing category names and location codes, and
        enter true or false for the two flags.
      </p>
      <form
        className="item-import-upload"
        onSubmit={previewFile}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (busy) return;
          if (event.dataTransfer.files.length !== 1) {
            selectFile();
            setError("Choose one CSV file.");
            return;
          }
          selectFile(event.dataTransfer.files[0]);
        }}
      >
        <label className="ops-field">
          CSV file
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={Boolean(busy)}
            onClick={(event) => {
              event.currentTarget.value = "";
            }}
            onChange={(event) => selectFile(event.currentTarget.files?.[0])}
          />
        </label>
        <p>
          {file
            ? "Selected: " + file.name
            : "Choose or drop a CSV file here. Maximum 5 MB."}
        </p>
        <button className="ops-primary" disabled={!file || Boolean(busy)}>
          {busy === "preview" ? "Checking CSV…" : "Preview CSV"}
        </button>
      </form>
      {error && (
        <p className="ops-message item-import-error" role="alert">
          {error}
        </p>
      )}
      {imported !== undefined && (
        <p className="ops-message" role="status">
          Imported {imported} {imported === 1 ? "item" : "items"}.
        </p>
      )}
      {preview && (
        <section className="item-import-preview">
          <h3>Review import</h3>
          <p>
            {count} valid {count === 1 ? "row" : "rows"} · {invalid} invalid
          </p>
          {invalid > 0 && (
            <div className="ops-table">
              <table>
                <caption>Rows that need correction</caption>
                <thead>
                  <tr>
                    <th scope="col">Row</th>
                    <th scope="col">Field</th>
                    <th scope="col">Error</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.errors.map(({ row, field, message }, index) => (
                    <tr key={index} className="item-import-error">
                      <td>{row}</td>
                      <td>{field}</td>
                      <td>{message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {count > 0 && (
            <div className="ops-table">
              <table>
                <caption>Valid rows</caption>
                <thead>
                  <tr>
                    <th scope="col">Row</th>
                    <th scope="col">SKU</th>
                    <th scope="col">Item</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.valid_rows.map(({ row, sku, name }) => (
                    <tr key={row} className="item-import-valid">
                      <td>{row}</td>
                      <td>{sku}</td>
                      <td>{name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {invalid > 0 && count > 0 && (
            <label className="item-import-exclude">
              <input
                type="checkbox"
                checked={excludeInvalid}
                disabled={Boolean(busy)}
                onChange={(event) =>
                  setExcludeInvalid(event.currentTarget.checked)
                }
              />
              Exclude invalid rows
            </label>
          )}
          <button
            className="ops-primary"
            onClick={() => void commit()}
            disabled={
              Boolean(busy) || !count || (invalid > 0 && !excludeInvalid)
            }
          >
            {busy === "commit"
              ? "Importing…"
              : `Import ${count} ${count === 1 ? "item" : "items"}`}
          </button>
        </section>
      )}
    </section>
  );
}
