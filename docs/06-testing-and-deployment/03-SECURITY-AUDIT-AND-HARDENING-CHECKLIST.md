# 03 — Security Audit, Tenant Isolation & Compliance Checklist

Run this gate before onboarding any real paying restaurant.

---

## 1. Multi-Tenant & Guest Access Rules

1. **Every restaurant-scoped endpoint MUST verify `staff.restaurantId === targetRestaurantId`** (or `ADMIN` role). Never trust `:restaurantId` from URL/body alone.
2. **Every guest session endpoint MUST call `assertSessionAccess(c, session)`:**
   * Allows `X-Guest-Token === session.guestToken` OR `user.userId === session.customerId` OR active staff of that restaurant.
3. **Unauthenticated public routes allowed ONLY on:**
   * `GET /api/v1/restaurants`, `GET /api/v1/restaurants/:id`
   * `GET /api/v1/menus/:restaurantId/menu`
   * `POST /api/v1/sessions/initiate`, `POST /api/v1/sessions/verify`
   * `GET /api/v1/sessions/public/bill/:billToken` (unguessable UUID/CUID token)
   * `POST /api/v1/payments/razorpay/webhook` (verified by `X-Razorpay-Signature` HMAC)

---

## 2. Secrets, Credentials & Payment Safety

* **Merchant Razorpay Secrets:** Encrypt `Restaurant.razorpaySecretEnc` with AES-256-GCM using server-side `ENCRYPTION_KEY` (32-byte hex in env); never return secret in API responses.
* **Webhook Verification:** Always compute `HMAC-SHA256` over the **raw request body** (`await c.req.text()`) and compare with `crypto.timingSafeEqual`.
* **Price Tampering Prevention:** Never accept `price`, `subtotal`, or `totalAmount` from client cart payloads; always recompute from `MenuItem.price` + `TaxConfig` + `Offer` in DB inside `OrderService` / `TableService`.
* **OTP / Verify Code Lockout:** Lock `TableSession` verification after 5 failed guesses until staff approves or guest calls `/regenerate-code`.

---

## 3. HTTP Headers, Uploads & Indian Compliance

* **R2 Image Uploads (`backend/src/lib/r2.ts` + Gemini Menu Scanner):** Enforce max `2 MB`, verify magic bytes (`JPEG`/`PNG`/`WebP`), reject SVG/HTML uploads.
* **Security Headers (Next.js & Caddy/Nginx):** `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`.
* **GST Invoice Requirements:** Sequential FY invoice numbers (`INV-2627-0001`), separate CGST + SGST lines, optional `GSTIN` and `FSSAI` display, and `customer.phone` stored with clear billing consent (`"For order updates & GST bill"`).
