'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { useAuthStore } from '../stores/authStore';
import { useRestaurants } from '../hooks/useRestaurants';
import { useLoyalty } from '../hooks/useLoyalty';
import { useOrderHistory } from '../hooks/useOrderHistory';
import { api } from '@foodmart/shared';
import Link from 'next/link';
import Navigation from '../components/Navigation';

function ProfileContent() {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const authLoading = useAuthStore((s) => s.loading);
  const searchParams = useSearchParams();
  const router = useRouter();

  useEffect(() => {
    if (!authLoading && !user) router.push('/guest-login');
  }, [authLoading, user, router]);

  const [rating, setRating] = useState<number>(5);
  const [complaintText, setComplaintText] = useState('');
  const [restaurantId, setRestaurantId] = useState('');
  const [orderId, setOrderId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const { data: restaurants = [] } = useRestaurants();
  const { data: loyaltyData } = useLoyalty(user?.userId || null);
  const { data: orderHistory = [] } = useOrderHistory(user?.userId || null);

  useEffect(() => {
    const qOrderId = searchParams.get('orderId');
    const qRestaurantId = searchParams.get('restaurantId');
    if (qOrderId) setOrderId(qOrderId);
    if (qRestaurantId) setRestaurantId(qRestaurantId);
    if (restaurants.length > 0 && !restaurantId && !qRestaurantId) {
      setRestaurantId(restaurants[0].id);
    }
  }, [searchParams, restaurants, restaurantId]);

  const handleComplaintSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restaurantId) {
      setErrorMsg('Please select a restaurant');
      return;
    }
    setSubmitting(true);
    setSuccessMsg('');
    setErrorMsg('');
    try {
      const res: any = await api.post('/complaints', {
        restaurantId,
        orderId: orderId || undefined,
        rawText: complaintText,
        rating,
      });
      if (res.success) {
        setSuccessMsg('Feedback submitted.');
        setComplaintText('');
        setRating(5);
      } else {
        setErrorMsg(res.message || 'Failed to submit feedback.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to submit feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading || !user) return null;

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-20 md:pb-12">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-3xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/discover" className="text-[#5B4B41] hover:text-[#1F1B10]">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <h1 className="text-base font-bold text-[#1F1B10]">Account Profile</h1>
          </div>
          <button
            onClick={() => {
              logout();
              router.push('/guest-login');
            }}
            className="text-xs font-semibold text-[#B91C1C] hover:underline"
          >
            Sign Out
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 md:px-6 pt-6 space-y-6">
        <section className="bg-white border border-[#E7DDD0] rounded-xl p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-full bg-[#FFF1EB] border border-[#E7DDD0] flex items-center justify-center font-bold text-base text-[#B02F00]">
              {user.name?.slice(0, 2).toUpperCase() || 'GU'}
            </div>
            <div>
              <h2 className="font-bold text-base text-[#1F1B10]">{user.name}</h2>
              <p className="text-xs text-[#7C665B]">{user.email}</p>
            </div>
          </div>
          <div className="text-right text-xs">
            <p className="font-bold text-[#B02F00] tabular-nums">{loyaltyData?.balance || 0} pts</p>
            <p className="text-[#7C665B] tabular-nums">{orderHistory.length} orders</p>
          </div>
        </section>

        <form onSubmit={handleComplaintSubmit} className="bg-white border border-[#E7DDD0] rounded-xl p-5 space-y-4 text-xs">
          <h3 className="text-sm font-bold text-[#1F1B10]">Submit Feedback or Complaint</h3>
          {successMsg && <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">{successMsg}</div>}
          {errorMsg && <div className="p-2.5 rounded bg-red-50 border border-red-200 text-red-700">{errorMsg}</div>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-[#5B4B41] block mb-1">Restaurant</label>
              <select
                value={restaurantId}
                onChange={(e) => setRestaurantId(e.target.value)}
                className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white"
              >
                {restaurants.map((r: any) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-semibold text-[#5B4B41] block mb-1">Rating (1-5)</label>
              <select
                value={rating}
                onChange={(e) => setRating(Number(e.target.value))}
                className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white"
              >
                {[5, 4, 3, 2, 1].map((n) => (
                  <option key={n} value={n}>{n} Star{n > 1 ? 's' : ''}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Details</label>
            <textarea
              required
              rows={3}
              value={complaintText}
              onChange={(e) => setComplaintText(e.target.value)}
              placeholder="Share feedback on food quality, billing, or service..."
              className="w-full p-3 border border-[#DDD2C3] rounded-lg"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 bg-[#B02F00] hover:bg-[#962800] text-white rounded-lg font-semibold"
          >
            {submitting ? 'Submitting...' : 'Submit Feedback'}
          </button>
        </form>
      </main>

      <Navigation />
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#FCF9F3]" />}>
      <ProfileContent />
    </Suspense>
  );
}
