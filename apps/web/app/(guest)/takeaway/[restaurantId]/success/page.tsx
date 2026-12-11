'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter, useParams } from 'next/navigation';
import { api } from '@foodmart/shared';
import { Badge, Button } from '@/components/ui';

interface OrderDetails {
  id: string;
  status: string;
  tokenNumber: string;
  totalAmount: number;
}

function SuccessContent() {
  const { restaurantId } = useParams();
  const searchParams = useSearchParams();
  const router = useRouter();
  const orderId = searchParams.get('orderId');
  const token = searchParams.get('token') || '';
  const keyParam = searchParams.get('key') || '';

  const [order, setOrder] = useState<OrderDetails | null>(null);
  const [unlockedCodes, setUnlockedCodes] = useState<Array<{ code: string; title: string }>>([]);
  const [countdown, setCountdown] = useState(10);
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState('');
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const trackingUrl = orderId
    ? `/takeaway/tracking/${orderId}${keyParam ? `?key=${encodeURIComponent(keyParam)}` : ''}`
    : '/discover';

  useEffect(() => {
    if (!orderId) return;
    const savedKey = keyParam || (typeof window !== 'undefined' ? localStorage.getItem(`foodmart_tk_key_${orderId}`) || '' : '');
    if (keyParam && typeof window !== 'undefined') {
      localStorage.setItem(`foodmart_tk_key_${orderId}`, keyParam);
    }
    if (typeof window !== 'undefined') {
      try {
        const raw = sessionStorage.getItem(`foodmart_unlocked_${orderId}`);
        if (raw) setUnlockedCodes(JSON.parse(raw));
      } catch {}
    }
    api
      .get<any>(`/takeaway/${orderId}${savedKey ? `?key=${encodeURIComponent(savedKey)}` : ''}`)
      .then((res) => {
        if (res.success && res.data) setOrder(res.data);
      })
      .catch(() => {});
  }, [orderId, keyParam]);

  useEffect(() => {
    if (!orderId) return;
    const interval = setInterval(() => setCountdown((p) => Math.max(0, p - 1)), 1000);
    const timer = setTimeout(() => router.push(trackingUrl), 10000);
    return () => {
      clearInterval(interval);
      clearTimeout(timer);
    };
  }, [orderId, router, trackingUrl]);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurantId || !orderId || rating === 0 || submittingReview) return;
    setSubmittingReview(true);
    setReviewError('');
    try {
      const accessKey = keyParam || localStorage.getItem(`foodmart_tk_key_${orderId}`) || '';
      await api.post('/api/v1/complaints', {
        restaurantId: String(restaurantId),
        orderId,
        rating,
        rawText: review.trim() || `Rated takeaway checkout ${rating}/5`,
      }, { headers: { 'X-Order-Key': accessKey } });
      setReviewSubmitted(true);
    } catch {
      setReviewError('Feedback could not be saved. Please try again.');
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-lg mx-auto px-4 h-14 flex items-center justify-between">
          <span className="font-bold text-base text-[#B02F00]">PostiKK Aaharr</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => router.push(trackingUrl)}
          >
            Track Live ({countdown}s)
          </Button>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-8 space-y-5">
        <div className="fm-card p-6 text-center space-y-4">
          <span className="w-12 h-12 mx-auto rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
            <span className="material-symbols-outlined text-[24px]">check_circle</span>
          </span>
          <div>
            <h1 className="text-xl font-bold text-[#1F1B10]">Takeaway Order Confirmed</h1>
            <p className="text-xs text-[#5B4B41] mt-1">Your kitchen ticket has been queued.</p>
          </div>

          <div className="grid grid-cols-2 gap-3 text-left text-xs">
            <div className="bg-[#FFF1EB] border border-[#FAD4C5] rounded-xl p-3.5">
              <span className="text-[11px] font-semibold text-[#B02F00] block">Token Number</span>
              <span className="font-mono text-xl font-bold text-[#1F1B10] tabular-nums">
                {order?.tokenNumber || token || '—'}
              </span>
            </div>
            <div className="bg-[#FCF9F3] border border-[#E7DDD0] rounded-xl p-3.5">
              <span className="text-[11px] font-semibold text-[#7C665B] block">Amount</span>
              <span className="font-mono text-xl font-bold text-[#1F1B10] tabular-nums">
                {order?.totalAmount != null ? `₹${order.totalAmount}` : 'Pending'}
              </span>
            </div>
          </div>

          <div className="flex justify-center">
            <Badge tone="info">{order?.status || 'RECEIVED'}</Badge>
          </div>
          {unlockedCodes.length > 0 && (
            <div className="p-3 rounded-xl bg-[#FFF8F3] border border-[#F2C6B0] text-xs space-y-1 text-left">
              <p className="font-bold text-[#1F1B10]">🎁 Unlocked Next-Visit Reward Codes:</p>
              {unlockedCodes.map((c) => (
                <p key={c.code} className="font-mono font-bold text-[#B02F00]">
                  {c.code} · {c.title}
                </p>
              ))}
            </div>
          )}
        </div>

        <section className="fm-card p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#1F1B10] text-center">Rate Checkout Experience</h2>
          {reviewSubmitted ? (
            <p className="text-center text-xs font-semibold text-emerald-700 py-3">
              Feedback saved — thank you!
            </p>
          ) : (
            <form onSubmit={handleReviewSubmit} className="space-y-3">
              {reviewError && <p role="alert" className="text-xs text-red-700">{reviewError}</p>}
              <div className="flex justify-center gap-2">
                {[1, 2, 3, 4, 5].map((starNum) => (
                  <button
                    key={starNum}
                    type="button"
                    onClick={() => setRating(starNum)}
                    className="text-[#B02F00]"
                  >
                    <span
                      className={`material-symbols-outlined text-3xl ${
                        rating >= starNum ? 'fill-icon' : ''
                      }`}
                    >
                      star
                    </span>
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                placeholder="Share a quick comment..."
                className="w-full bg-white border border-[#DDD2C3] p-3 rounded-lg text-xs"
                value={review}
                onChange={(e) => setReview(e.target.value)}
              />
              <Button type="submit" disabled={rating === 0 || submittingReview || !orderId} className="w-full" size="lg">
                {submittingReview ? 'Submitting...' : 'Submit Feedback'}
              </Button>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}

export default function TakeawaySuccessPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#FCF9F3]" />}>
      <SuccessContent />
    </Suspense>
  );
}
