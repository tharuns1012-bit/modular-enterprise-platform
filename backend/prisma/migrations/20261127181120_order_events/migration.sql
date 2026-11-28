-- CreateEnum
CREATE TYPE "OrderEventType" AS ENUM ('CREATED', 'STATUS_CHANGED', 'PAYMENT_PAID', 'PAYMENT_FAILED', 'PAYMENT_REFUNDED');

-- CreateTable
CREATE TABLE "OrderEvent" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "type" "OrderEventType" NOT NULL,
    "fromStatus" "OrderStatus",
    "toStatus" "OrderStatus",
    "actorId" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OrderEvent_orderId_createdAt_idx" ON "OrderEvent"("orderId", "createdAt");

-- AddForeignKey
ALTER TABLE "OrderEvent" ADD CONSTRAINT "OrderEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderEvent" ADD CONSTRAINT "OrderEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill history for orders that existed before events were tracked.
INSERT INTO "OrderEvent" ("id", "orderId", "type", "toStatus", "actorId", "createdAt")
SELECT gen_random_uuid(), o."id", 'CREATED', 'PENDING', b."userId", o."createdAt"
FROM "Order" o JOIN "Buyer" b ON b."id" = o."buyerId";

INSERT INTO "OrderEvent" ("id", "orderId", "type", "fromStatus", "toStatus", "note", "createdAt")
SELECT gen_random_uuid(), o."id", 'STATUS_CHANGED', NULL, o."status", 'Recorded before history tracking', o."updatedAt"
FROM "Order" o WHERE o."status" <> 'PENDING';

INSERT INTO "OrderEvent" ("id", "orderId", "type", "note", "createdAt")
SELECT gen_random_uuid(), p."orderId",
       CASE p."status" WHEN 'PAID' THEN 'PAYMENT_PAID'::"OrderEventType" ELSE 'PAYMENT_REFUNDED'::"OrderEventType" END,
       COALESCE(p."method"::text, 'Unknown method'), COALESCE(p."paidAt", p."updatedAt")
FROM "Payment" p WHERE p."status" IN ('PAID', 'REFUNDED');
