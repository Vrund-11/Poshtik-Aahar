import { test } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '@foodmart/database';
import { encryptSecret } from '../lib/crypto';
import { PaymentService } from '../modules/payment/payment.service';
import { OrderRepository } from '../modules/order/order.repository';

const body = { sessionId: 'session-a', items: [], clientIdempotencyKey: 'attempt-a' };
const restaurant = { id: 'restaurant-a', name: 'A', invoicePrefix: 'A', razorpayKeyId: 'rzp_test_a', razorpaySecretEnc: encryptSecret('secret-a'), onlinePayEnabled: true };
const session = { id: 'session-a', tableId: 'table-a', status: 'CLOSED', customerId: null, guestToken: 'secret-guest', table: { floor: { branch: { restaurantId: 'restaurant-a' } } } };

function replace(target: object, key: string, value: unknown) {
  const original = Reflect.get(target, key);
  Reflect.set(target, key, value);
  return () => Reflect.set(target, key, original);
}

test('a payment retry requires session proof and matching restaurant context', async t => {
  const restoreSession = replace(OrderRepository, 'findSessionWithTable', async () => session);
  const restoreRestaurant = replace(db.restaurant, 'findUnique', async () => restaurant);
  const restoreOrder = replace(db.order, 'findUnique', async () => ({
    id: 'order-a', restaurantId: 'restaurant-b', sessionId: 'session-a', type: 'DINE_IN', gatewayOrderId: 'rzp-order-a',
    customerId: null, totalAmount: 100, discountAmount: 0, appliedRewardLabel: null, session: { tableId: 'table-a' },
  }));
  t.after(() => { restoreOrder(); restoreRestaurant(); restoreSession(); });
  await assert.rejects(PaymentService.createRazorpayOrder({}, body), /Invalid table session credentials/);
  await assert.rejects(PaymentService.createRazorpayOrder({ guestToken: 'secret-guest' }, body), /different order context/);
});

test('an authorized retry can read a closed dine-in intent without creating another', async t => {
  const restoreSession = replace(OrderRepository, 'findSessionWithTable', async () => session);
  const restoreRestaurant = replace(db.restaurant, 'findUnique', async () => restaurant);
  const restoreOrder = replace(db.order, 'findUnique', async () => ({
    id: 'order-a', restaurantId: 'restaurant-a', sessionId: 'session-a', type: 'DINE_IN', gatewayOrderId: 'rzp-order-a',
    customerId: null, totalAmount: 100, discountAmount: 0, appliedRewardLabel: null, session: { tableId: 'table-a' },
  }));
  t.after(() => { restoreOrder(); restoreRestaurant(); restoreSession(); });
  const result = await PaymentService.createRazorpayOrder({ guestToken: 'secret-guest' }, body);
  assert.equal(result.razorpayOrderId, 'rzp-order-a');
  assert.equal(result.tableId, 'table-a');
});

test('a public takeaway retry does not reveal its order tracker key', async t => {
  const restoreRestaurant = replace(db.restaurant, 'findUnique', async () => restaurant);
  const restoreOrder = replace(db.order, 'findUnique', async () => ({
    id: 'order-a', restaurantId: 'restaurant-a', sessionId: null, type: 'TAKEAWAY', gatewayOrderId: 'rzp-order-a',
    customerId: 'customer-a', totalAmount: 100, discountAmount: 0, appliedRewardLabel: null, session: null,
  }));
  t.after(() => { restoreOrder(); restoreRestaurant(); });
  const result = await PaymentService.createRazorpayOrder({}, { restaurantId: 'restaurant-a', items: [], clientIdempotencyKey: 'attempt-a' });
  assert.equal(result.razorpayOrderId, 'rzp-order-a');
  assert.equal(result.orderAccessKey, undefined);
});
