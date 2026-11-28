import { useState, type FormEvent } from "react";
import { api } from "./forms.js";
import { formatClinicDate } from "./clinic-dates.js";
import "./item-import.css";

interface Preview {
  import_id: string;
  valid_rows: {
    row: number;
    sku: string;
    name: string;
    batch_number?: string;
    expiry_date?: string | null;
    quantity?: number;
    unit_cost_centavos?: number;
  }[];
  errors: { row: number; field: string; message: string }[];
}

interface ImportResult {
  imported: number;
  receipt_ids?: string[];
}

export default function ItemImport() {
  const [opening, setOpening] = useState(false);
  return (
    <div className="ops-view">
      <nav className="import-modes ledger-tabs" aria-label="Import type">
        <button aria-pressed={!opening} onClick={() => setOpening(false)}>
          Item catalog
        </button>
        <button aria-pressed={opening} onClick={() => setOpening(true)}>
          Opening stock
        </button>
      </nav>
      <div hidden={opening}>
        <CsvImport opening={false} />
      </div>
      <div hidden={!opening}>
        <CsvImport opening />
      </div>
    </div>
  );
}

function CsvImport({ opening }: { opening: boolean }) {
  const path = opening ? "/import/opening-stock" : "/import/items";
  const noun = opening ? "opening balance" : "item";
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<Preview>();
  const [excludeInvalid, setExcludeInvalid] = useState(false);
  const [busy, setBusy] = useState<"preview" | "commit">();
  const [error, setError] = useState("");
  const [imported, setImported] = useState<ImportResult>();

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
      const result = await api<ImportResult>(
        path + "/" + preview.import_id + "/commit",
        "POST",
        { exclude_invalid: excludeInvalid },
      );
      setImported(result);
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
        <h2>{opening ? "Import opening stock" : "Import items"}</h2>
        <a href={"/api/v1" + path + "/template"} download>
          Download CSV template
        </a>
      </div>
      <p>
        {opening
          ? "Use existing item SKUs. Enter expiry as YYYY-MM-DD, quantity in whole units, and unit cost in centavos. Historical expiry dates are allowed for opening stock."
          : "Use the template, match existing category names and location codes, and enter true or false for the two flags."}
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
        <button className="workspace-primary" disabled={!file || Boolean(busy)}>
          {busy === "preview" ? "Checking CSV…" : "Preview CSV"}
        </button>
      </form>
      {error && (
        <p className="ops-message item-import-error" role="alert">
          {error}
        </p>
      )}
      {imported && (
        <div className="ops-message">
          <p role="status">
            Imported {imported.imported} {noun}
            {imported.imported === 1 ? "" : "s"}.
          </p>
          {imported.receipt_ids?.map((id, index, ids) => (
            <div key={id}>
              <a href={"/?receipt=" + encodeURIComponent(id)}>
                {ids.length === 1
                  ? "View receipt"
                  : "View receipt " + (index + 1)}
              </a>
            </div>
          ))}
        </div>
      )}
      {preview && (
        <section className="item-import-preview">
          <h3>Review import</h3>
          <p>
            {count} valid {count === 1 ? "row" : "rows"} · {invalid} invalid
          </p>
          {invalid > 0 && (
            <div className="ops-table mobile-card-table">
              <table role="table">
                <caption>Rows that need correction</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      Row
                    </th>
                    <th role="columnheader" scope="col">
                      Field
                    </th>
                    <th role="columnheader" scope="col">
                      Error
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {preview.errors.map(({ row, field, message }, index) => (
                    <tr role="row" key={index} className="item-import-error">
                      <td role="cell" data-column="Row">
                        {row}
                      </td>
                      <td role="cell" data-column="Field">
                        {field}
                      </td>
                      <td role="cell" data-column="Error">
                        {message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {count > 0 && (
            <div className="ops-table mobile-card-table">
              <table role="table">
                <caption>Valid rows</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      Row
                    </th>
                    <th role="columnheader" scope="col">
                      SKU
                    </th>
                    <th role="columnheader" scope="col">
                      Item
                    </th>
                    {opening && (
                      <>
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
                          Unit cost (centavos)
                        </th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {preview.valid_rows.map(
                    ({
                      row,
                      sku,
                      name,
                      batch_number,
                      expiry_date,
                      quantity,
                      unit_cost_centavos,
                    }) => (
                      <tr role="row" key={row} className="item-import-valid">
                        <td role="cell" data-column="Row">
                          {row}
                        </td>
                        <td role="cell" data-column="SKU">
                          {sku}
                        </td>
                        <td role="cell" data-column="Item">
                          {name}
                        </td>
                        {opening && (
                          <>
                            <td role="cell" data-column="Batch">
                              {batch_number}
                            </td>
                            <td role="cell" data-column="Expiry">
                              {expiry_date
                                ? formatClinicDate(expiry_date)
                                : "No expiry"}
                            </td>
                            <td role="cell" data-column="Quantity">
                              {quantity}
                            </td>
                            <td role="cell" data-column="Unit cost (centavos)">
                              {unit_cost_centavos}
                            </td>
                          </>
                        )}
                      </tr>
                    ),
                  )}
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
            className="workspace-primary"
            onClick={() => void commit()}
            disabled={
              Boolean(busy) || !count || (invalid > 0 && !excludeInvalid)
            }
          >
            {busy === "commit"
              ? "Importing…"
              : `Import ${count} ${noun}${count === 1 ? "" : "s"}`}
          </button>
        </section>
      )}
    </section>
  );
}
