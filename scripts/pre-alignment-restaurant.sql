-- Representative rows created against the original V3 baseline before alignment migrations.
-- Run only in the named disposable upgrade rehearsal database.
BEGIN;
INSERT INTO "Restaurant" ("id", "name", "planExpiresAt", "updatedAt")
VALUES ('upgrade-drill-restaurant', 'Upgrade Drill Cafe', NOW() + INTERVAL '1 year', NOW());
INSERT INTO "Branch" ("id", "restaurantId", "name", "address", "updatedAt")
VALUES ('upgrade-drill-branch', 'upgrade-drill-restaurant', 'Main', 'Test address', NOW());
INSERT INTO "Floor" ("id", "branchId", "name")
VALUES ('upgrade-drill-floor', 'upgrade-drill-branch', 'Ground');
INSERT INTO "Table" ("id", "floorId", "number", "capacity", "qrCode", "updatedAt")
VALUES ('upgrade-drill-table', 'upgrade-drill-floor', 1, 4, 'upgrade-drill-qr', NOW());
INSERT INTO "Menu" ("id", "restaurantId", "name", "updatedAt")
VALUES ('upgrade-drill-menu', 'upgrade-drill-restaurant', 'Lunch', NOW());
INSERT INTO "MenuCategory" ("id", "menuId", "name")
VALUES ('upgrade-drill-category', 'upgrade-drill-menu', 'Meals');
INSERT INTO "MenuItem" ("id", "categoryId", "name", "price", "updatedAt")
VALUES ('upgrade-drill-item', 'upgrade-drill-category', 'Thali', 120.00, NOW());
INSERT INTO "Order" ("id", "restaurantId", "type", "source", "subtotal", "totalAmount", "updatedAt")
VALUES ('upgrade-drill-order', 'upgrade-drill-restaurant', 'TAKEAWAY', 'TAKEAWAY_COUNTER', 120.00, 120.00, NOW());
INSERT INTO "OrderItem" ("id", "orderId", "menuItemId", "name", "quantity", "unitPrice", "totalPrice")
VALUES ('upgrade-drill-order-item', 'upgrade-drill-order', 'upgrade-drill-item', 'Thali', 1, 120.00, 120.00);
INSERT INTO "Payment" ("id", "orderId", "amount", "method", "status", "confirmedAt")
VALUES ('upgrade-drill-payment', 'upgrade-drill-order', 120.00, 'CASH', 'CONFIRMED', NOW());
COMMIT;
