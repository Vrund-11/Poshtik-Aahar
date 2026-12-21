import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { signLoyaltyToken, verifyLoyaltyToken } from '../lib/loyaltyEngine';
import { env } from '../config/env';

test('old public bill loyalty bearer tokens cannot claim a customer account', () => {
  const payload = Buffer.from(JSON.stringify({ c: 'customer-a', r: 'restaurant-a', iat: Date.now() })).toString('base64url');
  const legacySig = crypto.createHmac('sha256', env.JWT_ACCESS_SECRET).update(`loyalty:${payload}`).digest('base64url');
  assert.equal(verifyLoyaltyToken(`${payload}.${legacySig}`), null);
  const currentToken = signLoyaltyToken('customer-a', 'restaurant-a');
  assert.deepEqual(verifyLoyaltyToken(currentToken), { customerId: 'customer-a', restaurantId: 'restaurant-a' });
});
