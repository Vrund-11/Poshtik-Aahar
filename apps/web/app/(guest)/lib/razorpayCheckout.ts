import { api } from '@foodmart/shared';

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
  const createRes: any = await api.post('/payments/razorpay/create-order', params);
  if (!createRes?.success || !createRes.data) {
    throw new Error(createRes?.message || 'Unable to initiate online payment');
  }

  const { razorpayOrderId, amountPaise, keyId, mockMode, restaurantName } = createRes.data;

  if (mockMode) {
    const verifyRes: any = await api.post('/payments/razorpay/verify-client', {
      razorpayOrderId,
      razorpayPaymentId: `pay_mock_${Date.now()}`,
    });
    return verifyRes.data;
  }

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
      description: 'Order Payment',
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
