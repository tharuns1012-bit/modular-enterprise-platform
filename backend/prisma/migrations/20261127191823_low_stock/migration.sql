-- AlterEnum
ALTER TYPE "NotificationType" ADD VALUE 'LOW_STOCK';

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "lowStockThreshold" INTEGER NOT NULL DEFAULT 5;
