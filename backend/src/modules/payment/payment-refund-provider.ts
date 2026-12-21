type Merchant = { keyId: string; keySecret: string };
export type ProviderRefund = {
  id: string; paymentId: string; amountPaise: number; status: 'pending' | 'processed' | 'failed';
  receipt: string | null;
};

async function providerRequest(keys: Merchant, path: string, body?: string, idempotencyKey?: string) {
  if (!/^rzp_test_[A-Za-z0-9]+$/.test(keys.keyId) || !keys.keySecret.trim()) {
    throw new Error('Restaurant Razorpay test keys are required');
  }
  const response = await fetch('https://api.razorpay.com/v1/' + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(keys.keyId + ':' + keys.keySecret).toString('base64'),
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'X-Refund-Idempotency': idempotencyKey } : {}),
    },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Provider refund request failed');
  }
  return response.json();
}

export function parseRefund(value: any, paymentId: string, amountPaise: number, receipt: string): ProviderRefund {
  if (!value || typeof value.id !== 'string' || !/^rfnd_[A-Za-z0-9]+$/.test(value.id) ||
      value.payment_id !== paymentId || value.amount !== amountPaise ||
      value.currency !== 'INR' || value.receipt !== receipt ||
      !['pending', 'processed', 'failed'].includes(value.status)) {
    throw new Error('Provider refund response does not match the saved request');
  }
  return {
    id: value.id, paymentId, amountPaise, status: value.status,
    receipt: value.receipt,
  };
}

export async function createProviderRefund(
  keys: Merchant, paymentId: string, idempotencyKey: string, requestBody: string
): Promise<ProviderRefund> {
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
      !/^[A-Za-z0-9_-]{10,}$/.test(idempotencyKey)) {
    throw new Error('Invalid provider refund identifiers');
  }
  const body = JSON.parse(requestBody);
  const result = await providerRequest(
    keys, 'payments/' + encodeURIComponent(paymentId) + '/refund',
    requestBody, idempotencyKey
  );
  return parseRefund(result, paymentId, body.amount, body.receipt);
}

export async function fetchProviderRefund(
  keys: Merchant, refundId: string, paymentId: string, amountPaise: number, receipt: string
): Promise<ProviderRefund> {
  if (!/^rfnd_[A-Za-z0-9]+$/.test(refundId)) throw new Error('Invalid provider refund ID');
  const result = await providerRequest(keys, 'refunds/' + encodeURIComponent(refundId));
  return parseRefund(result, paymentId, amountPaise, receipt);
}

export async function findProviderRefundByReceipt(
  keys: Merchant, paymentId: string, amountPaise: number, receipt: string
): Promise<ProviderRefund | null> {
  if (!/^pay_[A-Za-z0-9]+$/.test(paymentId)) throw new Error('Invalid provider payment ID');
  let match: ProviderRefund | null = null;
  for (let skip = 0; skip <= 900; skip += 100) {
    const response = await providerRequest(keys,
      'payments/' + encodeURIComponent(paymentId) + '/refunds?count=100&skip=' + skip);
    if (!Array.isArray(response?.items) || response.items.length > 100) {
      throw new Error('Invalid provider refund list');
    }
    for (const item of response.items) {
      if (item?.receipt !== receipt) continue;
      if (match) throw new Error('Ambiguous provider refund receipt');
      match = parseRefund(item, paymentId, amountPaise, receipt);
    }
    if (response.items.length < 100) return match;
  }
  throw new Error('Provider refund list exceeds safe review limit');
}
