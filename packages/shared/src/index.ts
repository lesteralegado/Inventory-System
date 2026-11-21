export const API_BASE_PATH = "/api/v1";
export { permissionsFor, type Role } from "./permissions.js";
export const itemUnits = [
  "piece",
  "tablet",
  "capsule",
  "vial",
  "ampule",
  "box",
  "bottle",
  "pack",
  "sachet",
  "tube",
  "roll",
  "pair",
  "set",
  "other",
] as const;
export const adjustmentReasons = [
  "count correction",
  "breakage",
  "loss",
  "theft",
  "other",
] as const;
export const disposalReasons = [
  "expired",
  "damaged",
  "recalled",
  "contaminated",
  "other",
] as const;
