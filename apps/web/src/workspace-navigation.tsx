import { useEffect, useRef, useState } from "react";
import type { ClinicUser } from "./accounts.js";

const destinations = {
  dashboard: [
    "Dashboard",
    "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  ],
  stock: ["Stock", "m3 7 9-4 9 4-9 4z M3 7v10l9 4 9-4V7 M12 11v10"],
  receive: ["Receive", "M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5"],
  issue: ["Issue", "M12 16V4m-5 5 5-5 5 5 M4 15v5h16v-5"],
  alerts: ["Alerts", "M4 17h16l-2-3v-4a6 6 0 0 0-12 0v4z M10 20h4"],
  transactions: ["Transactions", "M3 8h17l-4-4 M21 16H4l4 4"],
  reports: ["Reports", "M4 3v17h17 M8 15v-4 M13 15V7 M18 15V5"],
  catalog: ["Catalog", "M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3z M12 7v14"],
  approvals: ["Approvals", "M5 3h14v18H5z M8 12l3 3 5-6"],
  import: ["Import items", "M5 3h9l5 5v13H5z M14 3v5h5 M12 10v7m-3-3 3 3 3-3"],
  settings: ["Settings", "M3 7h7m4 0h7 M3 17h11m4 0h3 M10 4v6 M16 14v6"],
  users: [
    "Users",
    "M15 21v-2a5 5 0 0 0-10 0v2 M10 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M20 21v-2a5 5 0 0 0-3-4.6 M16 4a4 4 0 0 1 0 7.8",
  ],
} as const;

export type View = keyof typeof destinations | "account";
type Destination = keyof typeof destinations;

function NavigationIcon({ path }: { path: string }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={path} />
    </svg>
  );
}

export function WorkspaceNavigation({
  user,
  view,
  onNavigate,
}: {
  user: ClinicUser;
  view: View;
  onNavigate: (view: View) => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !nav.current?.contains(event.target))
        setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);
  const primary: Destination[] = ["dashboard", "stock"];
  if (user.permissions.includes("move")) primary.push("receive", "issue");
  const secondary: Destination[] = [
    "alerts",
    "transactions",
    "reports",
    "catalog",
  ];
  if (user.permissions.includes("adjust")) secondary.push("approvals");
  if (user.permissions.includes("import")) secondary.push("import");
  if (user.permissions.includes("users")) secondary.push("users");
  if (user.role === "ADMIN") secondary.push("settings");
  function link(key: Destination) {
    const [label, path] = destinations[key];
    return (
      <button
        key={key}
        aria-current={view === key ? "page" : undefined}
        onClick={() => {
          setOpen(false);
          onNavigate(key);
        }}
      >
        <NavigationIcon path={path} />
        {label}
      </button>
    );
  }
  return (
    <nav
      className="inventory-nav"
      aria-label="Inventory"
      ref={nav}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <div className="inventory-nav-group">
        <span className="nav-label">Workspace</span>
        {primary.map(link)}
        <button
          className="inventory-more"
          ref={trigger}
          aria-expanded={open}
          aria-controls="inventory-secondary"
          onClick={() => setOpen(!open)}
        >
          <NavigationIcon path="M4 6h16 M4 12h16 M4 18h16" />
          More
        </button>
      </div>
      <div
        id="inventory-secondary"
        className="inventory-nav-group inventory-secondary"
        data-open={open}
      >
        <span className="nav-label">Records &amp; management</span>
        {secondary.map(link)}
      </div>
    </nav>
  );
}
