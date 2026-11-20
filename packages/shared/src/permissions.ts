export type Role = "ADMIN" | "MANAGER" | "STAFF" | "VIEWER";

const permissions = {
  ADMIN: [
    "view",
    "move",
    "adjust",
    "catalog",
    "import",
    "export",
    "users",
    "settings",
  ],
  MANAGER: ["view", "move", "adjust", "catalog", "import", "export"],
  STAFF: ["view", "move"],
  VIEWER: ["view", "export"],
} as const;

export function permissionsFor(role: Role): readonly string[] {
  return permissions[role];
}
