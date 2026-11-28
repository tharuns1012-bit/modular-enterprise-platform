-- Enterprises get their own status type so sign-ups can be PENDING / REJECTED
-- (ActiveStatus stays as it is for products and sellers).
CREATE TYPE "EnterpriseStatus" AS ENUM ('PENDING', 'ACTIVE', 'INACTIVE', 'REJECTED');

-- Hand-written instead of Prisma's generated DROP + ADD COLUMN, which would have reset every
-- enterprise to ACTIVE. Convert the column in place so existing ACTIVE/INACTIVE values are kept.
ALTER TABLE "Enterprise" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Enterprise" ALTER COLUMN "status" TYPE "EnterpriseStatus" USING ("status"::text::"EnterpriseStatus");
ALTER TABLE "Enterprise" ALTER COLUMN "status" SET DEFAULT 'ACTIVE';

ALTER TABLE "Enterprise" ADD COLUMN "reviewedAt" TIMESTAMP(3);
ALTER TABLE "Enterprise" ADD COLUMN "rejectionReason" TEXT;

ALTER TYPE "NotificationType" ADD VALUE 'ENTERPRISE_SIGNUP';
