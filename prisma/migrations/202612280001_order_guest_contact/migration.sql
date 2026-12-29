CREATE TABLE "OrderGuestContact" (
  "orderId" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  CONSTRAINT "OrderGuestContact_pkey" PRIMARY KEY ("orderId"),
  CONSTRAINT "OrderGuestContact_orderId_fkey" FOREIGN KEY ("orderId")
    REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
