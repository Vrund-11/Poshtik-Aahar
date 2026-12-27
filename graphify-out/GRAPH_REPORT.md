# Graph Report - foodmart  (2026-12-27)

## Corpus Check
- 270 files · ~206,351 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 1186 nodes · 1943 edges · 142 communities (109 shown, 33 thin omitted)
- Extraction: 89% EXTRACTED · 11% INFERRED · 0% AMBIGUOUS · INFERRED: 214 edges (avg confidence: 0.8)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `c2553cb3`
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
- [[_COMMUNITY_Community 56|Community 56]]
- [[_COMMUNITY_Community 57|Community 57]]
- [[_COMMUNITY_Community 58|Community 58]]
- [[_COMMUNITY_Community 59|Community 59]]
- [[_COMMUNITY_Community 60|Community 60]]
- [[_COMMUNITY_Community 61|Community 61]]
- [[_COMMUNITY_Community 62|Community 62]]
- [[_COMMUNITY_Community 65|Community 65]]
- [[_COMMUNITY_Community 66|Community 66]]
- [[_COMMUNITY_Community 67|Community 67]]
- [[_COMMUNITY_Community 68|Community 68]]
- [[_COMMUNITY_Community 69|Community 69]]
- [[_COMMUNITY_Community 70|Community 70]]
- [[_COMMUNITY_Community 71|Community 71]]
- [[_COMMUNITY_Community 77|Community 77]]
- [[_COMMUNITY_Community 78|Community 78]]

## God Nodes (most connected - your core abstractions)
1. `Number()` - 56 edges
2. `useAuth()` - 49 edges
3. `TableRepository` - 30 edges
4. `Button()` - 29 edges
5. `publish()` - 27 edges
6. `OrderRepository` - 24 edges
7. `signAccessToken()` - 23 edges
8. `Badge()` - 21 edges
9. `TableService` - 20 edges
10. `authMiddleware()` - 18 edges

## Surprising Connections (you probably didn't know these)
- `runGuest()` --calls--> `Number()`  [INFERRED]
  tests/e2e/full-showcase.spec.ts → apps/web/app/(pos)/owner/billing/page.tsx
- `handleSubmit()` --calls--> `setCookie()`  [INFERRED]
  apps/web/app/(marketing)/register/page.tsx → packages/shared/src/utils/cookies.ts
- `runReconnectSync()` --calls--> `refreshAuthSession()`  [INFERRED]
  apps/web/app/(pos)/layout.tsx → packages/shared/src/utils/api.ts
- `inventoryPayloadForItems()` --calls--> `Number()`  [INFERRED]
  backend/src/modules/inventory/inventory-operations.ts → apps/web/app/(pos)/owner/billing/page.tsx
- `generateRestaurantExportWorkbook()` --calls--> `Number()`  [INFERRED]
  backend/src/modules/owner/export.service.ts → apps/web/app/(pos)/owner/billing/page.tsx

## Communities (142 total, 33 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.05
Nodes (36): handleUpgrade(), loadStatus(), Number(), PublicBillPage(), resolveCustomerTier(), handleSaveConfig(), InventoryService, computeGstTotals() (+28 more)

### Community 1 - "Community 1"
Cohesion: 0.06
Nodes (58): DashboardShell(), onOnline(), HelpTour(), useRestaurantStream(), useTables(), cacheMenuOffline(), cacheTablesOffline(), cacheTaxOffline() (+50 more)

### Community 2 - "Community 2"
Cohesion: 0.06
Nodes (34): handleClaimPayment(), handleRequestPrintedBill(), loadBillData(), handlePlaceOrder(), QRLandingPage(), CartProvider(), useCart(), SessionProvider() (+26 more)

### Community 3 - "Community 3"
Cohesion: 0.05
Nodes (27): cycleNextPhoto(), handleClose(), handleDishPhotoChosen(), handleFileUpload(), reset(), retryKeyword(), updateItem(), createRedisClient() (+19 more)

### Community 4 - "Community 4"
Cohesion: 0.09
Nodes (30): BillingService, isMockPaymentsAllowed(), decryptSecret(), bindProviderOrder(), checkoutHash(), inspectProviderPayment(), matchProviderOrder(), merchantHash() (+22 more)

### Community 5 - "Community 5"
Cohesion: 0.05
Nodes (11): drainInventoryOperations(), enqueueInventoryOperation(), inventoryPayloadForItems(), processOne(), getIstDayRange(), getIstWindowStart(), OrderRepository, addTableSheet() (+3 more)

### Community 6 - "Community 6"
Cohesion: 0.08
Nodes (24): useKitchenOrders(), useUpdateOrderStatus(), async(), fetchKitchenOrders(), getElapsedMins(), getSlaClasses(), getTableLabel(), handleUpdateStatus() (+16 more)

### Community 7 - "Community 7"
Cohesion: 0.08
Nodes (24): DietaryDot(), DishPhoto(), async(), loadAttendance(), loadPayroll(), setStatus(), fetchDetails(), getUrgencyColor() (+16 more)

### Community 8 - "Community 8"
Cohesion: 0.07
Nodes (15): getBranch(), getCuisine(), getBranch(), getCuisine(), useLoyalty(), useOrderHistory(), useRestaurant(), useRestaurants() (+7 more)

### Community 10 - "Community 10"
Cohesion: 0.09
Nodes (9): copyPassword(), generatePassword(), handleSave(), fetchAnalytics(), useAuth(), handleRouteRedirect(), handleSubmit(), onSubmit() (+1 more)

### Community 11 - "Community 11"
Cohesion: 0.12
Nodes (9): Badge(), Button(), Card(), getItemImage(), handleReorderEverything(), handleSubmit(), handleSubmit(), SetupRestaurant() (+1 more)

### Community 13 - "Community 13"
Cohesion: 0.14
Nodes (10): RootLayout(), AuthProvider(), decodeJwt(), getCookie(), removeCookie(), setCookie(), getCookie(), removeCookie() (+2 more)

### Community 14 - "Community 14"
Cohesion: 0.16
Nodes (13): detectImageMimeType(), detectMenuMediaMimeType(), extractMenuFromImage(), extractMenuFromMedia(), MenuImportError, normalizeGeminiMenuPayload(), parseUniversalMenuInput(), resolveBatchMenuPhotos() (+5 more)

### Community 15 - "Community 15"
Cohesion: 0.17
Nodes (5): authMiddleware(), optionalAuthMiddleware(), getClientIp(), rateLimit(), rbacMiddleware()

### Community 16 - "Community 16"
Cohesion: 0.15
Nodes (8): invalidateRestaurantMenuAndNotify(), getPublicVapidKey(), deleteFromR2(), uploadToR2(), validateImageMagicBytes(), ensureTablesHaveShortCodes(), generateUniqueTableShortCode(), invalidateMenuCache()

### Community 17 - "Community 17"
Cohesion: 0.18
Nodes (6): signAccessToken(), main(), fixture(), stub(), req(), run()

### Community 18 - "Community 18"
Cohesion: 0.24
Nodes (11): addCuisine(), fetchBranches(), fetchFloors(), fetchRestaurant(), fetchTables(), handleAddBranch(), handleAddFloor(), handleAddTable() (+3 more)

### Community 19 - "Community 19"
Cohesion: 0.23
Nodes (8): clearAccessTokenCookie(), clearRefreshTokenCookie(), isProd(), setAccessTokenCookie(), setRefreshTokenCookie(), signRefreshToken(), verifyRefreshToken(), setCookie()

### Community 20 - "Community 20"
Cohesion: 0.21
Nodes (10): Check, Facts, Input, main(), place(), Readiness, route(), run() (+2 more)

### Community 21 - "Community 21"
Cohesion: 0.29
Nodes (7): useQueue(), fetchBranches(), fetchQueue(), getElapsedTimeMins(), handleAddGuest(), handleCallGuest(), handleSeatGuest()

### Community 22 - "Community 22"
Cohesion: 0.24
Nodes (5): fetchComplaints(), getSentimentEmoji(), getUrgencyColor(), handleResolve(), markResolved()

### Community 23 - "Community 23"
Cohesion: 0.24
Nodes (7): getOnboardingReadinessSingleQuery(), readinessFromFacts(), getOnboardingReadiness(), getOnboardingReadinessLegacy(), run(), check(), buildSetupChecks()

### Community 24 - "Community 24"
Cohesion: 0.25
Nodes (8): main(), get(), percentile(), ready(), sample(), usage(), main(), makeOrder()

### Community 26 - "Community 26"
Cohesion: 0.24
Nodes (3): fetchStaff(), handleAddStaff(), handleToggleStaffActive()

### Community 27 - "Community 27"
Cohesion: 0.33
Nodes (6): fetchBranches(), fetchReservations(), getDaysArray(), getStatusBadgeClass(), handleAddReservation(), handleUpdateStatus()

### Community 29 - "Community 29"
Cohesion: 0.28
Nodes (6): ProvisioningConflict, provisionRestaurant(), randomShortCode(), hashPassword(), main(), runTests()

### Community 30 - "Community 30"
Cohesion: 0.42
Nodes (6): AdminDashboard(), fetchDashboardData(), handleCreateRestaurant(), handleEditRestaurant(), handleOpenEditModal(), handleQuickToggle()

### Community 31 - "Community 31"
Cohesion: 0.5
Nodes (5): fetchRestaurants(), handleCreateRestaurant(), handleEditRestaurant(), handleOpenEditModal(), handleQuickToggle()

### Community 33 - "Community 33"
Cohesion: 0.36
Nodes (4): encryptSecret(), getAesKey(), req(), run()

### Community 34 - "Community 34"
Cohesion: 0.43
Nodes (6): handleCreateRestaurantSubmit(), handleForgotSubmit(), handleLoginSubmit(), handleResetSubmit(), handleResolveComplaintSubmit(), handleToggleStatus()

### Community 35 - "Community 35"
Cohesion: 0.36
Nodes (4): handleDecrement(), handleIncrement(), handleSaveAccount(), handleSaveDefaults()

### Community 36 - "Community 36"
Cohesion: 0.43
Nodes (5): formatTime(), handleCallServer(), handleCodeSelection(), handleRegenerate(), handleVerify()

### Community 37 - "Community 37"
Cohesion: 0.43
Nodes (3): fetchOrderDetails(), getStatusStep(), handleEvent()

### Community 38 - "Community 38"
Cohesion: 0.43
Nodes (4): async(), handleCreateOffer(), handlePublishCombo(), loadAll()

### Community 39 - "Community 39"
Cohesion: 0.38
Nodes (3): money(), send(), submit()

### Community 41 - "Community 41"
Cohesion: 0.48
Nodes (3): handleCloseSession(), handleReviewSubmit(), handleStarClick()

### Community 42 - "Community 42"
Cohesion: 0.52
Nodes (5): handleOtpChange(), handleOtpKeyDown(), handleOtpKeyPress(), handleScan(), handleSubmitOtp()

### Community 45 - "Community 45"
Cohesion: 0.47
Nodes (3): handleDecrement(), handleIncrement(), handleSave()

## Knowledge Gaps
- **3 isolated node(s):** `ProvisioningConflict`, `Input`, `Check`
  These have ≤1 connection - possible missing edges or undocumented components.
- **33 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Number()` connect `Community 0` to `Community 1`, `Community 2`, `Community 3`, `Community 4`, `Community 5`, `Community 7`, `Community 9`, `Community 10`, `Community 11`, `Community 14`, `Community 17`, `Community 18`, `Community 21`, `Community 24`, `Community 29`, `Community 33`, `Community 38`, `Community 39`, `Community 40`, `Community 46`?**
  _High betweenness centrality (0.376) - this node is a cross-community bridge._
- **Why does `useAuth()` connect `Community 10` to `Community 1`, `Community 2`, `Community 35`, `Community 6`, `Community 7`, `Community 8`, `Community 11`, `Community 43`, `Community 13`, `Community 46`, `Community 18`, `Community 21`, `Community 22`, `Community 25`, `Community 26`, `Community 27`?**
  _High betweenness centrality (0.186) - this node is a cross-community bridge._
- **Why does `Button()` connect `Community 11` to `Community 2`, `Community 35`, `Community 26`, `Community 3`, `Community 7`, `Community 8`, `Community 41`, `Community 10`, `Community 45`, `Community 18`, `Community 21`, `Community 22`, `Community 25`, `Community 58`, `Community 27`?**
  _High betweenness centrality (0.091) - this node is a cross-community bridge._
- **Are the 55 inferred relationships involving `Number()` (e.g. with `SetupRestaurant()` and `PublicBillPage()`) actually correct?**
  _`Number()` has 55 INFERRED edges - model-reasoned connections that need verification._
- **Are the 17 inferred relationships involving `publish()` (e.g. with `invalidateRestaurantMenuAndNotify()` and `.placeOrder()`) actually correct?**
  _`publish()` has 17 INFERRED edges - model-reasoned connections that need verification._
- **What connects `ProvisioningConflict`, `Input`, `Check` to the rest of the system?**
  _3 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.05 - nodes in this community are weakly interconnected._