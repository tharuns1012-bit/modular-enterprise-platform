-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "invoiceNumber" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Payment_invoiceNumber_key" ON "Payment"("invoiceNumber");


-- Invoice numbers come from a sequence: safe under concurrency (no "max + 1" race).
CREATE SEQUENCE "invoice_number_seq";

-- Backfill: every payment that was ever captured (PAID, or REFUNDED after being paid) gets a number,
-- in the order it was paid.
WITH numbered AS (
  SELECT id, COALESCE("paidAt", "updatedAt") AS at,
         row_number() OVER (ORDER BY COALESCE("paidAt", "updatedAt"), id) AS n
  FROM "Payment" WHERE status IN ('PAID', 'REFUNDED')
)
UPDATE "Payment" p
SET "invoiceNumber" = 'INV-' || to_char(numbered.at, 'YYYY') || '-' || lpad(numbered.n::text, 6, '0')
FROM numbered WHERE p.id = numbered.id;

-- Continue numbering after the backfilled ones.
SELECT setval('invoice_number_seq', (SELECT count(*) FROM "Payment" WHERE status IN ('PAID', 'REFUNDED')) + 1, false);
