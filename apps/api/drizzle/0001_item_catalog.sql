CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
--> statement-breakpoint
CREATE TABLE categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE storage_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  contact_person text,
  phone text,
  email text,
  address text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TYPE item_unit AS ENUM ('piece','tablet','capsule','vial','ampule','box','bottle','pack','sachet','tube','roll','pair','set','other');
--> statement-breakpoint
CREATE TABLE items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku public.citext NOT NULL UNIQUE,
  barcode text,
  name text NOT NULL,
  generic_name text,
  category_id uuid NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  unit item_unit NOT NULL,
  reorder_level integer NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  storage_location_id uuid REFERENCES storage_locations(id) ON DELETE RESTRICT,
  has_expiry boolean NOT NULL DEFAULT true,
  is_controlled boolean NOT NULL DEFAULT false,
  notes text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX items_barcode_key ON items(barcode) WHERE barcode IS NOT NULL;
--> statement-breakpoint
CREATE INDEX items_category_id_idx ON items(category_id);
--> statement-breakpoint
CREATE INDEX items_name_idx ON items(name);
--> statement-breakpoint
CREATE INDEX items_name_trgm_idx ON items USING gin (lower(name) public.gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX items_generic_name_trgm_idx ON items USING gin (lower(generic_name) public.gin_trgm_ops);
--> statement-breakpoint
INSERT INTO categories (name) VALUES
  ('Medicines'), ('Medical Supplies'), ('Laboratory'), ('Dental'), ('Office Supplies');
