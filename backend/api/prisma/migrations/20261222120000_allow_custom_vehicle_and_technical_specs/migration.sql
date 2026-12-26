-- P6-VEHICLE-CATALOG-FLEXIBILITY-01: additive custom vehicle names and optional
-- technical specification data. Existing listings keep their catalog IDs.
ALTER TABLE "Listing" ALTER COLUMN "makeId" DROP NOT NULL;
ALTER TABLE "Listing" ALTER COLUMN "modelId" DROP NOT NULL;

ALTER TABLE "Listing"
ADD COLUMN "customMakeName" VARCHAR(80),
ADD COLUMN "customModelName" VARCHAR(100),
ADD COLUMN "technicalSpecs" JSONB;

-- A listing identifies its vehicle by either a catalog reference or an explicit
-- non-blank custom name, never both and never neither.
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_vehicle_make_reference"
  CHECK (
    ("makeId" IS NOT NULL AND "customMakeName" IS NULL)
    OR (
      "makeId" IS NULL
      AND "customMakeName" IS NOT NULL
      AND length(btrim("customMakeName")) > 0
    )
  );

ALTER TABLE "Listing" ADD CONSTRAINT "Listing_vehicle_model_reference"
  CHECK (
    ("modelId" IS NOT NULL AND "customModelName" IS NULL)
    OR (
      "modelId" IS NULL
      AND "customModelName" IS NOT NULL
      AND length(btrim("customModelName")) > 0
    )
  );

-- A catalog model always belongs to a catalog make; a custom model may be paired
-- with either a catalog make or a custom make.
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_vehicle_model_requires_catalog_make"
  CHECK ("modelId" IS NULL OR "makeId" IS NOT NULL);
