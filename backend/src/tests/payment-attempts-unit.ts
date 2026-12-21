import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkoutHash, matchProviderOrder, verifyProviderCapture } from '../modules/payment/payment-attempts';

test('checkout fingerprint binds user, tenant, table, phone, item details and redemption choices', () => {
  const basket = { guestPhone: '9000000000', items: [
    { menuItemId: 'dish', quantity: 2, selectedModifiers: [{ name: 'large' }] },
    { menuItemId: 'drink', quantity: 1 },
  ] };
  const fingerprint = checkoutHash('tenant', 'session', 'user', basket);
  assert.equal(checkoutHash('tenant', 'session', 'user', { ...basket, items: basket.items.slice().reverse() }), fingerprint);
  assert.notEqual(checkoutHash('other', 'session', 'user', basket), fingerprint);
  assert.notEqual(checkoutHash('tenant', 'other', 'user', basket), fingerprint);
  assert.notEqual(checkoutHash('tenant', 'session', undefined, basket), fingerprint);
  for (const change of [{ guestPhone: '9000000001' }, { redeemPoints: 2 }, { items: basket.items.slice(1) }]) {
    assert.notEqual(checkoutHash('tenant', 'session', 'user', { ...basket, ...change }), fingerprint);
  }
});

test('receipt lookup rejects ambiguous, partial, mismatched and wrong-currency results', () => {
  const exact = { id: 'order_ABC123', receipt: 'fm_1', amount: 1000, currency: 'INR', status: 'created' };
  assert.equal(matchProviderOrder([exact], exact.receipt, exact.amount), exact);
  for (const items of [
    [], [exact, exact], [{ ...exact, receipt: 'fm_11' }], [{ ...exact, amount: 1001 }],
    [{ ...exact, currency: 'USD' }], [{ ...exact, status: 'unknown' }], [{ ...exact, id: 'pay_123' }],
  ]) assert.equal(matchProviderOrder(items, exact.receipt, exact.amount), null);
});

test('a provider timeout, authorization or mismatched capture cannot confirm a payment', async t => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const confirm = () => verifyProviderCapture(
    { keyId: 'rzp_test_fixture', keySecret: 'fixture' }, 'order_1', 'pay_1', 1000
  );
  globalThis.fetch = async () => { throw new Error('timeout'); };
  await assert.rejects(confirm(), /pending/);
  const payment = { id: 'pay_1', order_id: 'order_1', amount: 1000, currency: 'INR', status: 'captured',
    captured: true, amount_refunded: 0, method: 'card' };
  for (const change of [{ status: 'authorized' }, { captured: false }, { amount: 999 },
    { currency: 'USD' }, { amount_refunded: 1 }, { order_id: 'order_2' }, { id: 'pay_2' }]) {
    globalThis.fetch = async () => Response.json({ ...payment, ...change });
    await assert.rejects(confirm(), /No matching capture/);
  }
  globalThis.fetch = async () => Response.json(payment);
  assert.equal(await confirm(), 'card');
});
