import { api } from '@foodmart/shared';

// Restricted browser contexts can disable Web Storage or Web Crypto.
// Keep retry protection in memory for the current tab when persistence is unavailable.
const pending = new Map<string, string>();

async function reserveKey(basket: object, provided?: string) {
  const serialized = JSON.stringify(basket);
  let storageKey: string | undefined;
  let stored: string | null = null;
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized));
    storageKey = 'foodmart_checkout_' + Array.from(new Uint8Array(digest))
      .map(byte => byte.toString(16).padStart(2, '0')).join('');
    stored = sessionStorage.getItem(storageKey);
  } catch { /* In-memory retry below. */ }
  const key = stored || pending.get(serialized) || provided || crypto.randomUUID();
  pending.set(serialized, key);
  if (storageKey) {
    try { sessionStorage.setItem(storageKey, key); } catch { /* Keep the in-memory key. */ }
  }
  return {
    key,
    finish() {
      pending.delete(serialized);
      try { if (storageKey) sessionStorage.removeItem(storageKey); } catch { /* Storage unavailable. */ }
    },
  };
}

function loadRazorpaySdk(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ((window as any).Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export async function runPrepaidRazorpayCheckout(params: {
  sessionId?: string;
  restaurantId?: string;
  items: any[];
  notes?: string;
  guestName?: string;
  guestPhone?: string;
  rewardCode?: string;
  redeemPoints?: number;
  skipAuto?: boolean;
  clientIdempotencyKey?: string;
}): Promise<any> {
  // Keep the same checkout identity across timeouts, dismissals and reloads.
  // Persist a digest rather than the guest's phone, name or cart contents.
  const { clientIdempotencyKey, ...basket } = params;
  const { key, finish } = await reserveKey(basket, clientIdempotencyKey);
  const createRes: any = await api.post('/payments/razorpay/create-order', {
    ...basket, clientIdempotencyKey: key,
  });
  if (!createRes?.success || !createRes.data) {
    throw new Error(createRes?.message || 'Unable to initiate online payment');
  }

  const { razorpayOrderId, amountPaise, keyId, mockMode, restaurantName } = createRes.data;

  if (mockMode) {
    const verifyRes: any = await api.post('/payments/razorpay/verify-client', {
      razorpayOrderId,
      razorpayPaymentId: `pay_mock_${Date.now()}`,
    });
    if (!verifyRes?.data?.id) throw new Error('Verification pending. Check your order before retrying.');
    finish();
    return verifyRes.data;
  }

  if (!keyId?.startsWith('rzp_test_')) throw new Error('Only Razorpay test checkout is available.');
  const loaded = await loadRazorpaySdk();
  if (!loaded) {
    throw new Error('Failed to load Razorpay payment gateway. Check connection.');
  }

  return new Promise((resolve, reject) => {
    const RazorpayCtor = (window as any).Razorpay;
    const rzp = new RazorpayCtor({
      key: keyId,
      amount: amountPaise,
      currency: 'INR',
      name: restaurantName || 'PostiKK Aaharr',
      description: 'Test checkout · no real payment',
      order_id: razorpayOrderId,
      prefill: {
        name: params.guestName || undefined,
        contact: params.guestPhone || undefined,
      },
      handler: async (resp: any) => {
        try {
          const verifyRes: any = await api.post('/payments/razorpay/verify-client', {
            razorpayOrderId: resp.razorpay_order_id,
            razorpayPaymentId: resp.razorpay_payment_id,
            razorpaySignature: resp.razorpay_signature,
          });
          if (!verifyRes?.data?.id) throw new Error('Verification pending. Check your order before retrying.');
          finish();
          resolve(verifyRes.data);
        } catch (err) {
          reject(err);
        }
      },
      modal: {
        ondismiss: () => reject(new Error('Payment cancelled before completion')),
      },
    });
    rzp.open();
  });
}
