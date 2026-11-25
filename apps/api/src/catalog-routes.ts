import { itemUnits } from "@clinic-inventory/shared";
import { Router, type ErrorRequestHandler, type Response } from "express";
import type { Pool } from "pg";
import { z } from "zod";
import {
  createCatalog,
  type CatalogQuery,
  type CatalogTable,
  type Values,
} from "./catalog.js";

const name = z.string().trim().min(1).max(200);
const code = z.string().trim().min(1).max(200);
const optionalText = (length: number) =>
  z
    .string()
    .trim()
    .max(length)
    .transform((value) => value || null)
    .nullable()
    .optional();
const active = z.boolean().optional();
const category = z.strictObject({ name });
const location = z.strictObject({ code, name });
const supplier = z.strictObject({
  name,
  contact_person: optionalText(200),
  phone: optionalText(80),
  email: z
    .union([z.string().trim().pipe(z.email().max(254)), z.literal("")])
    .transform((value) => value || null)
    .nullable()
    .optional(),
  address: optionalText(1000),
});
export const item = z.strictObject({
  sku: code,
  barcode: optionalText(200),
  name,
  generic_name: optionalText(200),
  category_id: z.uuid(),
  unit: z.enum(itemUnits),
  reorder_level: z.number().int().min(0).max(2147483647),
  storage_location_id: z.uuid().nullable().optional(),
  has_expiry: z.boolean(),
  is_controlled: z.boolean(),
  notes: optionalText(4000),
});
const page = z.strictObject({
  page: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.number().int().max(1000000000))
    .default(1),
  page_size: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(z.number().int().max(100))
    .default(25),
  sort: z.enum(["name", "-name"]).default("name"),
});
const search = z.string().trim().max(200).optional();
const itemQuery = page.extend({
  q: search,
  category_id: z.uuid().optional(),
  status: z.enum(["OK", "LOW", "OUT"]).optional(),
  include_inactive: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});
const empty = z.strictObject({});
const lookup = z.strictObject({ code });
const identity = z.strictObject({
  field: z.enum(["sku", "barcode"]),
  value: code,
  item_id: z.uuid().optional(),
});
const uniqueFields: Record<string, string> = {
  items_sku_key: "sku",
  items_barcode_key: "barcode",
  categories_name_key: "name",
  storage_locations_code_key: "code",
};

function problem(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: { path: string; message: string }[],
) {
  res.status(status).json({ error: { code, message, details } });
}

function validate<T>(
  schema: z.ZodType<T>,
  data: unknown,
  res: Response,
): T | undefined {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  problem(
    res,
    400,
    "VALIDATION_ERROR",
    "Check the catalog fields",
    result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  );
}

export function createCatalogRoutes(database: Pool) {
  const router = Router();
  const catalog = createCatalog(database);
  const resources: readonly (readonly [
    `/${string}`,
    CatalogTable,
    z.ZodType<Values>,
    z.ZodType<Values>,
    z.ZodType<CatalogQuery>,
  ])[] = [
    ["/categories", "categories", category, category.partial(), page],
    [
      "/storage-locations",
      "storage_locations",
      location,
      location.partial().extend({ is_active: active }),
      page,
    ],
    [
      "/suppliers",
      "suppliers",
      supplier,
      supplier.partial().extend({ is_active: active }),
      page.extend({ q: search }),
    ],
    ["/items", "items", item, item.partial(), itemQuery],
  ];
  for (const [path, table, create, update, query] of resources) {
    router.use(path, (req, res, next) => {
      if (
        ["GET", "HEAD", "OPTIONS"].includes(req.method) ||
        res.locals.permissions.includes("catalog")
      )
        return next();
      problem(
        res,
        403,
        "FORBIDDEN",
        "Catalog management requires an administrator or manager",
      );
    });
    router.get(path, async (req, res) => {
      const filters = validate(query, req.query, res);
      if (filters) res.json(await catalog.list(table, filters));
    });
    router.post(path, async (req, res) => {
      const fields = validate(create, req.body, res);
      if (fields)
        res
          .status(201)
          .json(
            await catalog.write(
              table,
              res.locals.user.id,
              req.ip,
              "CREATE",
              fields,
            ),
          );
    });
    router.patch(`${path}/:id` as const, async (req, res) => {
      const fields = validate(
        update.refine(
          (value) => Object.keys(value).length > 0,
          "Provide at least one field",
        ),
        req.body,
        res,
      );
      if (!fields) return;
      const action = fields.is_active === false ? "DEACTIVATE" : "UPDATE";
      const result = await catalog.write(
        table,
        res.locals.user.id,
        req.ip,
        action,
        fields,
        req.params.id,
      );
      if (result) res.json(result);
      else problem(res, 404, "NOT_FOUND", "Catalog record not found");
    });
  }
  router.param("id", (_req, res, next, value) => {
    if (validate(z.uuid(), value, res)) next();
  });
  router.get("/items/lookup", async (req, res) => {
    const filters = validate(lookup, req.query, res);
    if (!filters) return;
    const matches = await catalog.lookup(filters.code);
    if (matches.length > 1)
      problem(
        res,
        409,
        "CONFLICT",
        "Code matches two items. Find the item by name.",
      );
    else if (matches[0]) res.json(matches[0]);
    else problem(res, 404, "NOT_FOUND", "No active item matches this code");
  });
  router.get("/items/identity", async (req, res) => {
    if (!res.locals.permissions.includes("catalog")) {
      problem(
        res,
        403,
        "FORBIDDEN",
        "Catalog management requires an administrator or manager",
      );
      return;
    }
    const filters = validate(identity, req.query, res);
    if (filters)
      res.json({
        unavailable: await catalog.identityUnavailable(
          filters.field,
          filters.value,
          filters.item_id,
        ),
      });
  });
  router.get("/items/:id", async (req, res) => {
    if (!validate(empty, req.query, res)) return;
    const result = await catalog.detail(req.params.id);
    if (result) res.json(result);
    else problem(res, 404, "NOT_FOUND", "Item not found");
  });
  router.post("/items/:id/deactivate", async (req, res) => {
    if (!validate(empty, req.body ?? {}, res)) return;
    const result = await catalog.write(
      "items",
      res.locals.user.id,
      req.ip,
      "DEACTIVATE",
      { is_active: false },
      req.params.id,
    );
    if (result) res.json(result);
    else problem(res, 404, "NOT_FOUND", "Item not found");
  });
  router.delete("/categories/:id", async (req, res) => {
    if (!validate(empty, req.body ?? {}, res)) return;
    const result = await catalog.write(
      "categories",
      res.locals.user.id,
      req.ip,
      "DELETE",
      {},
      req.params.id,
    );
    if (result) res.sendStatus(204);
    else problem(res, 404, "NOT_FOUND", "Category not found");
  });
  const handleCatalogError: ErrorRequestHandler = (
    error: unknown,
    req,
    res,
    next,
  ) => {
    if (
      !error ||
      typeof error !== "object" ||
      !("code" in error) ||
      !("constraint" in error) ||
      typeof error.constraint !== "string"
    )
      return next(error);
    if (
      error.code === "23505" &&
      Object.hasOwn(uniqueFields, error.constraint)
    ) {
      const path = uniqueFields[error.constraint]!;
      problem(
        res,
        400,
        "VALIDATION_ERROR",
        "A catalog record already uses this value",
        [{ path, message: "This value is already in use" }],
      );
      return;
    }
    if (
      error.code === "23503" &&
      error.constraint === "items_category_id_fkey" &&
      req.method === "DELETE"
    ) {
      problem(
        res,
        409,
        "CONFLICT",
        "This category is assigned to one or more items",
      );
      return;
    }
    const references: Record<string, string> = {
      items_category_id_fkey: "category_id",
      items_storage_location_id_fkey: "storage_location_id",
    };
    if (error.code === "23503" && Object.hasOwn(references, error.constraint)) {
      problem(
        res,
        400,
        "VALIDATION_ERROR",
        "A referenced catalog record does not exist",
        [
          {
            path: references[error.constraint]!,
            message: "Select an existing record",
          },
        ],
      );
      return;
    }
    next(error);
  };
  router.use(handleCatalogError);
  return router;
}
