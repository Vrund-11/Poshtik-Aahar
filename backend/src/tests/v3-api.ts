import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { db } from '@foodmart/database';
import { encryptSecret } from '../lib/crypto';

const BASE = process.env.API_URL || 'http://127.0.0.1:5000/api/v1';

async function req(path: string, init: RequestInit = {}) {
  const res = await fetch(`${BASE}${path}`, init);
  const contentType = res.headers.get('content-type') || '';
  const body = contentType.includes('application/json') ? await res.json() : await res.arrayBuffer();
  return { status: res.status, body, headers: res.headers };
}

async function run() {
  if (process.env.ALLOW_SEEDED_DB_TESTS !== 'true' || process.env.NODE_ENV === 'production') {
    throw new Error('Integration tests mutate data; explicitly set ALLOW_SEEDED_DB_TESTS=true only with a disposable seeded database.');
  }
  console.log('Running V3 API integration checks...');

  // 1. Public health + pricing plans
  const health = await req('/health');
  assert.equal(health.status, 200);
  assert.equal((health.body as any).success, true);

  const plans = await req('/billing/plans');
  assert.equal(plans.status, 200);
  assert.ok(Array.isArray((plans.body as any).data));
  assert.ok((plans.body as any).data.some((p: any) => p.priceMonthlyInr === 499));

  // 2. Staff Owner login
  const login = await req('/auth/staff/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@pizzeria.com', password: 'password123' }),
  });
  assert.equal(login.status, 200);
  const ownerToken = (login.body as any).accessToken;
  const restaurantId = (login.body as any).user.restaurantId;
  assert.ok(ownerToken && restaurantId);

  const ownerHeaders = {
    Authorization: `Bearer ${ownerToken}`,
    'Content-Type': 'application/json',
  };

  const readiness = await req('/owner/onboarding/readiness', { headers: ownerHeaders });
  assert.equal(readiness.status, 200);
  const checklist = (readiness.body as any).data;
  assert.equal(checklist.checks.length, 8);
  assert.equal(checklist.remainingRequired, checklist.checks.filter((c: any) => c.state === 'required').length);
  assert.equal(checklist.configured, checklist.remainingRequired === 0);
  assert.equal((await req('/owner/onboarding/readiness')).status, 401);
  assert.equal(JSON.stringify(checklist).includes('razorpaySecretEnc'), false);

  // 3. Billing, Offers, CRM, Inventory, Forecast, HR endpoints
  const [billing, offers, crm, inv, forecast, payroll, xlsxRes] = await Promise.all([
    req('/billing/status', { headers: ownerHeaders }),
    req('/offers', { headers: ownerHeaders }),
    req('/crm/customers', { headers: ownerHeaders }),
    req('/inventory/materials', { headers: ownerHeaders }),
    req('/inventory/forecast', { headers: ownerHeaders }),
    req('/hr/payroll', { headers: ownerHeaders }),
    req('/owner/export', { headers: ownerHeaders }),
  ]);

  assert.equal(billing.status, 200);
  assert.equal(offers.status, 200);
  assert.equal(crm.status, 200);
  assert.equal(inv.status, 200);
  assert.equal(forecast.status, 200);
  assert.equal(payroll.status, 200);
  assert.equal(xlsxRes.status, 200);
  const bytes = new Uint8Array(xlsxRes.body as ArrayBuffer);
  // ZIP / XLSX starts with PK (0x50 0x4B)
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  const badExport = await req('/owner/export?from=2026-02-30', { headers: ownerHeaders });
  assert.equal(badExport.status, 400);
  const reversedExport = await req('/owner/export?from=2026-12-12&to=2026-12-11', { headers: ownerHeaders });
  assert.equal(reversedExport.status, 400);
  const datedReport = await req(`/sessions/restaurant/${restaurantId}/z-report?date=2026-12-11`, { headers: ownerHeaders });
  assert.equal(datedReport.status, 200);
  assert.equal((datedReport.body as any).data.date, '2026-12-11');

  // 4. Guest Zero-Login Initiate -> Order -> IDOR Security checks
  const qrTable = await db.table.findFirst({
    where: { floor: { branch: { restaurantId } }, isActive: true, status: 'AVAILABLE' },
  });
  assert.ok(qrTable, 'Seeded restaurant must have an available table');

  const initRes = await req('/sessions/initiate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      qrCode: qrTable.qrCode,
      guestName: 'Test Diner',
      guestPhone: '9876543210',
    }),
  });
  assert.equal(initRes.status, 200);
  const sessData = (initRes.body as any).data;
  const sessionId = sessData.session?.id || sessData.sessionId || sessData.id;
  const guestToken = sessData.guestToken || sessData.session?.guestToken;
  assert.ok(sessionId && guestToken);

  // If table was PENDING_VERIFICATION, verify using DB verifyCode (tests code path)
  const dbSess = await db.tableSession.findUnique({ where: { id: sessionId } });
  if (dbSess && dbSess.status === 'PENDING_VERIFICATION') {
    const verifyRes = await req('/sessions/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Guest-Token': guestToken },
      body: JSON.stringify({ sessionId, verifyCode: dbSess.verifyCode }),
    });
    assert.equal(verifyRes.status, 200);
  }

  // Security check: reading session WITHOUT guestToken must fail 401/403
  const idorCheck = await req(`/sessions/${sessionId}`);
  assert.ok(idorCheck.status === 401 || idorCheck.status === 403, `Expected 401/403, got ${idorCheck.status}`);

  // Place Round 1 order using X-Guest-Token + idempotency key
  const menuRes = await req(`/menus/${restaurantId}/menu`);
  assert.equal(menuRes.status, 200);
  const cats = Array.isArray((menuRes.body as any).data)
    ? (menuRes.body as any).data
    : (menuRes.body as any).data?.categories || [];
  const firstItem = cats.flatMap((c: any) => c.items || []).find((it: any) => it.isAvailable);
  assert.ok(firstItem, 'Menu must have an available item');
  const idemKey = `e2e_${Date.now()}`;

  const order1 = await req('/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Guest-Token': guestToken },
    body: JSON.stringify({
      sessionId,
      items: [{ menuItemId: firstItem.id, quantity: 1 }],
      guestName: 'Test Diner',
      guestPhone: '9876543210',
      clientIdempotencyKey: idemKey,
    }),
  });
  assert.equal(order1.status, 200);

  // Retry exact same idempotency key -> returns same order ID cleanly
  const order1Dup = await req('/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Guest-Token': guestToken },
    body: JSON.stringify({
      sessionId,
      items: [{ menuItemId: firstItem.id, quantity: 1 }],
      clientIdempotencyKey: idemKey,
    }),
  });
  assert.equal(order1Dup.status, 200);
  assert.equal((order1Dup.body as any).data.id, (order1.body as any).data.id);
  const forbiddenReplay = await req('/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, items: [{ menuItemId: firstItem.id, quantity: 1 }], clientIdempotencyKey: idemKey }),
  });
  assert.equal(forbiddenReplay.status, 403);
  const counterReplay = await req('/orders/counter', {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({ restaurantId, orderType: 'TAKEAWAY', items: [{ menuItemId: firstItem.id, quantity: 1 }], clientIdempotencyKey: idemKey }),
  });
  assert.equal(counterReplay.status, 403);

  // Settle bill with Cash + UPI split + confirm public WhatsApp /bill/:billToken without login
  const sessDetails = await req(`/sessions/${sessionId}`, {
    headers: { 'X-Guest-Token': guestToken },
  });
  const subtotal = Number((sessDetails.body as any).data.subtotal || firstItem.price);
  const grandTotal = Math.round(subtotal * 1.05);

  const settleRes = await req(`/sessions/${sessionId}/confirm-payment`, {
    method: 'POST',
    headers: ownerHeaders,
    body: JSON.stringify({
      discountAmount: 0,
      payments: [
        { method: 'CASH', amount: 10 },
        { method: 'UPI', amount: Math.max(0, grandTotal + 50) },
      ],
    }),
  });
  assert.equal(settleRes.status, 200);
  const billToken = (settleRes.body as any).data.billToken;
  assert.ok(billToken);

  const pubBill = await req(`/sessions/public/bill/${billToken}`);
  assert.equal(pubBill.status, 200);
  assert.ok((pubBill.body as any).data.invoiceNumber);

  // V4 API checks: Loyalty HMAC token, 1-tap dish rating via X-Bill-Token, zero-login takeaway + key gate, 4-quadrant analytics, role permissions, zero-login reservation
  const loyTok = (pubBill.body as any).data.loyaltyToken;
  assert.ok(loyTok, 'Settled bill with customer must emit signed loyaltyToken');
  const pubRewardsOk = await req(
    `/loyalty/public-rewards?restaurantId=${restaurantId}&loyaltyToken=${encodeURIComponent(loyTok)}`
  );
  assert.equal(pubRewardsOk.status, 200);
  assert.equal((pubRewardsOk.body as any).data.recognized, true);

  const pubRewardsTampered = await req(
    `/loyalty/public-rewards?restaurantId=${restaurantId}&loyaltyToken=${encodeURIComponent(loyTok + 'x')}`
  );
  assert.equal(pubRewardsTampered.status, 200);
  assert.equal((pubRewardsTampered.body as any).data.recognized, false);

  const order1Id = (order1.body as any).data.id;
  const rateRes = await req('/ratings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Bill-Token': billToken },
    body: JSON.stringify({
      restaurantId,
      menuItemId: firstItem.id,
      orderId: order1Id,
      sessionId,
      rating: 5,
    }),
  });
  assert.equal(rateRes.status, 200);
  const forbiddenRatings = await req(`/ratings/order/${order1Id}`);
  assert.equal(forbiddenRatings.status, 403);
  const forgedRating = await req('/ratings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ restaurantId, menuItemId: firstItem.id, orderId: order1Id, sessionId, rating: 1 }),
  });
  assert.equal(forgedRating.status, 403);
  const forgedComplaint = await req('/complaints', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ restaurantId, orderId: order1Id, rawText: 'Unverified feedback attempt', rating: 1 }),
  });
  assert.equal(forgedComplaint.status, 403);
  const verifiedComplaint = await req('/complaints', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Guest-Token': guestToken },
    body: JSON.stringify({ restaurantId, orderId: order1Id, rawText: 'Verified test feedback', rating: 5 }),
  });
  assert.equal(verifiedComplaint.status, 201);
  const orderRatingsRes = await req(`/ratings/order/${order1Id}`, { headers: { 'X-Bill-Token': billToken } });
  assert.equal(orderRatingsRes.status, 200);
  assert.ok((orderRatingsRes.body as any).data.some((r: any) => r.menuItemId === firstItem.id && r.rating === 5));

  const tkCreate = await req('/takeaway', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      restaurantId,
      guestName: 'V4 Takeaway Guest',
      guestPhone: '9876512345',
      items: [{ menuItemId: firstItem.id, quantity: 1 }],
    }),
  });
  assert.equal(tkCreate.status, 200);
  const tkId = (tkCreate.body as any).data.id;
  const tkKey = (tkCreate.body as any).data.orderAccessKey;
  assert.ok(tkId && tkKey);
  const tkNoKey = await req(`/takeaway/${tkId}`);
  assert.ok(tkNoKey.status === 401 || tkNoKey.status === 403);
  const tkWithKey = await req(`/takeaway/${tkId}?key=${encodeURIComponent(tkKey)}`);
  assert.equal(tkWithKey.status, 200);
  await req(`/takeaway/${tkId}/reject`, { method: 'PATCH', headers: ownerHeaders });

  const analyticsRes = await req('/owner/analytics', { headers: ownerHeaders });
  assert.equal(analyticsRes.status, 200);
  assert.ok((analyticsRes.body as any).data.channelShare);
  assert.ok((analyticsRes.body as any).data.quadrants?.stars);

  const rolePermRes = await req('/owner/role-permissions', {
    method: 'PUT',
    headers: ownerHeaders,
    body: JSON.stringify({ templateKey: 'FULL_TEAM' }),
  });
  assert.equal(rolePermRes.status, 200);

  const restPublic = await req(`/restaurants/${restaurantId}`);
  const firstBranchId = (restPublic.body as any).data?.branches?.[0]?.id;
  if (firstBranchId) {
    const resCreate = await req('/reservations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        branchId: firstBranchId,
        partySize: 2,
        date: '2026-12-25',
        timeSlot: '19:30',
        guestName: 'Res Guest',
        guestPhone: '9876543211',
      }),
    });
    assert.equal(resCreate.status, 200);
  }

  // Security check: non-staff hitting Z-Report must be rejected 401/403
  const custLogin = await req('/auth/customer/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'customer1@example.com', password: 'password123' }),
  });
  if (custLogin.status === 200) {
    const custToken = (custLogin.body as any).accessToken;
    const forbidZ = await req(`/sessions/restaurant/${restaurantId}/z-report`, {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(forbidZ.status, 403);
  }

  // Hardening checks: HttpOnly cookie auth + SSE ticket + revoked refresh rejection + double-settle idempotency
  const cookieHeader = (login.headers.get('set-cookie') || '')
    .split(/,(?=\s*[a-zA-Z0-9_-]+=)/)
    .map((part) => part.split(';')[0].trim())
    .filter(Boolean)
    .join('; ');
  assert.ok(cookieHeader.includes('staff_token='), 'Staff login must set HttpOnly staff_token cookie');
  assert.ok(cookieHeader.includes('staffRefreshToken='), 'Staff login must set HttpOnly staffRefreshToken cookie');

  // Verify /auth/staff/me works via HttpOnly cookie alone (no Authorization header)
  const meViaCookie = await req('/auth/staff/me', {
    headers: { Cookie: cookieHeader },
  });
  assert.equal(meViaCookie.status, 200);

  // Verify single-use SSE ticket minting via cookie
  const ticketRes = await req('/auth/sse-ticket', {
    method: 'POST',
    headers: { Cookie: cookieHeader },
  });
  assert.equal(ticketRes.status, 200);
  assert.ok((ticketRes.body as any).data?.ticket);

  // Revoke session in DB and confirm /auth/staff/refresh rejects with 401 (no JWT-only bypass)
  const refreshMatch = cookieHeader.match(/staffRefreshToken=([^;]+)/);
  if (refreshMatch?.[1]) {
    const rawRefresh = decodeURIComponent(refreshMatch[1]);
    await db.staffSession.deleteMany({ where: { refreshToken: rawRefresh } });
    const revokedRes = await req('/auth/staff/refresh', {
      method: 'POST',
      headers: { Cookie: `staffRefreshToken=${encodeURIComponent(rawRefresh)}` },
    });
    assert.equal(revokedRes.status, 401, 'Revoked staff refresh token MUST return 401');
  }

  // Verify restaurant without own Razorpay keys rejects platform-funded guest checkout when mock disabled
  const restKeys = await db.restaurant.findUnique({
    where: { id: restaurantId },
    select: { razorpayKeyId: true, razorpaySecretEnc: true },
  });
  if (!restKeys?.razorpayKeyId && process.env.ALLOW_MOCK_PAYMENTS !== 'true') {
    const noKeysRzp = await req('/payments/razorpay/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        restaurantId,
        guestName: 'No Keys Diner',
        guestPhone: '9876543219',
        items: [{ menuItemId: firstItem.id, quantity: 1 }],
      }),
    });
    assert.equal(noKeysRzp.status, 400, 'Restaurant without own Razorpay keys must not fall back to platform keys');
  }

  // Verify tampered webhook signature is rejected 400
  const badWebhook = await req(`/payments/razorpay/webhook/${restaurantId}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-razorpay-signature': 'deadbeef',
    },
    body: JSON.stringify({ event: 'payment.captured', payload: {} }),
  });
  assert.equal(badWebhook.status, 400);

  // ───────────────────────────────────────────────────────────────────────────
  // Concurrency Test 1: Simultaneous Razorpay /verify-client + /webhook/:restId
  // Must confirm order ONCE, increment kotSeq & invoiceSeq by EXACTLY +1, and
  // reject tampered webhook amounts before confirmation.
  // ───────────────────────────────────────────────────────────────────────────
  const origRzp = await db.restaurant.findUniqueOrThrow({
    where: { id: restaurantId },
    select: {
      razorpayKeyId: true,
      razorpaySecretEnc: true,
      razorpayWebhookSecretEnc: true,
      kotSeq: true,
      invoiceSeq: true,
    },
  });
  const testKeyId = 'rzp_test_concurrency_key';
  const testKeySecret = 'rzp_test_concurrency_secret_12345';
  const testWebhookSecret = 'whsec_test_concurrency_secret_67890';
  const raceGatewayOrderId = `order_race_${Date.now()}`;
  const racePaymentId = `pay_race_${Date.now()}`;
  let raceOrderId = '';

  try {
    await db.restaurant.update({
      where: { id: restaurantId },
      data: {
        razorpayKeyId: testKeyId,
        razorpaySecretEnc: encryptSecret(testKeySecret),
        razorpayWebhookSecretEnc: encryptSecret(testWebhookSecret),
      },
    });

    const raceOrder = await db.order.create({
      data: {
        restaurantId,
        type: 'TAKEAWAY',
        source: 'TAKEAWAY_ONLINE',
        status: 'RECEIVED',
        paymentStatus: 'PENDING',
        gatewayOrderId: raceGatewayOrderId,
        orderedByName: 'Race Test Diner',
        subtotal: 200,
        taxAmount: 10,
        cgstAmount: 5,
        sgstAmount: 5,
        totalAmount: 210,
        items: {
          create: [
            {
              menuItemId: firstItem.id,
              name: firstItem.name,
              quantity: 1,
              unitPrice: 200,
              totalPrice: 200,
            },
          ],
        },
      },
    });
    raceOrderId = raceOrder.id;

    // 1a. Tampered webhook amount (₹200 instead of ₹210) MUST return 400 & leave order PENDING
    const tamperedPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: racePaymentId,
            order_id: raceGatewayOrderId,
            amount: 20000,
            currency: 'INR',
            method: 'card',
          },
        },
      },
    });
    const tamperedSig = crypto
      .createHmac('sha256', testWebhookSecret)
      .update(tamperedPayload)
      .digest('hex');
    const tamperedRes = await req(`/payments/razorpay/webhook/${restaurantId}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-razorpay-signature': tamperedSig,
      },
      body: tamperedPayload,
    });
    assert.equal(tamperedRes.status, 400, 'Tampered webhook amount MUST be rejected with 400');
    const stillPending = await db.order.findUniqueOrThrow({ where: { id: raceOrderId } });
    assert.equal(stillPending.paymentStatus, 'PENDING');

    // 1b. Simultaneous valid /verify-client + /webhook/:restaurantId race
    const seqBeforeRace = await db.restaurant.findUniqueOrThrow({
      where: { id: restaurantId },
      select: { kotSeq: true, invoiceSeq: true },
    });

    const validClientSig = crypto
      .createHmac('sha256', testKeySecret)
      .update(`${raceGatewayOrderId}|${racePaymentId}`)
      .digest('hex');

    const validWebhookPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: racePaymentId,
            order_id: raceGatewayOrderId,
            amount: 21000,
            currency: 'INR',
            method: 'card',
          },
        },
      },
    });
    const validWebhookSig = crypto
      .createHmac('sha256', testWebhookSecret)
      .update(validWebhookPayload)
      .digest('hex');

    const [verifyRaceRes, webhookRaceRes] = await Promise.all([
      req('/payments/razorpay/verify-client', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          razorpayOrderId: raceGatewayOrderId,
          razorpayPaymentId: racePaymentId,
          razorpaySignature: validClientSig,
        }),
      }),
      req(`/payments/razorpay/webhook/${restaurantId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-razorpay-signature': validWebhookSig,
        },
        body: validWebhookPayload,
      }),
    ]);

    assert.equal(verifyRaceRes.status, 200, `verify-client failed: ${JSON.stringify(verifyRaceRes.body)}`);
    assert.equal(webhookRaceRes.status, 200, `webhook failed: ${JSON.stringify(webhookRaceRes.body)}`);

    const seqAfterRace = await db.restaurant.findUniqueOrThrow({
      where: { id: restaurantId },
      select: { kotSeq: true, invoiceSeq: true },
    });
    assert.equal(
      seqAfterRace.kotSeq,
      seqBeforeRace.kotSeq + 1,
      `kotSeq must increment by exactly 1 during verify+webhook race (before=${seqBeforeRace.kotSeq}, after=${seqAfterRace.kotSeq})`
    );
    assert.equal(
      seqAfterRace.invoiceSeq,
      seqBeforeRace.invoiceSeq + 1,
      `invoiceSeq must increment by exactly 1 during verify+webhook race (before=${seqBeforeRace.invoiceSeq}, after=${seqAfterRace.invoiceSeq})`
    );
  } finally {
    if (raceOrderId) {
      await db.payment.deleteMany({ where: { orderId: raceOrderId } }).catch(() => {});
      await db.orderItem.deleteMany({ where: { orderId: raceOrderId } }).catch(() => {});
      await db.order.deleteMany({ where: { id: raceOrderId } }).catch(() => {});
    }
    await db.restaurant.update({
      where: { id: restaurantId },
      data: {
        razorpayKeyId: origRzp.razorpayKeyId,
        razorpaySecretEnc: origRzp.razorpaySecretEnc,
        razorpayWebhookSecretEnc: origRzp.razorpayWebhookSecretEnc,
      },
    });
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Concurrency Test 2: Simultaneous Cashier Double-Click on confirm-payment
  // Must increment invoiceSeq by EXACTLY +1 even without shared idempotencyKey.
  // ───────────────────────────────────────────────────────────────────────────
  const freeTable2 = await db.table.findFirst({
    where: { floor: { branch: { restaurantId } }, isActive: true, status: 'AVAILABLE' },
  });
  if (freeTable2) {
    const init2 = await req('/sessions/initiate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        qrCode: freeTable2.qrCode,
        guestName: 'Double Settle Guest',
        guestPhone: '9876500001',
      }),
    });
    assert.equal(init2.status, 200);
    const s2Id = (init2.body as any).data.session?.id || (init2.body as any).data.id;
    const s2Tok = (init2.body as any).data.guestToken || (init2.body as any).data.session?.guestToken;
    const s2Db = await db.tableSession.findUnique({ where: { id: s2Id } });
    if (s2Db && s2Db.status === 'PENDING_VERIFICATION') {
      await req('/sessions/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Guest-Token': s2Tok },
        body: JSON.stringify({ sessionId: s2Id, verifyCode: s2Db.verifyCode }),
      });
    }
    await req('/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Guest-Token': s2Tok },
      body: JSON.stringify({
        sessionId: s2Id,
        items: [{ menuItemId: firstItem.id, quantity: 1 }],
      }),
    });

    const seqBeforeSettle = await db.restaurant.findUniqueOrThrow({
      where: { id: restaurantId },
      select: { invoiceSeq: true },
    });
    const settleBody = JSON.stringify({
      discountAmount: 0,
      payments: [{ method: 'CASH', amount: 5000 }],
    });
    const [sClick1, sClick2] = await Promise.all([
      req(`/sessions/${s2Id}/confirm-payment`, {
        method: 'POST',
        headers: ownerHeaders,
        body: settleBody,
      }),
      req(`/sessions/${s2Id}/confirm-payment`, {
        method: 'POST',
        headers: ownerHeaders,
        body: settleBody,
      }),
    ]);
    assert.ok(sClick1.status === 200 || sClick2.status === 200, 'At least one double-click settle must succeed');
    const seqAfterSettle = await db.restaurant.findUniqueOrThrow({
      where: { id: restaurantId },
      select: { invoiceSeq: true },
    });
    assert.equal(
      seqAfterSettle.invoiceSeq,
      seqBeforeSettle.invoiceSeq + 1,
      `invoiceSeq must increment by exactly 1 on simultaneous double-settle (before=${seqBeforeSettle.invoiceSeq}, after=${seqAfterSettle.invoiceSeq})`
    );
  }

  // ───────────────────────────────────────────────────────────────────────────
  // Tenant Isolation Check: Restaurant A owner blocked (403) from Restaurant B
  // ───────────────────────────────────────────────────────────────────────────
  const tempRest = await db.restaurant.create({
    data: {
      name: `Tenant Isolation Probe ${Date.now()}`,
      plan: 'BASIC',
      status: 'ACTIVE',
      planExpiresAt: new Date(Date.now() + 86400000),
    },
  });
  try {
    const crossTenantRes = await req(`/sessions/restaurant/${tempRest.id}/z-report`, {
      headers: ownerHeaders,
    });
    assert.equal(crossTenantRes.status, 403, 'Cross-tenant Z-report read MUST return 403');
  } finally {
    await db.restaurant.delete({ where: { id: tempRest.id } }).catch(() => {});
  }

  console.log('ALL_V3_API_INTEGRATION_CHECKS_PASSED');
  await db.$disconnect();
}

run().catch(async (err) => {
  console.error(err);
  await db.$disconnect();
  process.exit(1);
});
