'use client';

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { api } from '@foodmart/shared';
import { Badge, Button } from '@/components/ui';

interface ReservationItem {
  id: string;
  status: string;
}

function SuccessPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const dateStr = searchParams.get('date') || '';
  const timeSlot = searchParams.get('time') || '';
  const guests = searchParams.get('guests') || '';
  const branchName = searchParams.get('branchName') || '';
  const fullName = searchParams.get('fullName') || 'Guest';
  const phone = searchParams.get('phone') || '';
  const notes = searchParams.get('notes') || '';
  const bookingRef = searchParams.get('ref') || '';

  const [dbStatus, setDbStatus] = useState<string>('PENDING');

  const pollReservationStatus = async () => {
    if (!bookingRef) return;
    try {
      const res: any = await api.get('/reservations/customer/my');
      if (res.success && Array.isArray(res.data)) {
        const found = res.data.find((item: ReservationItem) => item.id === bookingRef);
        if (found) setDbStatus(found.status);
      }
    } catch {}
  };

  useEffect(() => {
    pollReservationStatus();
    const interval = setInterval(pollReservationStatus, 5000);
    return () => clearInterval(interval);
  }, [bookingRef]);

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-lg mx-auto px-4 h-14 flex items-center justify-between">
          <span className="font-bold text-base text-[#B02F00]">PostiKK Aaharr</span>
          <button
            onClick={() => router.push('/discover')}
            className="p-1.5 rounded-lg bg-[#FBF7EF] border border-[#E7DDD0] text-[#5B4B41]"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
      </header>

      <main className="max-w-lg mx-auto px-4 pt-8 space-y-5">
        <div className="fm-card p-6 text-center space-y-3">
          <Badge
            tone={
              dbStatus === 'CONFIRMED' ? 'success' : dbStatus === 'PENDING' ? 'warning' : 'danger'
            }
          >
            {dbStatus}
          </Badge>
          <h1 className="text-xl font-bold text-[#1F1B10]">
            {dbStatus === 'CONFIRMED'
              ? 'Reservation Confirmed'
              : dbStatus === 'PENDING'
                ? 'Reservation Request Sent'
                : 'Booking Cancelled'}
          </h1>
          <p className="text-xs text-[#5B4B41] leading-relaxed">
            {dbStatus === 'CONFIRMED'
              ? 'Your table has been confirmed by the restaurant team.'
              : dbStatus === 'PENDING'
                ? `The manager is reviewing your request${phone ? ` and can reach you at ${phone}` : ''}.`
                : 'This reservation was cancelled or declined.'}
          </p>
        </div>

        <div className="fm-card p-5 space-y-2.5 text-xs">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#7C665B] border-b border-[#F0E7DA] pb-2">
            Booking Summary {bookingRef ? `· ${bookingRef.slice(-6).toUpperCase()}` : ''}
          </h2>
          {branchName && (
            <div className="flex justify-between">
              <span className="text-[#7C665B]">Branch</span>
              <span className="font-semibold text-[#1F1B10]">{branchName}</span>
            </div>
          )}
          {dateStr && (
            <div className="flex justify-between">
              <span className="text-[#7C665B]">Date</span>
              <span className="font-semibold text-[#1F1B10] tabular-nums">{dateStr}</span>
            </div>
          )}
          {timeSlot && (
            <div className="flex justify-between">
              <span className="text-[#7C665B]">Time</span>
              <span className="font-semibold text-[#1F1B10] tabular-nums">{timeSlot}</span>
            </div>
          )}
          {guests && (
            <div className="flex justify-between">
              <span className="text-[#7C665B]">Guests</span>
              <span className="font-semibold text-[#1F1B10] tabular-nums">{guests} people</span>
            </div>
          )}
          <div className="flex justify-between">
            <span className="text-[#7C665B]">Guest Name</span>
            <span className="font-semibold text-[#1F1B10]">{fullName}</span>
          </div>
          {notes && (
            <div className="flex justify-between pt-2 border-t border-[#F0E7DA]">
              <span className="text-[#7C665B]">Notes</span>
              <span className="text-[#5B4B41] italic">{notes}</span>
            </div>
          )}
        </div>

        <Button onClick={() => router.push('/discover')} className="w-full" size="lg">
          Back to Discover
        </Button>
      </main>
    </div>
  );
}

export default function ReservationSuccessPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#FCF9F3]" />}>
      <SuccessPageContent />
    </Suspense>
  );
}
