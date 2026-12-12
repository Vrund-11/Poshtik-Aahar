# PostiKK Aaharr — API, Auth & Domain Contracts (`02-API-AND-SCHEMA-CONTRACTS.md`)

Non-obvious invariants that **Gemini** and **Antigravity** MUST preserve across edits.

---

## 1. Auth Headers, Tokens & Storage Keys (Do Not Rename Without Migration)

| Actor | Auth Mechanism | Notes |
|---|---|---|
| Staff / Owner / Admin | `Authorization: Bearer <jwt>` + cookie `foodmood_token` | JWT supports optional `impersonatedBy` (`20m` admin impersonation; blocks `/owner/payment-gateway`) |
| QR Dine-In Guest | `X-Guest-Token` header (`localStorage['foodmood_guest_token']`) | Bound per `TableSession`; cleared automatically if scanned `qrCode`/`shortCode` mismatches stored session |
| Public Takeaway Tracker | `?key=` / `X-Order-Key` HMAC (`makeOrderAccessKey`) stored in `localStorage['foodmart_tk_key_<id>']` | Required for unauthenticated `GET /takeaway/:id` and `/sse/takeaway/:orderId` |
| Zero-PIN Loyalty | Signed HMAC `loyaltyToken` (`signLoyaltyToken(customerId, restaurantId)`) stored in `localStorage['foodmart_loyalty_<restId>']` | Phone alone never leaks rewards; counter desk uses authenticated `GET /loyalty/staff-lookup?phone=` |
| Public Bill Dish Ratings | `X-Bill-Token` header (or `X-Guest-Token` / `X-Order-Key` for takeaway / authenticated owning customer) | Verified diner gate in `rating.controller.ts`; raw session IDs do not authorize; rating read requires proof and returns minimal fields; `1–2★` ratings auto-create complaint with local rating-based triage |

---

## 2. Dynamic Staff RBAC (`STAFF_PERMISSION_KEYS`)

- Defined in `packages/shared/src/utils/permissions.ts`:
  - `POS`, `FLOOR`, `SETTLE`, `VOID_KOT`, `KDS`, `TAKEAWAY`, `QUEUE_RES`, `MENU_TOGGLE`, `REPORTS`
- Resolution priority in `hasStaffPermission(role, perm, restaurant.rolePermissions, staff.permissionsOverride)`:
  1. `OWNER` / `ADMIN` -> always `true`
  2. `staff.permissionsOverride[perm]` if boolean defined
  3. `restaurant.rolePermissions[role][perm]`
  4. `DEFAULT_ROLE_PERMISSIONS[role][perm]`
- Templates via `PUT /api/v1/owner/role-permissions`: `SOLO_CAFE`, `WAITER_KITCHEN`, `FULL_TEAM`.

---

## 3. Rewards, Anti-Stacking & Settlement Timing

- Evaluated server-side in `backend/src/lib/loyaltyEngine.ts` (`evaluateCheckoutRewards`):
  - Computes `MAX(activeOffer, tierDiscount)` (never stacks Offer + Tier).
  - Applies single best or manual `FM-XXXX` `RewardCode` (`PERCENT` | `FLAT` | `FREE_ITEM`).
  - Optional wallet points capped at `<= 20%` of subtotal; total combined discount capped at `<= 50%` of subtotal.
  - On settlement/payment (`confirmPayment`, `confirmPrepaidOrder`, `PATCH /takeaway/:id/paid`), `completeOrderLoyaltyRewards` consumes redeemed code, increments visits/stamps/`dishCounts`, mints unlocked `FM-XXXX` codes, and signs `loyaltyToken`.
  - Dine-In bill guest removal persists `appliedRewardLabel: '__SKIPPED__'` so settlement does not unexpectedly consume a saved code.

---

## 4. Menu Importer & Pricing Invariants

- Server pricing is authoritative (`resolveServerItemPricing` in `backend/src/lib/pricing.ts`) — client prices/modifier amounts are ignored.
- All daily/window queries use IST UTC helpers (`getIstDayRange`, `getIstWindowStart` in `backend/src/lib/dateIst.ts`).
- `MenuImportModal` / `menuImport.service.ts` accepts:
  - AI pasted JSON or CSV (`parseUniversalMenuInput`)
  - Direct photo/PDF AI extraction disabled (HTTP 410). Use external manual prompt-to-JSON or CSV paste; no runtime AI calls.
  - Wikimedia Commons dish image resolver (`imageQuery` -> `baseQuery` round-robin -> `avatar:named` SVG data URI fallback) + local WebP/JPG/PNG upload (`POST /menus/items/upload-image` & `/admin/restaurants/:id/menu/items/upload-image`).

---

## 5. V2 onboarding contracts (`refactor/v2`)

- `GET /api/v1/owner/onboarding/readiness` derives tenant from authenticated active owner; returns configuration checks, remainingRequired and configured. It never returns gateway credentials. Configured means records exist, not payment or hardware acceptance.
- Shared `OUTLET_PRESETS` recommends service settings without choosing taxes or activating online payments. `POST /owner/onboarding` rejects incompatible service flags and returns only restaurant ID and setupCompleted. Existing settings can be replaced only through intentional submission; API permissions remain server-enforced.

## 6. Build & Tooling Gotchas

- Always rebuild shared (`npm run build --workspace=packages/shared`) before backend/web builds if `packages/shared/src/*` changed.
- Next.js `next build`: avoid bare `useSearchParams()` outside `<Suspense>` in client pages.
- On Windows PowerShell 5.1, use `;` (not `&&`) and local `node_modules\.bin\prisma.cmd`.
