# Graph Report - foodmart  (2026-12-12)

## Corpus Check
- 209 files · ~157,037 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 996 nodes · 1622 edges · 119 communities (88 shown, 31 thin omitted)
- Extraction: 90% EXTRACTED · 10% INFERRED · 0% AMBIGUOUS · INFERRED: 157 edges (avg confidence: 0.8)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a1035b39`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- [[_COMMUNITY_Community 0|Community 0]]
- [[_COMMUNITY_Community 1|Community 1]]
- [[_COMMUNITY_Community 2|Community 2]]
- [[_COMMUNITY_Community 3|Community 3]]
- [[_COMMUNITY_Community 4|Community 4]]
- [[_COMMUNITY_Community 5|Community 5]]
- [[_COMMUNITY_Community 6|Community 6]]
- [[_COMMUNITY_Community 7|Community 7]]
- [[_COMMUNITY_Community 8|Community 8]]
- [[_COMMUNITY_Community 9|Community 9]]
- [[_COMMUNITY_Community 10|Community 10]]
- [[_COMMUNITY_Community 11|Community 11]]
- [[_COMMUNITY_Community 12|Community 12]]
- [[_COMMUNITY_Community 13|Community 13]]
- [[_COMMUNITY_Community 14|Community 14]]
- [[_COMMUNITY_Community 15|Community 15]]
- [[_COMMUNITY_Community 16|Community 16]]
- [[_COMMUNITY_Community 17|Community 17]]
- [[_COMMUNITY_Community 18|Community 18]]
- [[_COMMUNITY_Community 19|Community 19]]
- [[_COMMUNITY_Community 20|Community 20]]
- [[_COMMUNITY_Community 21|Community 21]]
- [[_COMMUNITY_Community 22|Community 22]]
- [[_COMMUNITY_Community 23|Community 23]]
- [[_COMMUNITY_Community 24|Community 24]]
- [[_COMMUNITY_Community 25|Community 25]]
- [[_COMMUNITY_Community 26|Community 26]]
- [[_COMMUNITY_Community 27|Community 27]]
- [[_COMMUNITY_Community 28|Community 28]]
- [[_COMMUNITY_Community 29|Community 29]]
- [[_COMMUNITY_Community 30|Community 30]]
- [[_COMMUNITY_Community 31|Community 31]]
- [[_COMMUNITY_Community 32|Community 32]]
- [[_COMMUNITY_Community 33|Community 33]]
- [[_COMMUNITY_Community 34|Community 34]]
- [[_COMMUNITY_Community 35|Community 35]]
- [[_COMMUNITY_Community 36|Community 36]]
- [[_COMMUNITY_Community 37|Community 37]]
- [[_COMMUNITY_Community 38|Community 38]]
- [[_COMMUNITY_Community 39|Community 39]]
- [[_COMMUNITY_Community 40|Community 40]]
- [[_COMMUNITY_Community 42|Community 42]]
- [[_COMMUNITY_Community 43|Community 43]]
- [[_COMMUNITY_Community 44|Community 44]]
- [[_COMMUNITY_Community 45|Community 45]]
- [[_COMMUNITY_Community 46|Community 46]]
- [[_COMMUNITY_Community 47|Community 47]]
- [[_COMMUNITY_Community 48|Community 48]]
- [[_COMMUNITY_Community 49|Community 49]]
- [[_COMMUNITY_Community 50|Community 50]]
- [[_COMMUNITY_Community 51|Community 51]]
- [[_COMMUNITY_Community 52|Community 52]]
- [[_COMMUNITY_Community 53|Community 53]]
- [[_COMMUNITY_Community 54|Community 54]]
- [[_COMMUNITY_Community 55|Community 55]]
- [[_COMMUNITY_Community 57|Community 57]]
- [[_COMMUNITY_Community 58|Community 58]]
- [[_COMMUNITY_Community 59|Community 59]]
- [[_COMMUNITY_Community 60|Community 60]]
- [[_COMMUNITY_Community 63|Community 63]]
- [[_COMMUNITY_Community 64|Community 64]]
- [[_COMMUNITY_Community 65|Community 65]]
- [[_COMMUNITY_Community 66|Community 66]]
- [[_COMMUNITY_Community 67|Community 67]]
- [[_COMMUNITY_Community 68|Community 68]]
- [[_COMMUNITY_Community 69|Community 69]]
- [[_COMMUNITY_Community 70|Community 70]]
- [[_COMMUNITY_Community 72|Community 72]]
- [[_COMMUNITY_Community 73|Community 73]]

## God Nodes (most connected - your core abstractions)
1. `useAuth()` - 49 edges
2. `Number()` - 44 edges
3. `TableRepository` - 30 edges
4. `Button()` - 29 edges
5. `publish()` - 27 edges
6. `OrderRepository` - 24 edges
7. `Badge()` - 21 edges
8. `TableService` - 20 edges
9. `authMiddleware()` - 16 edges
10. `printKotTicket()` - 14 edges

## Surprising Connections (you probably didn't know these)
- `runGuest()` --calls--> `Number()`  [INFERRED]
  tests/e2e/full-showcase.spec.ts → apps/web/app/(pos)/owner/billing/page.tsx
- `runReconnectSync()` --calls--> `refreshAuthSession()`  [INFERRED]
  apps/web/app/(pos)/layout.tsx → packages/shared/src/utils/api.ts
- `resolveServerItemPricing()` --calls--> `Number()`  [INFERRED]
  backend/src/lib/pricing.ts → apps/web/app/(pos)/owner/billing/page.tsx
- `sanitizeOrder()` --calls--> `Number()`  [INFERRED]
  backend/src/modules/order/order.service.ts → apps/web/app/(pos)/owner/billing/page.tsx
- `generateRestaurantExportWorkbook()` --calls--> `Number()`  [INFERRED]
  backend/src/modules/owner/export.service.ts → apps/web/app/(pos)/owner/billing/page.tsx

## Communities (119 total, 31 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.06
Nodes (54): DashboardShell(), onOnline(), HelpTour(), useRestaurantStream(), useTables(), cacheMenuOffline(), cacheTablesOffline(), cacheTaxOffline() (+46 more)

### Community 1 - "Community 1"
Cohesion: 0.06
Nodes (26): useKitchenOrders(), useTakeawayOrders(), useUpdateOrderStatus(), async(), fetchKitchenOrders(), getElapsedMins(), getSlaClasses(), getTableLabel() (+18 more)

### Community 2 - "Community 2"
Cohesion: 0.07
Nodes (27): DietaryDot(), DishPhoto(), async(), loadAttendance(), loadPayroll(), setStatus(), fetchDetails(), getUrgencyColor() (+19 more)

### Community 3 - "Community 3"
Cohesion: 0.08
Nodes (16): handleClaimPayment(), formatTime(), handleCallServer(), handleCodeSelection(), handleRegenerate(), handleVerify(), sendPushToRestaurantStaff(), publish() (+8 more)

### Community 4 - "Community 4"
Cohesion: 0.07
Nodes (24): invalidateRestaurantMenuAndNotify(), ProvisioningConflict, provisionRestaurant(), getPublicVapidKey(), deleteFromR2(), uploadToR2(), validateImageMagicBytes(), ensureTablesHaveShortCodes() (+16 more)

### Community 5 - "Community 5"
Cohesion: 0.11
Nodes (19): handlePlaceOrder(), useCart(), useMenu(), usePlaceOrder(), useRestaurant(), handleReserve(), loadRazorpaySdk(), runPrepaidRazorpayCheckout() (+11 more)

### Community 6 - "Community 6"
Cohesion: 0.1
Nodes (18): handleRequestPrintedBill(), loadBillData(), QRLandingPage(), useSession(), useSessionOrders(), useTableStream(), handleOtpChange(), handleOtpKeyDown() (+10 more)

### Community 7 - "Community 7"
Cohesion: 0.08
Nodes (6): getIstDayRange(), getIstWindowStart(), OrderRepository, addTableSheet(), generateRestaurantExportWorkbook(), tableSheet()

### Community 8 - "Community 8"
Cohesion: 0.08
Nodes (14): cycleNextPhoto(), handleClose(), handleDishPhotoChosen(), handleFileUpload(), reset(), retryKeyword(), updateItem(), handleDishImageUpload() (+6 more)

### Community 10 - "Community 10"
Cohesion: 0.1
Nodes (11): getBranch(), getCuisine(), useLoyalty(), useOrderHistory(), useRestaurants(), LoyaltyPage(), getStatusBadge(), handleReorder() (+3 more)

### Community 11 - "Community 11"
Cohesion: 0.12
Nodes (6): verifyOrderAccessKey(), authMiddleware(), optionalAuthMiddleware(), getClientIp(), rateLimit(), rbacMiddleware()

### Community 13 - "Community 13"
Cohesion: 0.13
Nodes (12): clearAccessTokenCookie(), clearRefreshTokenCookie(), isProd(), setAccessTokenCookie(), setRefreshTokenCookie(), signAccessToken(), signRefreshToken(), verifyRefreshToken() (+4 more)

### Community 14 - "Community 14"
Cohesion: 0.11
Nodes (10): createRedisClient(), InMemoryTTLStore, isRedisReady(), verifyAccessToken(), addConnection(), deliverLocal(), removeConnection(), errorHandler() (+2 more)

### Community 15 - "Community 15"
Cohesion: 0.16
Nodes (7): Badge(), Button(), Card(), fetchOwnerDashboard(), handleSubmit(), SetupRestaurant(), pollReservationStatus()

### Community 16 - "Community 16"
Cohesion: 0.26
Nodes (10): Number(), resolveCustomerTier(), computeGstTotals(), completeOrderLoyaltyRewards(), evaluateCheckoutRewards(), generateUniqueRewardCode(), signLoyaltyToken(), evaluateActiveOffers() (+2 more)

### Community 17 - "Community 17"
Cohesion: 0.19
Nodes (5): copyPassword(), generatePassword(), handleSave(), fetchAnalytics(), useAuth()

### Community 18 - "Community 18"
Cohesion: 0.24
Nodes (11): addCuisine(), fetchBranches(), fetchFloors(), fetchRestaurant(), fetchTables(), handleAddBranch(), handleAddFloor(), handleAddTable() (+3 more)

### Community 19 - "Community 19"
Cohesion: 0.33
Nodes (5): decryptSecret(), makeOrderAccessKey(), mapRazorpayMethodToPaymentMethod(), PaymentService, verifyRazorpayWebhookSignature()

### Community 20 - "Community 20"
Cohesion: 0.24
Nodes (5): fetchComplaints(), getSentimentEmoji(), getUrgencyColor(), handleResolve(), markResolved()

### Community 21 - "Community 21"
Cohesion: 0.29
Nodes (5): AuthProvider(), decodeJwt(), getCookie(), removeCookie(), setCookie()

### Community 22 - "Community 22"
Cohesion: 0.29
Nodes (7): useQueue(), fetchBranches(), fetchQueue(), getElapsedTimeMins(), handleAddGuest(), handleCallGuest(), handleSeatGuest()

### Community 23 - "Community 23"
Cohesion: 0.24
Nodes (3): handleRouteRedirect(), handleSubmit(), onSubmit()

### Community 24 - "Community 24"
Cohesion: 0.33
Nodes (6): fetchBranches(), fetchReservations(), getDaysArray(), getStatusBadgeClass(), handleAddReservation(), handleUpdateStatus()

### Community 26 - "Community 26"
Cohesion: 0.27
Nodes (6): analyzeComplaint(), classifyComplaint(), formatInvoiceNumber(), getIndianFiscalYearTag(), verifyLoyaltyToken(), resolveServerItemPricing()

### Community 27 - "Community 27"
Cohesion: 0.27
Nodes (6): getOnboardingReadinessSingleQuery(), readinessFromFacts(), getOnboardingReadiness(), getOnboardingReadinessLegacy(), run(), buildSetupChecks()

### Community 28 - "Community 28"
Cohesion: 0.42
Nodes (6): AdminDashboard(), fetchDashboardData(), handleCreateRestaurant(), handleEditRestaurant(), handleOpenEditModal(), handleQuickToggle()

### Community 29 - "Community 29"
Cohesion: 0.22
Nodes (3): RootLayout(), CartProvider(), SessionProvider()

### Community 31 - "Community 31"
Cohesion: 0.36
Nodes (4): handleDecrement(), handleIncrement(), handleSaveAccount(), handleSaveDefaults()

### Community 32 - "Community 32"
Cohesion: 0.5
Nodes (5): fetchRestaurants(), handleCreateRestaurant(), handleEditRestaurant(), handleOpenEditModal(), handleQuickToggle()

### Community 34 - "Community 34"
Cohesion: 0.32
Nodes (3): InventoryService, getNowIST(), isOfferActiveAt()

### Community 35 - "Community 35"
Cohesion: 0.43
Nodes (6): handleCreateRestaurantSubmit(), handleForgotSubmit(), handleLoginSubmit(), handleResetSubmit(), handleResolveComplaintSubmit(), handleToggleStatus()

### Community 36 - "Community 36"
Cohesion: 0.43
Nodes (3): fetchOrderDetails(), getStatusStep(), handleEvent()

### Community 37 - "Community 37"
Cohesion: 0.48
Nodes (3): handleCloseSession(), handleReviewSubmit(), handleStarClick()

### Community 39 - "Community 39"
Cohesion: 0.53
Nodes (4): getCookie(), removeCookie(), request(), setCookie()

### Community 42 - "Community 42"
Cohesion: 0.47
Nodes (3): handleDecrement(), handleIncrement(), handleSave()

### Community 43 - "Community 43"
Cohesion: 0.53
Nodes (4): async(), handleCreateOffer(), handlePublishCombo(), loadAll()

### Community 44 - "Community 44"
Cohesion: 0.53
Nodes (4): encryptSecret(), getAesKey(), req(), run()

### Community 47 - "Community 47"
Cohesion: 0.83
Nodes (3): fetchStaff(), handleAddStaff(), handleToggleStaffActive()

## Knowledge Gaps
- **1 isolated node(s):** `ProvisioningConflict`
  These have ≤1 connection - possible missing edges or undocumented components.
- **31 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Number()` connect `Community 16` to `Community 0`, `Community 2`, `Community 3`, `Community 4`, `Community 5`, `Community 7`, `Community 9`, `Community 13`, `Community 14`, `Community 15`, `Community 17`, `Community 18`, `Community 19`, `Community 22`, `Community 26`, `Community 34`, `Community 38`, `Community 40`, `Community 43`, `Community 44`, `Community 51`, `Community 67`, `Community 68`, `Community 69`?**
  _High betweenness centrality (0.325) - this node is a cross-community bridge._
- **Why does `useAuth()` connect `Community 17` to `Community 0`, `Community 1`, `Community 2`, `Community 6`, `Community 10`, `Community 13`, `Community 15`, `Community 18`, `Community 20`, `Community 21`, `Community 22`, `Community 23`, `Community 24`, `Community 29`, `Community 31`, `Community 39`, `Community 40`, `Community 41`, `Community 47`, `Community 56`?**
  _High betweenness centrality (0.236) - this node is a cross-community bridge._
- **Why does `Button()` connect `Community 15` to `Community 33`, `Community 2`, `Community 1`, `Community 37`, `Community 5`, `Community 8`, `Community 41`, `Community 42`, `Community 17`, `Community 50`, `Community 51`, `Community 52`, `Community 20`, `Community 22`, `Community 18`, `Community 24`, `Community 31`?**
  _High betweenness centrality (0.110) - this node is a cross-community bridge._
- **Are the 43 inferred relationships involving `Number()` (e.g. with `SetupRestaurant()` and `PublicBillPage()`) actually correct?**
  _`Number()` has 43 INFERRED edges - model-reasoned connections that need verification._
- **Are the 17 inferred relationships involving `publish()` (e.g. with `invalidateRestaurantMenuAndNotify()` and `.placeOrder()`) actually correct?**
  _`publish()` has 17 INFERRED edges - model-reasoned connections that need verification._
- **What connects `ProvisioningConflict` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.06 - nodes in this community are weakly interconnected._