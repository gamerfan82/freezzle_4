-- R2.4.2: additive vehicle fields. Legacy rows read as NULL; no backfill,
-- no fallback values or extra constraints.
ALTER TABLE "Listing"
ADD COLUMN "cylinders" VARCHAR(10),
ADD COLUMN "regional" VARCHAR(30),
ADD COLUMN "bodyCondition" VARCHAR(30);
