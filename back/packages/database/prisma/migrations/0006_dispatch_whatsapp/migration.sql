ALTER TABLE "PurchaseOrder"
  ADD COLUMN "dispatchWaJobId" TEXT,
  ADD COLUMN "dispatchWaStatus" TEXT;

CREATE UNIQUE INDEX "PurchaseOrder_dispatchWaJobId_key" ON "PurchaseOrder" ("dispatchWaJobId");
