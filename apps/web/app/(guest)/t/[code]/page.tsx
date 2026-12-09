'use client';

import React, { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useAuthStore } from '../../stores/authStore';
import { useSessionStore } from '../../stores/sessionStore';

export default function QRLandingPage() {
  const params = useParams();
  const router = useRouter();
  const authLoading = useAuthStore((s) => s.loading);
  const { initiateSession, activeSession, clearSession } = useSessionStore();
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(true);

  const qrCode = params.code as string;

  useEffect(() => {
    if (authLoading) return;

    const cleanCode = decodeURIComponent(qrCode || '').trim().toUpperCase();
    const matchesSameTable =
      activeSession &&
      ['ACTIVE', 'BILL_REQUESTED'].includes(activeSession.status) &&
      (activeSession.qrCode?.toUpperCase() === cleanCode ||
        activeSession.shortCode?.toUpperCase() === cleanCode);

    if (matchesSameTable && activeSession) {
      router.push(`/dine-in/${activeSession.id}/menu`);
      return;
    }

    if (activeSession) {
      clearSession();
    }

    const initiate = async () => {
      try {
        const session = await initiateSession(qrCode);
        if (session.status === 'ACTIVE') {
          router.push(`/dine-in/${session.id}/menu`);
        } else {
          router.push('/scan/confirm');
        }
      } catch (err: any) {
        setError(err.message || 'Failed to initiate table session');
        setProcessing(false);
      }
    };

    initiate();
  }, [authLoading, qrCode]);

  if (authLoading || processing) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center p-5">
        <div className="bg-white border border-[#E7DDD0] rounded-xl p-8 max-w-sm w-full text-center space-y-4">
          <div className="w-8 h-8 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin mx-auto" />
          <div className="space-y-1">
            <p className="text-base font-bold text-[#1F1B10]">Setting up your table...</p>
            <p className="text-xs text-[#7C665B]">Verifying QR code</p>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center p-5">
        <div className="bg-white border border-[#E7DDD0] rounded-xl p-8 max-w-sm w-full text-center space-y-4">
          <span className="material-symbols-outlined text-3xl text-[#B91C1C]">error</span>
          <div className="space-y-1">
            <p className="text-base font-bold text-[#1F1B10]">Scan Failed</p>
            <p className="text-xs text-[#5B4B41]">{error}</p>
          </div>
          <button
            onClick={() => router.push('/scan')}
            className="w-full py-2.5 bg-[#B02F00] text-white font-semibold text-xs rounded-lg hover:bg-[#962800] transition-colors"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  return null;
}
