import { lookupItem } from "./scanner.js";
import { itemUnits } from "@clinic-inventory/shared";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  clinicDateInput,
  formatClinicDate,
  formatClinicDateTime,
} from "./clinic-dates.js";
import { ActionForm, api } from "./forms.js";
import "./catalog.css";

interface Page<T> {
  data: T[];
  meta: { page: number; page_size: number; total: number };
}

interface Reference {
  id: string;
  name: string;
  code?: string;
  is_active?: boolean;
  contact_person?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
}

interface Item {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  generic_name: string | null;
  category_id: string;
  category_name: string;
  storage_location_id: string | null;
  storage_location_name: string | null;
  unit: string;
  reorder_level: number;
  has_expiry: boolean;
  is_controlled: boolean;
  notes: string | null;
  is_active: boolean;
  on_hand: number;
  status: "OK" | "LOW" | "OUT";
}

export interface ItemDetail extends Item {
  batch_count: number;
  nearest_expiry: string | null;
  batches: {
    id: string;
    batch_number: string;
    on_hand: number;
    expiry_date: string | null;
    weighted_average_cost_centavos: number;
    receipt_history: {
      id: string;
      received_on: string;
      delivery_reference: string | null;
      supplier_name: string | null;
    }[];
  }[];
  transactions: { id: string; txn_type: string; qty_change: number }[];
  last_movement_at: string | null;
}

const references = {
  "/categories": { title: "Categories", singular: "category" },
  "/storage-locations": {
    title: "Storage locations",
    singular: "storage location",
  },
  "/suppliers": { title: "Suppliers", singular: "supplier" },
} as const;
type ReferencePath = keyof typeof references;
type CatalogTab = "items" | ReferencePath;

export async function allReferences(path: ReferencePath) {
  const records: Reference[] = [];
  for (let page = 1; ; page++) {
    const result = await api<Page<Reference>>(
      `${path}?page=${page}&page_size=100`,
    );
    records.push(...result.data);
    if (page * result.meta.page_size >= result.meta.total) return records;
  }
}

const initialSearch = {
  q: "",
  category_id: "",
  status: "",
  include_inactive: false,
};

export function Catalog({
  editable,
  openStockDetail,
}: {
  editable: boolean;
  openStockDetail?: (id: string) => void;
}) {
  const [tab, setTab] = useState<CatalogTab>("items");
  const [categories, setCategories] = useState<Reference[]>([]);
  const [locations, setLocations] = useState<Reference[]>([]);
  const [referencesReady, setReferencesReady] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState(initialSearch);
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<Page<Item>>();
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState<string>();
  const [detail, setDetail] = useState<ItemDetail>();
  const [detailError, setDetailError] = useState("");

  useEffect(() => {
    if (tab !== "items") return;
    let canceled = false;
    void Promise.all([
      allReferences("/categories"),
      allReferences("/storage-locations"),
    ])
      .then(([loadedCategories, loadedLocations]) => {
        if (canceled) return;
        setCategories(loadedCategories);
        setLocations(loadedLocations);
        setReferencesReady(true);
      })
      .catch(() => {
        if (!canceled) setError("Unable to load catalog reference data.");
      });
    return () => {
      canceled = true;
    };
  }, [tab]);

  useEffect(() => {
    if (tab !== "items") return;
    let canceled = false;
    const query = new URLSearchParams({ page: String(page) });
    if (filter.q) query.set("q", filter.q);
    if (filter.category_id) query.set("category_id", filter.category_id);
    if (filter.status) query.set("status", filter.status);
    if (filter.include_inactive) query.set("include_inactive", "true");
    void api<Page<Item>>("/items?" + query)
      .then((result) => {
        if (!canceled) setItems(result);
      })
      .catch(() => {
        if (!canceled) setError("Unable to load items.");
      });
    return () => {
      canceled = true;
    };
  }, [filter, page, revision, tab]);

  useEffect(() => {
    if (!selectedId || tab !== "items") return;
    let canceled = false;
    void api<ItemDetail>("/items/" + selectedId)
      .then((item) => {
        if (!canceled) setDetail(item);
      })
      .catch(() => {
        if (!canceled) setDetailError("Unable to load item details.");
      });
    return () => {
      canceled = true;
    };
  }, [selectedId, revision, tab]);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setError("");
    setPage(1);
    setFilter({
      q: String(fields.get("q") ?? "").trim(),
      category_id: String(fields.get("category_id") ?? ""),
      status: String(fields.get("status") ?? ""),
      include_inactive: fields.has("include_inactive"),
    });
  }
  function refresh() {
    setError("");
    setRevision((value) => value + 1);
  }
  const itemTrigger = useRef<HTMLElement | null>(null);
  function open(id: string) {
    if (selectedId === id) return;
    itemTrigger.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setDetail(undefined);
    setDetailError("");
    setSelectedId(id);
  }

  return (
    <section className="catalog" aria-label="Catalog">
      <h2>Catalog</h2>
      <nav className="ledger-tabs" aria-label="Catalog sections">
        <button aria-pressed={tab === "items"} onClick={() => setTab("items")}>
          Items
        </button>
        {(Object.keys(references) as ReferencePath[]).map((path) => (
          <button
            key={path}
            aria-pressed={tab === path}
            onClick={() => setTab(path)}
          >
            {references[path].title}
          </button>
        ))}
      </nav>
      {tab !== "items" ? (
        <ReferenceList key={tab} path={tab} editable={editable} />
      ) : (
        <>
          <div className="catalog-register-heading">
            <h3>Items</h3>
            {items && (
              <span>
                {items.meta.total.toLocaleString("en-PH")}{" "}
                {items.meta.total === 1 ? "record" : "records"}
              </span>
            )}
          </div>
          <form className="ops-filters" onSubmit={search}>
            <label>
              Search items{" "}
              <input name="q" maxLength={200} defaultValue={filter.q} />
            </label>
            <label>
              Filter by category{" "}
              <select name="category_id" defaultValue={filter.category_id}>
                <option value="">All categories</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Stock status{" "}
              <select name="status" defaultValue={filter.status}>
                <option value="">All statuses</option>
                <option value="OK">In stock</option>
                <option value="LOW">Low stock</option>
                <option value="OUT">Out of stock</option>
              </select>
            </label>
            <label>
              <input
                name="include_inactive"
                type="checkbox"
                defaultChecked={filter.include_inactive}
              />{" "}
              Include inactive
            </label>
            <button className="workspace-primary">Search</button>
          </form>
          <ActionForm
            label="Look up code"
            action={async (fields) => {
              const item = await lookupItem<Item>(String(fields.get("code")));
              open(item.id);
            }}
          >
            <label className="catalog-code-field">
              Exact SKU or barcode{" "}
              <input name="code" maxLength={200} required />
            </label>
          </ActionForm>
          {editable && referencesReady && (
            <details>
              <summary>New item</summary>
              <ActionForm
                label="Create item"
                reset
                action={async (fields) => {
                  await api("/items", "POST", itemPayload(fields));
                  refresh();
                }}
              >
                <ItemFields
                  key={revision}
                  categories={categories}
                  locations={locations}
                />
              </ActionForm>
            </details>
          )}
          {error && <p role="alert">{error}</p>}
          {items &&
            (items.data.length ? (
              <div className="catalog-table mobile-card-table">
                <table role="table">
                  <thead role="rowgroup">
                    <tr role="row">
                      <th role="columnheader" scope="col">
                        Item
                      </th>
                      <th role="columnheader" scope="col">
                        SKU
                      </th>
                      <th role="columnheader" scope="col">
                        Category
                      </th>
                      <th role="columnheader" scope="col">
                        On hand
                      </th>
                      <th role="columnheader" scope="col">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {items.data.map((item) => (
                      <tr role="row" key={item.id}>
                        <td role="cell">
                          <button
                            className="ops-item"
                            onClick={() => open(item.id)}
                          >
                            {item.name}
                          </button>
                        </td>
                        <td role="cell" data-column="SKU">
                          {item.sku}
                        </td>
                        <td role="cell" data-column="Category">
                          {item.category_name}
                        </td>
                        <td role="cell" data-column="On hand">
                          {item.on_hand.toLocaleString("en-PH")}
                        </td>
                        <td role="cell" data-column="Status">
                          <span
                            className="ops-status"
                            data-type={
                              item.is_active ? item.status : "inactive"
                            }
                          >
                            {item.is_active
                              ? stockLabel[item.status]
                              : "Inactive"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No items found.</p>
            ))}
          {items && (page > 1 || items.meta.total > items.meta.page_size) && (
            <nav aria-label="Item pages">
              <button
                disabled={page <= 1}
                onClick={() => setPage((value) => value - 1)}
              >
                Previous page
              </button>
              <span>
                Page {page} of{" "}
                {Math.ceil(items.meta.total / items.meta.page_size)}
              </span>
              <button
                disabled={page * items.meta.page_size >= items.meta.total}
                onClick={() => setPage((value) => value + 1)}
              >
                Next page
              </button>
            </nav>
          )}
          {detailError && <p role="alert">{detailError}</p>}
          {detail && (
            <ItemPanel
              key={detail.id}
              item={detail}
              actions={
                detail.is_active &&
                openStockDetail && (
                  <button
                    type="button"
                    onClick={() => openStockDetail(detail.id)}
                  >
                    Open stock actions
                  </button>
                )
              }
              editable={editable && referencesReady}
              categories={categories}
              locations={locations}
              refresh={refresh}
              close={() => {
                setDetail(undefined);
                setSelectedId(undefined);
                itemTrigger.current?.focus();
              }}
            />
          )}
        </>
      )}
    </section>
  );
}

const stockLabel = { OK: "OK", LOW: "Low stock", OUT: "Out of stock" };

function itemPayload(fields: FormData) {
  return {
    ...Object.fromEntries(fields),
    storage_location_id: fields.get("storage_location_id") || null,
    reorder_level: Number(fields.get("reorder_level")),
    has_expiry: fields.has("has_expiry"),
    is_controlled: fields.has("is_controlled"),
  };
}

function ItemFields({
  item,
  categories,
  locations,
}: {
  item?: Item;
  categories: Reference[];
  locations: Reference[];
}) {
  const fieldId = useId();
  const [sku, setSku] = useState(item?.sku ?? "");
  const [barcode, setBarcode] = useState(item?.barcode ?? "");
  const manualSku = useRef(Boolean(item));
  return (
    <>
      <IdentityField
        field="sku"
        value={sku}
        itemId={item?.id}
        onChange={(value) => {
          manualSku.current = true;
          setSku(value);
        }}
      />
      <IdentityField
        field="barcode"
        value={barcode}
        itemId={item?.id}
        onChange={setBarcode}
      />
      <label>
        Item name{" "}
        <input
          name="name"
          maxLength={200}
          defaultValue={item?.name}
          required
          onChange={(event) => {
            if (!manualSku.current)
              setSku(
                event.target.value
                  .toUpperCase()
                  .replace(/[^A-Z0-9]+/g, "-")
                  .replace(/^-|-$/g, "")
                  .slice(0, 200),
              );
          }}
        />
      </label>
      <label>
        Generic name{" "}
        <input
          name="generic_name"
          maxLength={200}
          defaultValue={item?.generic_name ?? ""}
        />
      </label>
      <div>
        <label htmlFor={fieldId + "-category"}>Category</label>{" "}
        <select
          id={fieldId + "-category"}
          name="category_id"
          defaultValue={item?.category_id ?? ""}
          required
        >
          <option value="">Select a category</option>
          {categories.map((category) => (
            <option value={category.id} key={category.id}>
              {category.name}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor={fieldId + "-unit"}>Unit</label>{" "}
        <select
          id={fieldId + "-unit"}
          name="unit"
          defaultValue={item?.unit ?? "piece"}
        >
          {itemUnits.map((unit) => (
            <option key={unit}>{unit}</option>
          ))}
        </select>
      </div>
      <label>
        Reorder level{" "}
        <input
          name="reorder_level"
          type="number"
          min={0}
          max={2147483647}
          defaultValue={item?.reorder_level ?? 0}
          required
        />
      </label>
      <label>
        Storage location{" "}
        <select
          name="storage_location_id"
          defaultValue={item?.storage_location_id ?? ""}
        >
          <option value="">No storage location</option>
          {locations
            .filter(
              (location) =>
                location.is_active || location.id === item?.storage_location_id,
            )
            .map((location) => (
              <option value={location.id} key={location.id}>
                {location.name}
                {location.is_active ? "" : " (inactive)"}
              </option>
            ))}
        </select>
      </label>
      <label>
        <input
          name="has_expiry"
          type="checkbox"
          defaultChecked={item?.has_expiry ?? true}
          aria-describedby={fieldId + "-expiry-help"}
        />{" "}
        Tracks expiry
      </label>
      <p id={fieldId + "-expiry-help"}>
        Receiving requires an expiry date for each batch of this item.
      </p>
      <label>
        <input
          name="is_controlled"
          type="checkbox"
          defaultChecked={item?.is_controlled ?? false}
          aria-describedby={fieldId + "-controlled-help"}
        />{" "}
        Controlled substance
      </label>
      <p id={fieldId + "-controlled-help"}>
        Issuing this item requires the authorized receiver's name.
      </p>
      <label>
        Notes{" "}
        <textarea
          name="notes"
          maxLength={4000}
          defaultValue={item?.notes ?? ""}
        />
      </label>
    </>
  );
}

function IdentityField({
  field,
  value,
  itemId,
  onChange,
}: {
  field: "sku" | "barcode";
  value: string;
  itemId?: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [unavailable, setUnavailable] = useState<string>();
  const label = field === "sku" ? "SKU" : "Barcode";
  const duplicate = Boolean(value.trim() && value.trim() === unavailable);
  const message = duplicate ? label + " is already in use." : "";
  useEffect(() => {
    input.current?.setCustomValidity(message);
  }, [message]);
  useEffect(() => {
    const candidate = value.trim();
    if (!candidate) return;
    let canceled = false;
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({ field, value: candidate });
      if (itemId) query.set("item_id", itemId);
      void api<{ unavailable: boolean }>("/items/identity?" + query)
        .then((result) => {
          if (!canceled)
            setUnavailable(result.unavailable ? candidate : undefined);
        })
        .catch(() => {
          if (!canceled) setUnavailable(undefined);
        });
    }, 250);
    return () => {
      canceled = true;
      window.clearTimeout(timer);
    };
  }, [field, itemId, value]);
  return (
    <div>
      <label htmlFor={id}>{label}</label>{" "}
      <input
        ref={input}
        id={id}
        name={field}
        maxLength={200}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={field === "sku"}
        title={field === "sku" ? "The clinic's unique item code" : undefined}
        aria-invalid={duplicate}
        aria-describedby={duplicate ? id + "-duplicate" : undefined}
      />
      {duplicate && (
        <p role="alert" id={id + "-duplicate"}>
          {message}
        </p>
      )}
    </div>
  );
}

export function ItemPanel({
  item,
  editable,
  categories,
  locations,
  refresh,
  close,
  actions,
  batchId,
  openTransaction,
  headingLevel = 3,
}: {
  item: ItemDetail;
  editable: boolean;
  categories: Reference[];
  locations: Reference[];
  refresh: () => void;
  close: () => void;
  actions?: import("react").ReactNode;
  batchId?: string;
  openTransaction?: (id: string) => void;
  headingLevel?: 2 | 3;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const SectionHeading = headingLevel === 2 ? "h3" : "h4";
  const heading = useRef<HTMLHeadingElement>(null);
  const alertBatch = useRef<HTMLLIElement>(null);
  useEffect(() => {
    (alertBatch.current ?? heading.current)?.focus();
  }, [item.id, batchId]);
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const batches = item.batches.filter(
    (batch) => includeEmpty || batch.on_hand > 0,
  );
  const today = clinicDateInput();
  return (
    <section className="item-record">
      <header className="item-detail-heading">
        <div>
          <Heading ref={heading} tabIndex={-1}>
            {item.name}
          </Heading>
          <p className="ops-muted">
            {item.sku} · {item.on_hand} {item.unit} on hand
          </p>
        </div>
        <button onClick={close}>Close item</button>
      </header>
      {actions}
      <SectionHeading>Batches</SectionHeading>
      {batchId && !batches.some((batch) => batch.id === batchId) && (
        <p role="status">The batch from this alert is no longer in stock.</p>
      )}
      {item.batches.some((batch) => batch.on_hand <= 0) && (
        <label>
          <input
            type="checkbox"
            checked={includeEmpty}
            onChange={(event) => setIncludeEmpty(event.target.checked)}
          />{" "}
          Show empty batches
        </label>
      )}
      {batches.length ? (
        <ul className="batch-register">
          {batches.map((batch) => (
            <li
              key={batch.id}
              ref={batch.id === batchId ? alertBatch : undefined}
              tabIndex={batch.id === batchId ? -1 : undefined}
              data-selected={batch.id === batchId}
            >
              {batch.batch_number} · {batch.on_hand} on hand
              {batch.expiry_date &&
                ` · Expires ${formatClinicDate(batch.expiry_date)}`}
              {batch.on_hand > 0 &&
                batch.expiry_date &&
                batch.expiry_date < today && (
                  <>
                    {" "}
                    <span className="ops-status" data-type="EXPIRED_WITH_STOCK">
                      Expired with stock
                    </span>
                  </>
                )}
              {" · "}Average unit cost{" "}
              {new Intl.NumberFormat("en-PH", {
                style: "currency",
                currency: "PHP",
              }).format(batch.weighted_average_cost_centavos / 100)}
              {batch.receipt_history.length > 0 && (
                <ul>
                  {batch.receipt_history.map((receipt) => (
                    <li key={receipt.id}>
                      <a href={`?receipt=${encodeURIComponent(receipt.id)}`}>
                        {receipt.delivery_reference ||
                          `Receipt on ${formatClinicDate(receipt.received_on)}`}
                      </a>
                      {" · "}
                      {receipt.supplier_name || "No supplier"}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>
          {item.batches.length
            ? "No batches with stock."
            : "No batches recorded."}
        </p>
      )}
      <SectionHeading>Transaction history</SectionHeading>
      {item.transactions.length ? (
        <ul>
          {item.transactions.map((transaction) => (
            <li key={transaction.id}>
              {transaction.txn_type} · {transaction.qty_change}
              {openTransaction && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() => openTransaction(transaction.id)}
                  >
                    View transaction
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>No transactions recorded.</p>
      )}
      <details className="item-facts">
        <summary>Item information</summary>
        <dl>
          <dt>SKU</dt>
          <dd>{item.sku}</dd>
          <dt>Barcode</dt>
          <dd>{item.barcode || "None"}</dd>
          <dt>Generic name</dt>
          <dd>{item.generic_name || "None"}</dd>
          <dt>Category</dt>
          <dd>{item.category_name}</dd>
          <dt>Unit</dt>
          <dd>{item.unit}</dd>
          <dt>Storage location</dt>
          <dd>{item.storage_location_name || "None"}</dd>
          <dt>On hand</dt>
          <dd>{item.on_hand}</dd>
          <dt>Batches with stock</dt>
          <dd>
            {item.batch_count ??
              batches.filter((batch) => batch.on_hand > 0).length}
          </dd>
          <dt>Nearest expiry</dt>
          <dd>
            {item.nearest_expiry
              ? formatClinicDate(item.nearest_expiry)
              : "None"}
          </dd>
          <dt>Reorder level</dt>
          <dd>{item.reorder_level}</dd>
          <dt>Status</dt>
          <dd>{item.is_active ? stockLabel[item.status] : "Inactive"}</dd>
          <dt>Tracks expiry</dt>
          <dd>{item.has_expiry ? "Yes" : "No"}</dd>
          <dt>Controlled substance</dt>
          <dd>{item.is_controlled ? "Yes" : "No"}</dd>
          <dt>Last movement</dt>
          <dd>
            {item.last_movement_at
              ? formatClinicDateTime(item.last_movement_at)
              : "None"}
          </dd>
          {item.notes && (
            <>
              <dt>Notes</dt>
              <dd>{item.notes}</dd>
            </>
          )}
        </dl>
      </details>
      {editable && (
        <details>
          <summary>Edit item</summary>
          <ActionForm
            label="Save item"
            action={async (fields) => {
              await api("/items/" + item.id, "PATCH", itemPayload(fields));
              refresh();
            }}
          >
            <ItemFields
              item={item}
              categories={categories}
              locations={locations}
            />
          </ActionForm>
          {item.is_active && (
            <ActionForm
              label="Deactivate item"
              action={async () => {
                if (!window.confirm("Deactivate " + item.name + "?"))
                  return false;
                await api("/items/" + item.id + "/deactivate", "POST", {});
                refresh();
              }}
            />
          )}
        </details>
      )}
    </section>
  );
}

function ReferenceList({
  path,
  editable,
}: {
  path: ReferencePath;
  editable: boolean;
}) {
  const [records, setRecords] = useState<Reference[]>([]);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const { title, singular } = references[path];
  useEffect(() => {
    let canceled = false;
    void allReferences(path)
      .then((result) => {
        if (!canceled) setRecords(result);
      })
      .catch(() => {
        if (!canceled) setError("Unable to load " + title.toLowerCase() + ".");
      });
    return () => {
      canceled = true;
    };
  }, [path, revision, title]);
  async function save(method: string, payload: object, id?: string) {
    await api(path + (id ? "/" + id : ""), method, payload);
    setError("");
    setRevision((value) => value + 1);
  }
  const visible = records.filter((record) =>
    record.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <section className="catalog-reference">
      <h3>{title}</h3>
      {path === "/suppliers" && (
        <label>
          Search suppliers{" "}
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      )}
      {editable && (
        <details>
          <summary>New {singular}</summary>
          <ActionForm
            label={"Create " + singular}
            reset
            action={(fields) => save("POST", Object.fromEntries(fields))}
          >
            <ReferenceFields path={path} />
          </ActionForm>
        </details>
      )}
      {error && <p role="alert">{error}</p>}
      {visible.map((record) => (
        <details key={record.id}>
          <summary>
            {record.name}
            {record.code && ` (${record.code})`}
            {record.is_active === false && " (inactive)"}
          </summary>
          {path === "/suppliers" && (
            <dl>
              <dt>Contact person</dt>
              <dd>{record.contact_person || "None"}</dd>
              <dt>Phone</dt>
              <dd>{record.phone || "None"}</dd>
              <dt>Email</dt>
              <dd>{record.email || "None"}</dd>
              <dt>Address</dt>
              <dd>{record.address || "None"}</dd>
            </dl>
          )}
          {editable && (
            <>
              <ActionForm
                label={"Save " + singular}
                action={(fields) =>
                  save("PATCH", Object.fromEntries(fields), record.id)
                }
              >
                <ReferenceFields path={path} record={record} />
              </ActionForm>
              {path === "/categories" ? (
                <ActionForm
                  label="Delete category"
                  action={async () => {
                    if (!window.confirm("Delete " + record.name + "?"))
                      return false;
                    await save("DELETE", {}, record.id);
                  }}
                />
              ) : (
                <ActionForm
                  label={
                    (record.is_active ? "Deactivate " : "Reactivate ") +
                    singular
                  }
                  action={async () => {
                    if (
                      record.is_active &&
                      !window.confirm("Deactivate " + record.name + "?")
                    )
                      return false;
                    await save(
                      "PATCH",
                      { is_active: !record.is_active },
                      record.id,
                    );
                  }}
                />
              )}
            </>
          )}
        </details>
      ))}
    </section>
  );
}

function ReferenceFields({
  path,
  record,
}: {
  path: ReferencePath;
  record?: Reference;
}) {
  return (
    <>
      <label>
        Name{" "}
        <input
          name="name"
          maxLength={200}
          defaultValue={record?.name}
          required
        />
      </label>
      {path === "/storage-locations" && (
        <label>
          Location code{" "}
          <input
            name="code"
            maxLength={200}
            defaultValue={record?.code}
            required
          />
        </label>
      )}
      {path === "/suppliers" && (
        <>
          <label>
            Contact person{" "}
            <input
              name="contact_person"
              maxLength={200}
              defaultValue={record?.contact_person ?? ""}
            />
          </label>
          <label>
            Phone{" "}
            <input
              name="phone"
              type="tel"
              maxLength={80}
              defaultValue={record?.phone ?? ""}
            />
          </label>
          <label>
            Email{" "}
            <input
              name="email"
              type="email"
              maxLength={254}
              defaultValue={record?.email ?? ""}
            />
          </label>
          <label>
            Address{" "}
            <textarea
              name="address"
              maxLength={1000}
              defaultValue={record?.address ?? ""}
            />
          </label>
        </>
      )}
    </>
  );
}
