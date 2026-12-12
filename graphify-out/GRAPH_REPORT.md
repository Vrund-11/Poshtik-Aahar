# Graph Report - foodmart  (2026-12-12)

## Corpus Check
- 207 files · ~155,062 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 990 nodes · 1607 edges · 115 communities (87 shown, 28 thin omitted)
- Extraction: 91% EXTRACTED · 9% INFERRED · 0% AMBIGUOUS · INFERRED: 152 edges (avg confidence: 0.8)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `8e0f4113`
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
- [[_COMMUNITY_Community 41|Community 41]]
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
- [[_COMMUNITY_Community 56|Community 56]]
- [[_COMMUNITY_Community 57|Community 57]]
- [[_COMMUNITY_Community 58|Community 58]]
- [[_COMMUNITY_Community 61|Community 61]]
- [[_COMMUNITY_Community 62|Community 62]]
- [[_COMMUNITY_Community 63|Community 63]]
- [[_COMMUNITY_Community 64|Community 64]]
- [[_COMMUNITY_Community 65|Community 65]]
- [[_COMMUNITY_Community 66|Community 66]]
- [[_COMMUNITY_Community 68|Community 68]]
- [[_COMMUNITY_Community 69|Community 69]]

## God Nodes (most connected - your core abstractions)
1. `useAuth()` - 49 edges
2. `Number()` - 42 edges
3. `TableRepository` - 30 edges
4. `Button()` - 28 edges
5. `publish()` - 27 edges
6. `OrderRepository` - 24 edges
7. `Badge()` - 20 edges
8. `TableService` - 20 edges
9. `authMiddleware()` - 16 edges
10. `printKotTicket()` - 14 edges

## Surprising Connections (you probably didn't know these)
- `sanitizeOrder()` --calls--> `Number()`  [INFERRED]
  backend/src/modules/takeaway/takeaway.controller.ts → apps/web/app/(pos)/owner/billing/page.tsx
- `runGuest()` --calls--> `Number()`  [INFERRED]
  tests/e2e/full-showcase.spec.ts → apps/web/app/(pos)/owner/billing/page.tsx
- `runReconnectSync()` --calls--> `refreshAuthSession()`  [INFERRED]
  apps/web/app/(pos)/layout.tsx → packages/shared/src/utils/api.ts
- `computeGstTotals()` --calls--> `Number()`  [INFERRED]
  backend/src/lib/invoice.ts → apps/web/app/(pos)/owner/billing/page.tsx
- `resolveServerItemPricing()` --calls--> `Number()`  [INFERRED]
  backend/src/lib/pricing.ts → apps/web/app/(pos)/owner/billing/page.tsx

## Communities (115 total, 28 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.06
Nodes (54): DashboardShell(), onOnline(), HelpTour(), useRestaurantStream(), useTables(), cacheMenuOffline(), cacheTablesOffline(), cacheTaxOffline() (+46 more)

### Community 1 - "Community 1"
Cohesion: 0.08
Nodes (24): RootLayout(), handlePlaceOrder(), QRLandingPage(), CartProvider(), useCart(), SessionProvider(), useSession(), useMenu() (+16 more)

### Community 2 - "Community 2"
Cohesion: 0.08
Nodes (24): useKitchenOrders(), useUpdateOrderStatus(), async(), fetchKitchenOrders(), getElapsedMins(), getSlaClasses(), getTableLabel(), handleUpdateStatus() (+16 more)

### Community 3 - "Community 3"
Cohesion: 0.07
Nodes (22): invalidateRestaurantMenuAndNotify(), clearAccessTokenCookie(), clearRefreshTokenCookie(), isProd(), setAccessTokenCookie(), setRefreshTokenCookie(), encryptSecret(), getAesKey() (+14 more)

### Community 4 - "Community 4"
Cohesion: 0.08
Nodes (24): DietaryDot(), DishPhoto(), async(), loadAttendance(), loadPayroll(), setStatus(), fetchDetails(), getUrgencyColor() (+16 more)

### Community 5 - "Community 5"
Cohesion: 0.08
Nodes (13): getBranch(), getCuisine(), getBranch(), getCuisine(), useLoyalty(), useOrderHistory(), useRestaurants(), LoyaltyPage() (+5 more)

### Community 6 - "Community 6"
Cohesion: 0.08
Nodes (6): getIstDayRange(), getIstWindowStart(), OrderRepository, addTableSheet(), generateRestaurantExportWorkbook(), tableSheet()

### Community 8 - "Community 8"
Cohesion: 0.11
Nodes (9): analyzeComplaint(), classifyComplaint(), verifyOrderAccessKey(), authMiddleware(), optionalAuthMiddleware(), getClientIp(), rateLimit(), rbacMiddleware() (+1 more)

### Community 9 - "Community 9"
Cohesion: 0.09
Nodes (14): cycleNextPhoto(), handleClose(), handleDishPhotoChosen(), handleFileUpload(), reset(), retryKeyword(), updateItem(), handleDishImageUpload() (+6 more)

### Community 10 - "Community 10"
Cohesion: 0.14
Nodes (12): handleClaimPayment(), handleRequestPrintedBill(), loadBillData(), useSessionOrders(), useTableStream(), fetchOrders(), getAggregatedStep(), getItemCardStyle() (+4 more)

### Community 11 - "Community 11"
Cohesion: 0.13
Nodes (8): Badge(), Button(), Card(), getItemImage(), handleReorderEverything(), handleSubmit(), fetchOwnerDashboard(), pollReservationStatus()

### Community 13 - "Community 13"
Cohesion: 0.11
Nodes (10): createRedisClient(), InMemoryTTLStore, isRedisReady(), verifyAccessToken(), addConnection(), deliverLocal(), removeConnection(), errorHandler() (+2 more)

### Community 14 - "Community 14"
Cohesion: 0.16
Nodes (10): Number(), PublicBillPage(), resolveCustomerTier(), handleSaveConfig(), completeOrderLoyaltyRewards(), evaluateCheckoutRewards(), generateUniqueRewardCode(), signLoyaltyToken() (+2 more)

### Community 15 - "Community 15"
Cohesion: 0.16
Nodes (9): AuthProvider(), decodeJwt(), getCookie(), removeCookie(), setCookie(), getCookie(), removeCookie(), request() (+1 more)

### Community 16 - "Community 16"
Cohesion: 0.16
Nodes (8): getPublicVapidKey(), sendPushToRestaurantStaff(), OrderService, sanitizeOrder(), hasPerm(), verifyBranchOwnership(), verifyStaffForRestaurant(), hasStaffPermission()

### Community 17 - "Community 17"
Cohesion: 0.16
Nodes (13): detectImageMimeType(), detectMenuMediaMimeType(), extractMenuFromImage(), extractMenuFromMedia(), MenuImportError, normalizeGeminiMenuPayload(), parseUniversalMenuInput(), resolveBatchMenuPhotos() (+5 more)

### Community 18 - "Community 18"
Cohesion: 0.23
Nodes (3): publish(), buildThreeCodes(), TableService

### Community 19 - "Community 19"
Cohesion: 0.15
Nodes (5): copyPassword(), generatePassword(), handleSave(), fetchAnalytics(), useAuth()

### Community 20 - "Community 20"
Cohesion: 0.24
Nodes (11): addCuisine(), fetchBranches(), fetchFloors(), fetchRestaurant(), fetchTables(), handleAddBranch(), handleAddFloor(), handleAddTable() (+3 more)

### Community 21 - "Community 21"
Cohesion: 0.33
Nodes (5): decryptSecret(), makeOrderAccessKey(), mapRazorpayMethodToPaymentMethod(), PaymentService, verifyRazorpayWebhookSignature()

### Community 22 - "Community 22"
Cohesion: 0.24
Nodes (5): fetchComplaints(), getSentimentEmoji(), getUrgencyColor(), handleResolve(), markResolved()

### Community 23 - "Community 23"
Cohesion: 0.29
Nodes (7): useQueue(), fetchBranches(), fetchQueue(), getElapsedTimeMins(), handleAddGuest(), handleCallGuest(), handleSeatGuest()

### Community 24 - "Community 24"
Cohesion: 0.24
Nodes (3): fetchStaff(), handleAddStaff(), handleToggleStaffActive()

### Community 25 - "Community 25"
Cohesion: 0.24
Nodes (3): handleRouteRedirect(), handleSubmit(), onSubmit()

### Community 27 - "Community 27"
Cohesion: 0.29
Nodes (5): computeGstTotals(), formatInvoiceNumber(), getIndianFiscalYearTag(), verifyLoyaltyToken(), resolveServerItemPricing()

### Community 28 - "Community 28"
Cohesion: 0.27
Nodes (6): getOnboardingReadinessSingleQuery(), readinessFromFacts(), getOnboardingReadiness(), getOnboardingReadinessLegacy(), run(), buildSetupChecks()

### Community 29 - "Community 29"
Cohesion: 0.33
Nodes (6): fetchBranches(), fetchReservations(), getDaysArray(), getStatusBadgeClass(), handleAddReservation(), handleUpdateStatus()

### Community 30 - "Community 30"
Cohesion: 0.42
Nodes (6): AdminDashboard(), fetchDashboardData(), handleCreateRestaurant(), handleEditRestaurant(), handleOpenEditModal(), handleQuickToggle()

### Community 33 - "Community 33"
Cohesion: 0.36
Nodes (4): handleDecrement(), handleIncrement(), handleSaveAccount(), handleSaveDefaults()

### Community 34 - "Community 34"
Cohesion: 0.5
Nodes (5): fetchRestaurants(), handleCreateRestaurant(), handleEditRestaurant(), handleOpenEditModal(), handleQuickToggle()

### Community 35 - "Community 35"
Cohesion: 0.32
Nodes (3): InventoryService, getNowIST(), isOfferActiveAt()

### Community 36 - "Community 36"
Cohesion: 0.39
Nodes (5): formatTime(), handleCallServer(), handleCodeSelection(), handleRegenerate(), handleVerify()

### Community 37 - "Community 37"
Cohesion: 0.43
Nodes (6): handleCreateRestaurantSubmit(), handleForgotSubmit(), handleLoginSubmit(), handleResetSubmit(), handleResolveComplaintSubmit(), handleToggleStatus()

### Community 38 - "Community 38"
Cohesion: 0.48
Nodes (3): handleCloseSession(), handleReviewSubmit(), handleStarClick()

### Community 39 - "Community 39"
Cohesion: 0.52
Nodes (5): handleOtpChange(), handleOtpKeyDown(), handleOtpKeyPress(), handleScan(), handleSubmitOtp()

### Community 40 - "Community 40"
Cohesion: 0.43
Nodes (3): fetchOrderDetails(), getStatusStep(), handleEvent()

### Community 43 - "Community 43"
Cohesion: 0.47
Nodes (3): handleDecrement(), handleIncrement(), handleSave()

### Community 44 - "Community 44"
Cohesion: 0.53
Nodes (4): async(), handleCreateOffer(), handlePublishCombo(), loadAll()

### Community 46 - "Community 46"
Cohesion: 0.5
Nodes (3): hashPassword(), main(), runTests()

## Knowledge Gaps
- **28 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Number()` connect `Community 14` to `Community 0`, `Community 1`, `Community 3`, `Community 4`, `Community 6`, `Community 7`, `Community 8`, `Community 11`, `Community 13`, `Community 16`, `Community 17`, `Community 18`, `Community 19`, `Community 20`, `Community 21`, `Community 23`, `Community 27`, `Community 35`, `Community 36`, `Community 41`, `Community 42`, `Community 44`, `Community 46`, `Community 66`?**
  _High betweenness centrality (0.315) - this node is a cross-community bridge._
- **Why does `useAuth()` connect `Community 19` to `Community 32`, `Community 33`, `Community 2`, `Community 0`, `Community 4`, `Community 5`, `Community 3`, `Community 1`, `Community 42`, `Community 11`, `Community 15`, `Community 20`, `Community 22`, `Community 23`, `Community 24`, `Community 25`, `Community 29`?**
  _High betweenness centrality (0.239) - this node is a cross-community bridge._
- **Why does `Button()` connect `Community 11` to `Community 32`, `Community 33`, `Community 1`, `Community 4`, `Community 5`, `Community 38`, `Community 9`, `Community 43`, `Community 19`, `Community 20`, `Community 53`, `Community 22`, `Community 23`, `Community 24`, `Community 29`?**
  _High betweenness centrality (0.109) - this node is a cross-community bridge._
- **Are the 41 inferred relationships involving `Number()` (e.g. with `PublicBillPage()` and `handleAddToCartClick()`) actually correct?**
  _`Number()` has 41 INFERRED edges - model-reasoned connections that need verification._
- **Are the 17 inferred relationships involving `publish()` (e.g. with `invalidateRestaurantMenuAndNotify()` and `.placeOrder()`) actually correct?**
  _`publish()` has 17 INFERRED edges - model-reasoned connections that need verification._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.06 - nodes in this community are weakly interconnected._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.08 - nodes in this community are weakly interconnected._