import { test } from 'node:test';
import { buildSetupChecks, OUTLET_PRESETS, onboardingSetupSchema } from '@foodmart/shared';

test('V2 presets are consistent and never enable prepaid by default', () => {
  for (const [placeType, preset] of Object.entries(OUTLET_PRESETS)) {
    assert.equal(onboardingSetupSchema.safeParse({ ...preset, placeType, gstPercent: 0 }).success, true);
    assert.equal(preset.securityMode, 'VERIFY_CODE');
  }
  const cloud = OUTLET_PRESETS.TAKEAWAY_CLOUD;
  assert.equal(cloud.allowDineIn, false);
  assert.equal(cloud.allowReservations, false);
  assert.equal(onboardingSetupSchema.safeParse({ ...cloud, placeType: 'TAKEAWAY_CLOUD', allowReservations: true, gstPercent: 0 }).success, false);
  assert.equal(onboardingSetupSchema.safeParse({ ...cloud, placeType: 'TAKEAWAY_CLOUD', allowTakeaway: false, gstPercent: 0 }).success, false);
});

test('V2 setup checklist distinguishes optional gateway from required prepaid configuration', () => {
  const facts = { defaultsSaved: true, activeBranches: 1, availableMenuItems: 10, activeTables: 0, activeStaff: 1, taxConfigured: true, allowDineIn: false, allowTakeaway: true, allowReservations: false, qrOrderingPaused: false, prepaidRequired: false, gatewayConfigured: false };
  const checks = buildSetupChecks(facts);
  assert.equal(checks.find(c => c.id === 'tables')?.state, 'optional');
  assert.equal(checks.find(c => c.id === 'gateway')?.state, 'optional');
  assert.equal(checks.every(c => c.state !== 'required'), true);
  assert.equal(buildSetupChecks({ ...facts, prepaidRequired: true }).find(c => c.id === 'gateway')?.state, 'required');
  assert.equal(buildSetupChecks({ ...facts, availableMenuItems: 0 }).find(c => c.id === 'menu')?.state, 'required');
});
import assert from 'node:assert/strict';
import {
  hasStaffPermission,
  DEFAULT_ROLE_PERMISSIONS,
  buildNamedDishAvatarUri,
  isValidSafeImageUrl,
} from '@foodmart/shared';
import { getIndianFiscalYearTag, formatInvoiceNumber, computeGstTotals } from '../lib/invoice';
import { evaluateActiveOffers, getNowIST } from '../lib/offerEngine';
import { encryptSecret, decryptSecret } from '../lib/crypto';
import { resolveServerItemPricing } from '../lib/pricing';
import { getIstDayRange } from '../lib/dateIst';
import { makeOrderAccessKey, verifyOrderAccessKey } from '../lib/orderAccess';
import { signLoyaltyToken, verifyLoyaltyToken } from '../lib/loyaltyEngine';
import { resolveCustomerTier } from '../modules/crm/crm.controller';
import { BillingService } from '../modules/billing/billing.service';
import {
  mapRazorpayMethodToPaymentMethod,
  verifyRazorpayWebhookSignature,
} from '../modules/payment/payment.service';
import { isMockPaymentsAllowed } from '../config/env';
import crypto from 'crypto';
import { classifyComplaint } from '../jobs/analyzeComplaint';
import { extractMenuFromMedia } from '../modules/owner/menuImport.service';

test('local complaint triage uses rating and leaves unrated feedback for review', () => {
  assert.deepEqual(classifyComplaint(1), { sentiment: 'NEGATIVE', urgency: 'HIGH' });
  assert.deepEqual(classifyComplaint(5), { sentiment: 'POSITIVE', urgency: 'LOW' });
  assert.equal(classifyComplaint(null), null);
  assert.equal(classifyComplaint(9), null);
});

test('direct AI menu extraction is disabled even for valid media', async () => {
  await assert.rejects(extractMenuFromMedia(Buffer.from('test')), /Direct AI scanning is disabled/);
});
import {
  detectImageMimeType,
  detectMenuMediaMimeType,
  normalizeGeminiMenuPayload,
  parseUniversalMenuInput,
} from '../modules/owner/menuImport.service';

test('IST report dates reject invalid dates and fiscal year rolls over at Indian midnight', () => {
  assert.throws(() => getIstDayRange('2026-02-30'), RangeError);
  assert.throws(() => getIstDayRange('bad-date'), RangeError);
  assert.equal(getIstDayRange('2026-04-01').startDate.toISOString(), '2026-03-31T18:30:00.000Z');
  assert.equal(getIndianFiscalYearTag(new Date('2026-03-31T18:29:59Z')), '2526');
  assert.equal(getIndianFiscalYearTag(new Date('2026-03-31T18:30:00Z')), '2627');
});

test('formatInvoiceNumber formats fiscal year prefix cleanly', () => {
  const fy = getIndianFiscalYearTag(new Date('2026-05-10T10:00:00.000Z'));
  const inv = formatInvoiceNumber('INV', 42, new Date('2026-05-10T10:00:00.000Z'));
  assert.ok(inv.includes(fy));
  assert.ok(inv.endsWith('0042'));
});

test('computeGstTotals calculates discount, service charge, cgst/sgst, and roundoff accurately', () => {
  const totals = computeGstTotals(
    500,
    { cgstPercent: 2.5, sgstPercent: 2.5, serviceChargePercent: 0, isActive: true },
    50
  );
  assert.equal(totals.discountAmount, 50);
  assert.equal(totals.cgstAmount, 11.25);
  assert.equal(totals.sgstAmount, 11.25);
  assert.equal(totals.taxAmount, 22.5);
  assert.equal(totals.grandTotal, 473);
});

test('evaluateActiveOffers picks maximum discount within active IST window', () => {
  const now = new Date('2026-06-15T10:30:00.000Z'); // 16:00 IST
  const { hhmm } = getNowIST(now);
  assert.equal(hhmm, '16:00');

  const res = evaluateActiveOffers(
    [
      {
        id: 'off1',
        title: 'Happy Hour 10%',
        discountType: 'PERCENT',
        discountValue: 10,
        minOrderAmt: 100,
        daysOfWeek: [],
        startTime: '15:00',
        endTime: '18:00',
        isActive: true,
      },
      {
        id: 'off2',
        title: 'Flat ₹20',
        discountType: 'FLAT',
        discountValue: 20,
        minOrderAmt: 100,
        daysOfWeek: [],
        isActive: true,
      },
    ],
    [{ menuItemId: 'm1', totalPrice: 400 }],
    400,
    now
  );

  assert.equal(res.bestOffer?.id, 'off1');
  assert.equal(res.discountAmount, 40);
  assert.equal(res.globalBanners.length, 2);
});

test('resolveCustomerTier assigns Silver/Gold/Platinum accurately', () => {
  const cfg = {
    isActive: true,
    silverMinVisits: 5,
    silverDiscount: 5,
    goldMinVisits: 15,
    goldDiscount: 10,
    platMinVisits: 30,
    platDiscount: 15,
  };
  assert.equal(resolveCustomerTier(2, cfg).tier, null);
  assert.equal(resolveCustomerTier(5, cfg).tier, 'SILVER');
  assert.equal(resolveCustomerTier(16, cfg).tier, 'GOLD');
  assert.equal(resolveCustomerTier(35, cfg).discountPercent, 15);
});

test('encryptSecret and decryptSecret round-trip cleanly with AES-256-GCM', () => {
  const secret = 'rzp_live_secret_test_value_9988';
  const enc = encryptSecret(secret);
  assert.notEqual(enc, secret);
  assert.equal(decryptSecret(enc), secret);
});

test('BillingService.resolveEffectivePlan gracefully downgrades expired trials to BASIC', () => {
  const future = new Date(Date.now() + 86400000);
  const past = new Date(Date.now() - 86400000);
  assert.equal(BillingService.resolveEffectivePlan({ plan: 'TRIAL', status: 'TRIAL', planExpiresAt: future }), 'GROWTH');
  assert.equal(BillingService.resolveEffectivePlan({ plan: 'TRIAL', status: 'TRIAL', planExpiresAt: past }), 'BASIC');
  assert.equal(BillingService.resolveEffectivePlan({ plan: 'GROWTH', status: 'ACTIVE', planExpiresAt: future }), 'GROWTH');
});

test('detectImageMimeType enforces magic bytes for PNG, JPEG, WebP and rejects invalid buffers', () => {
  assert.equal(detectImageMimeType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])), 'image/png');
  assert.equal(detectImageMimeType(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg');
  assert.equal(detectImageMimeType(Buffer.from('RIFF1234WEBP', 'ascii')), 'image/webp');
  assert.equal(detectImageMimeType(Buffer.from('<html>not-an-image</html>')), null);
});

test('normalizeGeminiMenuPayload filters invalid rows and clamps spiceLevel cleanly', () => {
  const categories = normalizeGeminiMenuPayload({
    categories: [
      {
        name: '  Starters ',
        items: [
          { name: 'Paneer Tikka', nameHi: 'पनीर टिक्का', price: '260', isVeg: true, spiceLevel: 5 },
          { name: '   ', price: 100 },
          { name: 'Free Water', price: 0 },
        ],
      },
      { name: 'Empty Cat', items: [] },
    ],
  });
  assert.equal(categories.length, 1);
  assert.equal(categories[0].name, 'Starters');
  assert.equal(categories[0].items.length, 1);
  assert.equal(categories[0].items[0].spiceLevel, 3);
  assert.equal(categories[0].items[0].price, 260);
});

test('resolveServerItemPricing rejects client price tampering and resolves valid modifiers', () => {
  const dbItem = {
    price: 180,
    modifiers: JSON.stringify([
      {
        name: 'Add-ons',
        options: [
          { name: 'Extra Cheese', price: 40 },
          { name: 'Butter', price: 25 },
        ],
      },
    ]),
  };
  const { unitPrice, normalizedModifiers } = resolveServerItemPricing(dbItem, [
    { name: 'Extra Cheese', price: 1 },
  ]);
  assert.equal(unitPrice, 220);
  assert.equal(normalizedModifiers.length, 1);
  assert.equal(normalizedModifiers[0].price, 40);
});

test('modifier pricing respects groups, legacy carts, and ambiguity', () => {
  const item = { price: 100, modifiers: [
    { name: 'Sauce', options: [{ name: 'Mild', price: 5 }, { name: 'Hot', price: 10 }] },
    { name: 'Size', options: [{ name: 'Mild', price: 20 }] },
  ] };
  const result = resolveServerItemPricing(item, [
    { groupName: 'Sauce', name: 'Mild, Hot', price: 0 },
    { group: 'Size', name: 'Mild', price: 0 },
  ]);
  assert.equal(result.unitPrice, 135);
  assert.equal(result.normalizedModifiers.length, 3);
  assert.throws(() => resolveServerItemPricing(item, [{ name: 'Mild' }]), /ambiguous/);
  assert.throws(() => resolveServerItemPricing(item, [{ group: 'Size', name: 'Hot' }]), /unavailable/);
  assert.throws(() => resolveServerItemPricing(item, [{ name: 'Unknown' }]), /unavailable/);
  const commaName = { price: 0, modifiers: [{ name: 'Choice', options: [
    { name: 'A, B', price: 9 }, { name: 'A', price: 2 }, { name: 'B', price: 3 },
  ] }] };
  assert.throws(() => resolveServerItemPricing(commaName, [{ groupName: 'Choice', name: 'A, B' }]), /ambiguous/);
});

test('modifier pricing enforces explicitly configured positive maximums', () => {
  const item = { price: 100, modifiers: [
    { name: 'Sauce', maxSelections: 1, options: [{ name: 'Mild', price: 5 }, { name: 'Hot', price: 10 }] },
    { name: 'Extras', options: [{ name: 'A', price: 1 }, { name: 'B', price: 2 }] },
  ] };
  const option = (group: string, name: string) => ({ group, name, price: 0 });
  assert.equal(resolveServerItemPricing(item, [option('Sauce', 'Mild'), option('Sauce', 'Mild')]).unitPrice, 105);
  assert.equal(resolveServerItemPricing(item, [option('Extras', 'A'), option('Extras', 'B')]).unitPrice, 103);
  assert.throws(() => resolveServerItemPricing(item, [option('Sauce', 'Mild'), option('Sauce', 'Hot')]), /no more than 1/);
  assert.throws(() => resolveServerItemPricing(item, [{ groupName: 'Sauce', name: 'Mild, Hot' }]), /no more than 1/);
});

test('modifier pricing rejects invalid menu prices rather than returning an invalid total', () => {
  assert.throws(() => resolveServerItemPricing({ price: -1 }, []), /price is invalid/);
  assert.throws(() => resolveServerItemPricing({ price: 100, modifiers: '{broken' }, []), /configuration is invalid/);
  assert.throws(() => resolveServerItemPricing({ price: 100, modifiers: '{}' }, []), /configuration is invalid/);
  assert.throws(() => resolveServerItemPricing({ price: 100, modifiers: [
    { name: 'Sauce', options: [{ name: 'Hot', price: 'invalid' }] },
  ] }, [{ group: 'Sauce', name: 'Hot' }]), /Modifier price is invalid/);
  assert.throws(() => resolveServerItemPricing({ price: 100, modifiers: [
    { name: 'Extra', price: -3 },
  ] }, [{ name: 'Extra' }]), /Modifier price is invalid/);
  assert.equal(resolveServerItemPricing({ price: 100, modifiers: [{ name: 'Free', price: 0 }] }, [{ name: 'Free' }]).unitPrice, 100);
});

test('modifier pricing enforces group minimum and preserves legacy flat options', () => {
  const item = { price: 100, modifiers: [
    { name: 'Sauce', required: true, minSelections: 0, options: [{ name: 'Mild', price: 5 }] },
    { name: 'Extras', minSelections: 2, options: [{ name: 'A', price: 1 }, { name: 'B', price: 2 }] },
    { name: 'Flat legacy', price: 3 },
  ] };
  assert.throws(() => resolveServerItemPricing(item, []), /at least 1.*Sauce/);
  assert.throws(() => resolveServerItemPricing(item, [{ group: 'Sauce', name: 'Mild' }]), /at least 2.*Extras/);
  assert.equal(resolveServerItemPricing(item, [{ group: 'Sauce', name: 'Mild' }, { group: 'Extras', name: 'A' }, { group: 'Extras', name: 'B' }]).unitPrice, 108);
  assert.equal(resolveServerItemPricing({ price: 100, modifiers: [{ name: 'Flat', price: 3 }] }, []).unitPrice, 100);
});

test('modifier configuration rejects malformed groups and duplicate names', () => {
  const group = { name: 'Sauce', options: [{ name: 'Mild', price: 0 }] };
  for (const modifiers of [
    [group, { ...group, name: ' sauce ' }],
    [{ ...group, options: [{ name: 'Mild' }, { name: ' mild ' }] }],
    [{ ...group, required: 'true' }],
    [{ ...group, minSelections: -1 }],
    [{ ...group, maxSelections: 0 }],
    [{ ...group, minSelections: 2 }],
    [{ ...group, options: 'invalid' }],
  ]) assert.throws(() => resolveServerItemPricing({ price: 100, modifiers }, []), /configuration is invalid/);
  assert.equal(resolveServerItemPricing({ price: 100, modifiers: [{ name: 'Legacy', price: 2 }] }, []).unitPrice, 100);
});

test('getIstDayRange produces accurate IST-to-UTC 24h day bounds', () => {
  const { startDate, endDate, dateKey } = getIstDayRange('2026-12-09');
  assert.equal(dateKey, '2026-12-09');
  assert.equal(startDate.toISOString(), '2026-12-08T18:30:00.000Z');
  assert.equal(endDate.toISOString(), '2026-12-09T18:29:59.999Z');
});

test('hasStaffPermission honors OWNER override, role defaults, restaurant matrix, and staff override', () => {
  assert.equal(hasStaffPermission('OWNER', 'VOID_KOT'), true);
  assert.equal(hasStaffPermission('WAITER', 'FLOOR', DEFAULT_ROLE_PERMISSIONS), true);
  assert.equal(hasStaffPermission('WAITER', 'SETTLE', DEFAULT_ROLE_PERMISSIONS), false);
  const customMatrix = { WAITER: { TAKEAWAY: true } };
  assert.equal(hasStaffPermission('WAITER', 'TAKEAWAY', customMatrix), true);
  assert.equal(hasStaffPermission('WAITER', 'TAKEAWAY', customMatrix, { TAKEAWAY: false }), false);
});

test('dishAvatar & safeImageUrl allow safe URLs, avatar:named SVG data URIs, and block XSS schemes', () => {
  assert.equal(isValidSafeImageUrl('https://upload.wikimedia.org/sample.jpg'), true);
  assert.equal(isValidSafeImageUrl('/api/v1/uploads/menu/photo.webp'), true);
  assert.equal(isValidSafeImageUrl('avatar:named'), true);
  assert.equal(isValidSafeImageUrl('javascript:alert(1)'), false);
  const svgUri = buildNamedDishAvatarUri('Surti Locho', true);
  assert.ok(svgUri.startsWith('data:image/svg+xml;utf8,'));
});

test('parseUniversalMenuInput parses fenced AI JSON + CSV lines with EGG dietaryType', () => {
  const fencedJson = '```json\n[{"name":"Breakfast","items":[{"name":"Surti Locho","price":120,"dietaryType":"VEG"}]}]\n```';
  const jsonCats = parseUniversalMenuInput(fencedJson);
  assert.equal(jsonCats[0].name, 'Breakfast');
  assert.equal(jsonCats[0].items[0].name, 'Surti Locho');

  const csv = 'Eggs,Half Fry Masala,90,EGG,Spicy double egg\nMains,Paneer Butter,240,VEG,Rich gravy';
  const csvCats = parseUniversalMenuInput(csv);
  assert.equal(csvCats.length, 2);
  assert.equal(csvCats[0].items[0].dietaryType, 'EGG');
  assert.equal(csvCats[0].items[0].isVeg, false);
});

test('detectMenuMediaMimeType accepts PDF magic bytes alongside images', () => {
  assert.equal(detectMenuMediaMimeType(Buffer.from('%PDF-1.7\n')), 'application/pdf');
  assert.equal(detectMenuMediaMimeType(Buffer.from('not-media')), null);
});

test('orderAccessKey & loyaltyToken sign and verify with tamper rejection', () => {
  const key = makeOrderAccessKey('ord_12345');
  assert.equal(verifyOrderAccessKey('ord_12345', key), true);
  assert.equal(verifyOrderAccessKey('ord_other', key), false);

  const tok = signLoyaltyToken('cust_99', 'rest_11');
  const parsed = verifyLoyaltyToken(tok);
  assert.deepEqual(parsed, { customerId: 'cust_99', restaurantId: 'rest_11' });
  assert.equal(verifyLoyaltyToken(tok + 'tamper'), null);
});

test('evaluateActiveOffers supports FREE_ITEM offers using cart unit price', () => {
  const res = evaluateActiveOffers(
    [
      {
        id: 'free1',
        title: 'Spend ₹1000 Free Dessert',
        discountType: 'FREE_ITEM',
        discountValue: 120,
        rewardItemId: 'dessert1',
        rewardLabel: 'Free Gulab Jamun',
        minOrderAmt: 1000,
        daysOfWeek: [],
        isActive: true,
      },
    ],
    [
      { menuItemId: 'main1', totalPrice: 950, unitPrice: 950, quantity: 1 },
      { menuItemId: 'dessert1', totalPrice: 120, unitPrice: 120, quantity: 1 },
    ],
    1070
  );
  assert.equal(res.bestOffer?.id, 'free1');
  assert.equal(res.discountAmount, 120);
});

test('verifyRazorpayWebhookSignature validates HMAC-SHA256 strictly and rejects tampering', () => {
  const rawBody = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { amount: 50000 } } } });
  const secret = 'whsec_restaurant_specific_secret_987';
  const validSig = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

  assert.equal(verifyRazorpayWebhookSignature(rawBody, validSig, secret), true);
  assert.equal(verifyRazorpayWebhookSignature(rawBody, validSig, 'wrong_secret'), false);
  assert.equal(verifyRazorpayWebhookSignature(rawBody + ' ', validSig, secret), false);
  assert.equal(verifyRazorpayWebhookSignature(rawBody, '', secret), false);
});

test('mapRazorpayMethodToPaymentMethod maps card/emi/paylater to CARD and upi/other to UPI', () => {
  assert.equal(mapRazorpayMethodToPaymentMethod('card'), 'CARD');
  assert.equal(mapRazorpayMethodToPaymentMethod('emi'), 'CARD');
  assert.equal(mapRazorpayMethodToPaymentMethod('upi'), 'UPI');
  assert.equal(mapRazorpayMethodToPaymentMethod(undefined), 'UPI');
});

test('isMockPaymentsAllowed stays false by default unless explicitly opted in during development', () => {
  assert.equal(isMockPaymentsAllowed(), false);
});
