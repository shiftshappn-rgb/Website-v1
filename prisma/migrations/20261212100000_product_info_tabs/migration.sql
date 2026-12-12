-- AlterTable
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "showFitTab" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "showFabricTab" BOOLEAN NOT NULL DEFAULT true;

-- Accessories (and their children) default to hidden Fit/Fabric tabs.
UPDATE "Product" AS p
SET
  "showFitTab" = false,
  "showFabricTab" = false
FROM "Category" AS c
LEFT JOIN "Category" AS parent ON parent.id = c."parentCategoryId"
WHERE p."categoryId" = c.id
  AND (
    c.slug = 'accessories'
    OR parent.slug = 'accessories'
  );
