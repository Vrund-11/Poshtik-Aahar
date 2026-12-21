-- Checks that a populated V3 baseline survived the current migration chain.
DO $$
BEGIN
  IF (SELECT count(*) FROM "Restaurant" WHERE id = 'upgrade-drill-restaurant' AND name = 'Upgrade Drill Cafe' AND "enabledModules" @> ARRAY['DINE_IN']::text[]) <> 1 THEN
    RAISE EXCEPTION 'Restaurant missing or migrated defaults wrong';
  END IF;
  IF (SELECT count(*) FROM "Table" WHERE id = 'upgrade-drill-table' AND "qrCode" = 'upgrade-drill-qr') <> 1 THEN
    RAISE EXCEPTION 'Table missing after upgrade';
  END IF;
  IF (SELECT count(*) FROM "MenuItem" WHERE id = 'upgrade-drill-item' AND price = 120.00 AND "dietaryType" = 'VEG') <> 1 THEN
    RAISE EXCEPTION 'Menu item missing or migrated defaults wrong';
  END IF;
  IF (SELECT count(*) FROM "Order" WHERE id = 'upgrade-drill-order' AND "totalAmount" = 120.00 AND "discountAmount" = 0) <> 1 THEN
    RAISE EXCEPTION 'Order missing or migrated defaults wrong';
  END IF;
  IF (SELECT count(*) FROM "OrderItem" WHERE id = 'upgrade-drill-order-item' AND quantity = 1) <> 1 THEN
    RAISE EXCEPTION 'Order item missing after upgrade';
  END IF;
  IF (SELECT count(*) FROM "Payment" WHERE id = 'upgrade-drill-payment' AND status = 'CONFIRMED' AND amount = 120.00) <> 1 THEN
    RAISE EXCEPTION 'Payment missing after upgrade';
  END IF;
  IF to_regclass('public.inventory_operations') IS NULL THEN
    RAISE EXCEPTION 'Inventory operation table missing';
  END IF;
  IF to_regclass('public.payment_attempts') IS NULL THEN
    RAISE EXCEPTION 'Payment attempt table missing';
  END IF;
END $$;
SELECT 'UPGRADED_DATA_PRESERVED' AS result;
