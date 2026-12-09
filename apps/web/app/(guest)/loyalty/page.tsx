'use client';

import React, { useEffect } from 'react';
import { useAuthStore } from '../stores/authStore';
import { useLoyalty } from '../hooks/useLoyalty';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Navigation from '../components/Navigation';

interface Transaction {
  id: string;
  points: number;
  type: string;
  description: string;
  createdAt: string;
}

export default function LoyaltyPage() {
  const user = useAuthStore((s) => s.user);
  const authLoading = useAuthStore((s) => s.loading);
  const router = useRouter();

  const { data: loyaltyData, isLoading: queryLoading } = useLoyalty(user?.userId || null);
  const points = loyaltyData?.balance || 0;
  const transactions = (loyaltyData?.transactions || []) as Transaction[];

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/guest-login');
    }
  }, [authLoading, user, router]);

  if (authLoading || (!user && queryLoading)) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center">
        <div className="w-7 h-7 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-20 md:pb-12">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-4xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/discover" className="text-[#5B4B41] hover:text-[#1F1B10]">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <h1 className="text-base font-bold text-[#1F1B10]">Rewards & Stamps</h1>
          </div>
          <Link href="/profile" className="text-xs font-semibold text-[#B02F00] hover:underline">
            Profile
          </Link>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 md:px-6 pt-6 space-y-6">
        <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#7C665B]">Points Balance</p>
            <p className="text-3xl font-bold text-[#B02F00] tabular-nums mt-1">{points.toLocaleString()} pts</p>
          </div>
          <Link href="/discover" className="px-4 py-2 rounded-lg bg-[#B02F00] text-white text-xs font-semibold self-start sm:self-center">
            Explore Partner Outlets
          </Link>
        </div>

        <section className="bg-white border border-[#E7DDD0] rounded-xl divide-y divide-[#EFE7DA]">
          <div className="px-5 py-3.5">
            <h2 className="text-sm font-bold text-[#1F1B10]">Points History</h2>
          </div>
          {transactions.length === 0 ? (
            <p className="p-8 text-center text-xs text-[#7C665B]">No loyalty transactions yet.</p>
          ) : (
            transactions.map((tx) => (
              <div key={tx.id} className="px-5 py-3 flex items-center justify-between text-xs">
                <div>
                  <p className="font-semibold text-[#1F1B10]">{tx.description}</p>
                  <p className="text-[#7C665B] tabular-nums">{new Date(tx.createdAt).toLocaleDateString('en-IN')}</p>
                </div>
                <span className={`font-bold tabular-nums ${tx.type === 'EARNED' ? 'text-[#15803D]' : 'text-[#B02F00]'}`}>
                  {tx.type === 'EARNED' ? '+' : '−'}{tx.points}
                </span>
              </div>
            ))
          )}
        </section>
      </main>

      <Navigation />
    </div>
  );
}
