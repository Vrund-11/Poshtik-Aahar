'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { api } from '@foodmart/shared';
import { useSessionStore } from '../../../stores/sessionStore';
import { Button } from '@/components/ui';

function SuccessContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { activeSession, refreshSession, clearSession } = useSessionStore();

  const totalPaid = searchParams.get('totalPaid') || '0';
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [reviewError, setReviewError] = useState('');

  useEffect(() => {
    if (!activeSession) {
      refreshSession();
    }
  }, [activeSession]);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession?.restaurantId || rating === 0) return;
    setSubmitting(true);
    setReviewError('');
    try {
      await api.post('/api/v1/complaints', {
        restaurantId: activeSession.restaurantId,
        rating,
        rawText: review.trim() || `Rated dining experience ${rating}/5`,
      });
      setReviewSubmitted(true);
    } catch {
      setReviewError('Feedback could not be saved. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseSession = () => {
    clearSession();
    router.push('/discover');
  };

  if (!activeSession) return null;

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-lg mx-auto px-4 h-14 flex items-center justify-between">
          <span className="font-bold text-base text-[#B02F00]">PostiKK Aaharr</span>
          <button
            onClick={handleCloseSession}
            className="p-1.5 rounded-lg bg-[#FBF7EF] border border-[#E7DDD0] text-[#5B4B41]"
            aria-label="Close"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-8 space-y-5">
        <div className="fm-card p-6 text-center space-y-4">
          <span className="w-12 h-12 mx-auto rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
            <span className="material-symbols-outlined text-[24px]">check_circle</span>
          </span>
          <div>
            <h1 className="text-xl font-bold text-[#1F1B10]">Payment Confirmed</h1>
            <p className="text-xs text-[#5B4B41] mt-1">
              Table {activeSession.tableNumber} session is now closed.
            </p>
          </div>

          <div className="bg-[#FFF1EB] border border-[#FAD4C5] rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B02F00]">
              Total Settled
            </p>
            <p className="text-3xl font-bold text-[#1F1B10] tabular-nums mt-0.5">₹{totalPaid}</p>
          </div>

          <div className="flex justify-center gap-3 text-xs pt-1">
            <Link href="/loyalty" className="text-[#B02F00] font-semibold hover:underline">
              Check Loyalty Points →
            </Link>
            <span className="text-[#DDD2C3]">·</span>
            <Link href="/orders" className="text-[#5B4B41] font-semibold hover:text-[#1F1B10]">
              Order History
            </Link>
          </div>
        </div>

        <section className="fm-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#1F1B10] text-center">Rate Your Meal</h2>
          {reviewSubmitted ? (
            <div className="text-center py-4 text-emerald-700 text-xs font-semibold">
              Thank you — your feedback was saved directly for the restaurant team.
            </div>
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
                    aria-label={`Rate ${starNum} stars`}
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
                rows={3}
                placeholder="Tell us what stood out or could be improved..."
                className="w-full bg-white border border-[#DDD2C3] p-3 rounded-lg text-xs outline-none focus:border-[#B02F00]"
                value={review}
                onChange={(e) => setReview(e.target.value)}
              />
              <Button type="submit" disabled={rating === 0 || submitting} className="w-full" size="lg">
                {submitting ? 'Submitting...' : 'Submit Feedback'}
              </Button>
            </form>
          )}
        </section>

        <Button onClick={handleCloseSession} variant="outline" className="w-full" size="lg">
          Back to Restaurants
        </Button>
      </main>
    </div>
  );
}

export default function PaymentSuccessPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#FCF9F3]" />}>
      <SuccessContent />
    </Suspense>
  );
}
