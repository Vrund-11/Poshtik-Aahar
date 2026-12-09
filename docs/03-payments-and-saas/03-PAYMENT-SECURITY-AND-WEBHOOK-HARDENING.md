# 03 — Payment, Webhook & Settlement Concurrency Hardening

Target scope: close Razorpay verify/webhook race conditions, per-restaurant webhook secrets, amount/method verification, mock-mode guard, merchant funds-flow risk, and missing checkout idempotency.

---

## 1. Atomic Payment & Settlement Transactions (Zero Double-KOT / Double-Invoice)

### Current Defects
1. **`confirmPrepaidOrder` ([payment.service.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/payment/payment.service.ts#L249-L339)):** Checks `if (order.paymentStatus === 'CONFIRMED')` **outside** `db.$transaction`. Concurrent `POST /razorpay/verify-client` + `POST /razorpay/webhook` both enter `$transaction`, increment `kotSeq` & `invoiceSeq` twice, emit duplicate `NEW_ORDER` / `NEW_TAKEAWAY` SSE events, deduct inventory twice, and mint loyalty rewards twice.
2. **`closeSessionTransaction` ([table.repository.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/table/table.repository.ts#L377-L407)):** Checks `session.status` outside transaction in [table.service.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/table/table.service.ts#L852-L855) and updates blindly inside `$transaction`. Concurrent cashier clicks without matching `clientIdempotencyKey` can double-increment `invoiceSeq`.

### Required Fix
1. **Inside `confirmPrepaidOrder` `$transaction`:**
   - Execute atomic conditional claim first:
     ```ts
     const claimed = await tx.order.updateMany({
       where: { id: order.id, paymentStatus: { not: 'CONFIRMED' } },
       data: { paymentStatus: 'CONFIRMED', gatewayPaymentId: params.razorpayPaymentId },
     });
     if (claimed.count === 0) {
       return { alreadyConfirmed: true, order: await tx.order.findUniqueOrThrow(...) };
     }
     ```
   - Only if `claimed.count === 1`: increment `kotSeq` / `invoiceSeq`, assign `kotNumber` / `tokenNumber` / `invoiceNumber` / `billToken`, upsert `Payment`, and set `alreadyConfirmed: false`.
   - Emit SSE (`NEW_ORDER`, `NEW_TAKEAWAY`), `InventoryService.deductForOrder`, `completeOrderLoyaltyRewards`, and `sendPushToRestaurantStaff` **only when `!result.alreadyConfirmed`**.
2. **Inside `closeSessionTransaction` `$transaction`:**
   - Guard with atomic `tx.tableSession.updateMany({ where: { id: sessionId, status: { not: 'CLOSED' } }, data: { status: 'CLOSED', ... } })` before incrementing `invoiceSeq`; if `count === 0`, return existing closed session invoice without bumping `invoiceSeq`.

---

## 2. Per-Restaurant Webhook Secret & Route

### Current Defect
- [payment.service.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/payment/payment.service.ts#L431-L435) uses one global `env.RAZORPAY_WEBHOOK_SECRET || env.RAZORPAY_KEY_SECRET`. Restaurants using their own Razorpay keys have their own Razorpay webhook secret, causing every webhook to fail signature validation.

### Required Fix
1. **Schema ([schema.prisma](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/prisma/schema.prisma)):**
   - Add `razorpayWebhookSecretEnc String?` to `Restaurant`.
2. **Owner Settings ([owner.controller.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/owner/owner.controller.ts)):**
   - Allow owner to save `razorpayWebhookSecret` (encrypted via `encryptSecret()`, never returned in plaintext; return `hasWebhookSecret: boolean`).
   - Display exact per-restaurant webhook URL in Owner Payment Settings: `https://<api-domain>/api/v1/payments/razorpay/webhook/<restaurantId>`.
3. **Webhook Handler ([payment.controller.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/payment/payment.controller.ts) & [payment.service.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/payment/payment.service.ts)):**
   - Support `POST /api/v1/payments/razorpay/webhook/:restaurantId` (primary for restaurant orders) and keep `POST /api/v1/payments/razorpay/webhook` (looks up order -> restaurant webhook secret, or uses platform `RAZORPAY_WEBHOOK_SECRET` for SaaS subscription payments).
   - **Never** fall back to `RAZORPAY_KEY_SECRET` when verifying webhooks — Razorpay webhook secret is distinct from API key secret.

---

## 3. Webhook Amount, Currency & Order Verification

### Current Defect
- [payment.service.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/payment/payment.service.ts#L445-L464) passes `skipSignatureCheck: true` without verifying paid amount or currency against DB order total.

### Required Fix
- In `handleWebhook`:
  1. Verify HMAC-SHA256 over raw body using restaurant's decrypted webhook secret.
  2. Extract `entity = event.payload?.payment?.entity || event.payload?.order?.entity`.
  3. Look up DB `Order` by `gatewayOrderId` first.
  4. Verify `entity.currency === 'INR'` and `Number(entity.amount) === Math.round(Number(order.totalAmount) * 100)` (or `amount_paid` for `order.paid`). If mismatch, log security alert, mark payment `FLAGGED` / throw error, and do **not** confirm order.

---

## 4. Strict Mock-Mode Gate & Zero Platform Funds-Holding

### Current Defects
1. `env.NODE_ENV` defaults to `'development'` ([env.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/config/env.ts#L39)). If production deploy misses `NODE_ENV=production`, mock mode activates and skips signature verification.
2. `resolveRazorpayKeys` ([payment.service.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/payment/payment.service.ts#L26-L32)) falls back to platform `env.RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` for guest food orders when restaurant has no keys — putting PostiKK Aaharr in the funds flow (RBI Payment Aggregator / GST compliance risk).

### Required Fix
1. **Explicit Opt-In for Mock Payments:**
   - Add `ALLOW_MOCK_PAYMENTS` boolean env (`default('false')`). Allow mock confirmation **only** when `env.NODE_ENV === 'development' && env.ALLOW_MOCK_PAYMENTS === true`.
   - Apply identical rule in both [payment.service.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/payment/payment.service.ts#L268) and [billing.service.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/billing/billing.service.ts#L230).
2. **Separate Platform Keys vs Restaurant Keys:**
   - **Guest food orders (`PaymentService`):** **ONLY** use `restaurant.razorpayKeyId` + `restaurant.razorpaySecretEnc` (NEVER fall back to platform `env.RAZORPAY_KEY_ID`). If a restaurant lacks Razorpay keys, disable `PREPAID_FIRST` / online Razorpay checkout and use Direct UPI QR (`upi://pay`) or Cash/Counter.
   - **SaaS Subscription (`BillingService`):** Uses platform `env.RAZORPAY_KEY_ID` / `env.RAZORPAY_KEY_SECRET` + `env.RAZORPAY_WEBHOOK_SECRET` (platform's own subscription revenue).

---

## 5. Accurate Z-Report Payment Method & Checkout Idempotency

### Current Defects
1. [payment.service.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/payment/payment.service.ts#L315) hardcodes `method: 'UPI'` for all Razorpay orders regardless of whether guest used Card, UPI, or Netbanking -> corrupts Z-Report totals.
2. `POST /payments/razorpay/create-order` ([payment.controller.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/payment/payment.controller.ts#L11-L32)) and `POST /takeaway` ([takeaway.controller.ts](file:///c:/Users/vrund/OneDrive/Desktop/foodmart/backend/src/modules/takeaway/takeaway.controller.ts#L79)) lack `clientIdempotencyKey`, allowing double-tap duplicate orders.

### Required Fix
1. **Map Actual Payment Method:**
   - Accept optional `paymentMethod` from webhook `entity.method` (`'upi' -> 'UPI'`, `'card' -> 'CARD'`, else `'UPI'`/`'ONLINE'` per `PaymentMethod` enum) or Razorpay Payment Fetch (`GET /v1/payments/:id`) inside `confirmPrepaidOrder` during `/verify-client`.
2. **Idempotency Keys Everywhere:**
   - Add `clientIdempotencyKey` (`z.string().max(80).optional()`) to `createOrderSchema` and `placeTakeawayOrderSchema`.
   - Enforce lookup-or-create before creating Razorpay order / takeaway row, and generate key per checkout attempt on guest cart pages.
3. **Abandoned Draft Order Cleanup:**
   - Add scheduled cleanup (or expiry check) for `paymentStatus: 'PENDING'` prepaid orders older than `30m` so unpaid abandoned Razorpay carts never clutter customer history or DB.

---

## 6. Verification Gate
- [ ] Concurrency test (`Promise.all` firing `/verify-client` + `/webhook` simultaneously): `kotSeq` increments **once**, `invoiceSeq` increments **once**, `NEW_ORDER` fires **once**.
- [ ] Webhook test: mismatched `entity.amount` returns `400` and keeps order `PENDING`.
- [ ] Restaurant without own Razorpay keys cannot create platform-funded guest Razorpay order; Direct UPI QR still works.
- [ ] Mock verify request in non-dev env (`NODE_ENV=production` or `ALLOW_MOCK_PAYMENTS=false`) returns `400/403`.
