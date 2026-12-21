import crypto from 'crypto';
import { db } from '@foodmart/database';
import { env, isMockPaymentsAllowed } from '../../config/env';
import { verifyProviderCapture } from '../payment/payment-attempts';

export type PaidFeature =
  | 'UNLIMITED_TABLES'
  | 'MULTI_BRANCH'
  | 'SPLIT_BILL_WA'
  | 'INVENTORY_ERP'
  | 'STAFF_HR'
  | 'GROWTH_OFFERS';

export const SAAS_PLANS = [
  {
    code: 'BASIC',
    name: 'Starter Free',
    priceMonthlyInr: 0,
    priceYearlyInr: 0,
    tableCap: 5,
    branchCap: 1,
    highlights: [
      'Up to 5 dining tables',
      'Zero-app QR menu ordering',
      '0% commission Direct UPI QR',
      'Counter POS & browser print',
    ],
  },
  {
    code: 'GROWTH_MONTHLY',
    plan: 'GROWTH',
    billingCycle: 'MONTHLY',
    name: 'Growth Monthly',
    priceMonthlyInr: 499,
    priceYearlyInr: 4999,
    tableCap: null,
    branchCap: null,
    highlights: [
      'Unlimited tables & branches',
      'Split GST billing + WhatsApp invoices',
      'Offline-first PWA + thermal ESC/POS',
      'Offers, Happy Hours, Tiers & Stamp Cards',
      'Raw-material inventory, BOM recipes & prep forecast',
      'Staff attendance & salary calculator',
      'Multi-sheet Excel / GST Tally export',
    ],
  },
  {
    code: 'GROWTH_YEARLY',
    plan: 'GROWTH',
    billingCycle: 'YEARLY',
    name: 'Growth Yearly (Save 17%)',
    priceMonthlyInr: 416,
    priceYearlyInr: 4999,
    tableCap: null,
    branchCap: null,
    highlights: ['Everything in Growth Monthly', '₹4,999/yr (Save ₹989 vs monthly)', 'Priority onboarding'],
  },
];

export class BillingService {
  /** Graceful downgrade helper: expires TRIAL -> BASIC after trial ends without blocking bills. */
  static resolveEffectivePlan(restaurant: {
    plan: string;
    status: string;
    planExpiresAt?: Date | null;
  }): 'BASIC' | 'GROWTH' {
    const now = new Date();
    if (restaurant.plan === 'GROWTH') {
      if (restaurant.planExpiresAt && restaurant.planExpiresAt <= now) {
        return 'BASIC';
      }
      return 'GROWTH';
    }
    if (restaurant.status === 'TRIAL' || restaurant.plan === 'TRIAL') {
      if (!restaurant.planExpiresAt || restaurant.planExpiresAt > now) {
        return 'GROWTH';
      }
      return 'BASIC';
    }
    return 'BASIC';
  }

  /** Enforce table cap on BASIC (5 active tables) and paid feature gates cleanly. */
  static async assertTableCapForRestaurant(restaurantId: string) {
    const restaurant = await db.restaurant.findUnique({
      where: { id: restaurantId },
      select: { plan: true, status: true, planExpiresAt: true },
    });
    if (!restaurant) throw new Error('Restaurant not found');

    const effective = BillingService.resolveEffectivePlan(restaurant);
    if (effective !== 'BASIC') return;

    const activeCount = await db.table.count({
      where: {
        isActive: true,
        floor: { branch: { restaurantId } },
      },
    });
    if (activeCount >= 5) {
      throw new Error(
        'Free Starter plan allows up to 5 active tables. Upgrade to Growth (₹499/mo) in Billing for unlimited tables.'
      );
    }
  }

  static async assertFeatureEnabled(restaurantId: string, feature: PaidFeature) {
    if (feature !== 'UNLIMITED_TABLES' && feature !== 'MULTI_BRANCH') return;
    const restaurant = await db.restaurant.findUnique({
      where: { id: restaurantId },
      select: { plan: true, status: true, planExpiresAt: true },
    });
    if (!restaurant) throw new Error('Restaurant not found');
    const effective = BillingService.resolveEffectivePlan(restaurant);
    if (effective === 'BASIC' && feature === 'MULTI_BRANCH') {
      const branchCount = await db.branch.count({ where: { restaurantId, isActive: true } });
      if (branchCount >= 1) {
        throw new Error('Multi-branch requires Growth plan (₹499/mo). Upgrade in Owner -> Billing.');
      }
    }
  }

  static async getStatus(restaurantId: string) {
    const restaurant = await db.restaurant.findUnique({
      where: { id: restaurantId },
      select: {
        id: true,
        name: true,
        plan: true,
        status: true,
        planExpiresAt: true,
      },
    });
    if (!restaurant) throw new Error('Restaurant not found');

    const effectivePlan = BillingService.resolveEffectivePlan(restaurant);
    const activeTables = await db.table.count({
      where: { isActive: true, floor: { branch: { restaurantId } } },
    });
    const history = await db.subscriptionPayment.findMany({
      where: { restaurantId },
      orderBy: { createdAt: 'desc' },
      take: 10,
    });

    return {
      restaurant,
      effectivePlan,
      activeTables,
      tableCap: effectivePlan === 'BASIC' ? 5 : null,
      history,
      plans: SAAS_PLANS,
    };
  }

  static async createCheckout(
    restaurantId: string,
    billingCycle: 'MONTHLY' | 'YEARLY'
  ) {
    const amountInr = billingCycle === 'YEARLY' ? 4999 : 499;
    const amountPaise = amountInr * 100;

    let razorpayOrderId = `order_mock_${crypto.randomBytes(8).toString('hex')}`;
    const keyId = env.RAZORPAY_KEY_ID || '';
    const keySecret = env.RAZORPAY_KEY_SECRET || '';
    const isTestRzp = /^rzp_test_[A-Za-z0-9]+$/.test(keyId) &&
      !keyId.includes('placeholder') && Boolean(keySecret.trim()) && !keySecret.includes('placeholder');
    const placeholderKeys = keyId.includes('placeholder') && (!keySecret || keySecret.includes('placeholder'));
    if ((keyId || keySecret) && !isTestRzp && !placeholderKeys) {
      throw new Error('Only Razorpay test billing keys are supported');
    }
    if (!isTestRzp && !isMockPaymentsAllowed()) {
      throw new Error('Platform Razorpay test billing keys are not configured');
    }

    if (isTestRzp) {
      const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const res = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: amountPaise,
          currency: 'INR',
          receipt: `saas_${restaurantId.slice(-8)}_${Date.now()}`,
          notes: { restaurantId, billingCycle, plan: 'GROWTH' },
        }),
      });
      if (!res.ok) {
        const err = await res.text();
        throw new Error(`Razorpay checkout failed: ${err}`);
      }
      const data = (await res.json()) as { id: string };
      razorpayOrderId = data.id;
    }

    const paymentRecord = await db.subscriptionPayment.create({
      data: {
        restaurantId,
        plan: 'GROWTH',
        billingCycle,
        amountInr,
        razorpayOrderId,
        status: 'PENDING',
      },
    });

    return {
      id: paymentRecord.id,
      razorpayOrderId,
      amountInr,
      amountPaise,
      keyId: keyId || 'rzp_test_mock_mode',
      mockMode: !isTestRzp,
    };
  }

  static async verifyCheckout(
    restaurantId: string,
    payload: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature?: string;
      skipSignatureCheck?: boolean; // Internal signed webhook only; HTTP schema excludes this field.
    }
  ) {
    const sub = await db.subscriptionPayment.findFirst({
      where: { razorpayOrderId: payload.razorpayOrderId, restaurantId },
    });
    if (!sub) {
      throw new Error('Subscription order not found');
    }

    if (sub.status === 'CONFIRMED') {
      return sub;
    }

    const keyId = env.RAZORPAY_KEY_ID || '';
    const keySecret = env.RAZORPAY_KEY_SECRET || '';
    const isTestRzp = /^rzp_test_[A-Za-z0-9]+$/.test(keyId) &&
      !keyId.includes('placeholder') && Boolean(keySecret.trim()) && !keySecret.includes('placeholder');
    const placeholderKeys = keyId.includes('placeholder') && (!keySecret || keySecret.includes('placeholder'));
    if ((keyId || keySecret) && !isTestRzp && !placeholderKeys) {
      throw new Error('Only Razorpay test billing keys are supported');
    }
    if (!isTestRzp && !isMockPaymentsAllowed()) {
      throw new Error('Razorpay test billing keys are not configured');
    }
    if (isTestRzp && !payload.skipSignatureCheck) {
      const expected = crypto
        .createHmac('sha256', keySecret)
        .update(`${payload.razorpayOrderId}|${payload.razorpayPaymentId}`)
        .digest('hex');
      const sig = payload.razorpaySignature || '';
      if (
        sig.length !== expected.length ||
        !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
      ) {
        throw new Error('Invalid Razorpay signature');
      }
    }

    if (isTestRzp) {
      await verifyProviderCapture(
        { keyId, keySecret }, payload.razorpayOrderId, payload.razorpayPaymentId,
        Math.round(Number(sub.amountInr) * 100)
      );
    } else if (!/^order_mock_[a-f0-9]+$/.test(payload.razorpayOrderId) ||
               !/^pay_saas_mock_\d+$/.test(payload.razorpayPaymentId)) {
      throw new Error('Invalid local subscription test payment');
    }

    const daysToAdd = sub.billingCycle === 'YEARLY' ? 365 : 30;
    const validFrom = new Date();
    const validUntil = new Date(validFrom.getTime() + daysToAdd * 86400 * 1000);

    return db.$transaction(async (tx) => {
      const claimed = await tx.subscriptionPayment.updateMany({
        where: { id: sub.id, status: { not: 'CONFIRMED' } },
        data: {
          razorpayPayId: payload.razorpayPaymentId,
          status: 'CONFIRMED',
          validFrom,
          validUntil,
        },
      });

      if (claimed.count === 0) {
        return tx.subscriptionPayment.findUniqueOrThrow({ where: { id: sub.id } });
      }

      await tx.restaurant.update({
        where: { id: restaurantId },
        data: {
          plan: 'GROWTH',
          status: 'ACTIVE',
          planExpiresAt: validUntil,
        },
      });

      return tx.subscriptionPayment.findUniqueOrThrow({ where: { id: sub.id } });
    });
  }
}
