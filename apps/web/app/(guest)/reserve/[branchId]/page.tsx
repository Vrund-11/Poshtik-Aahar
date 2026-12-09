'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@foodmart/shared';
import { Button } from '@/components/ui';

const TIME_SLOTS = ['18:00', '18:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30'];

interface DateChip {
  label: string;
  value: string;
  dayName: string;
  monthName: string;
}

export default function ReserveTablePage() {
  const { branchId } = useParams();
  const router = useRouter();

  const [branchName, setBranchName] = useState('');
  const [restaurantName, setRestaurantName] = useState('');
  const [partySize, setPartySize] = useState(2);
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedDateObj, setSelectedDateObj] = useState<DateChip | null>(null);
  const [selectedTimeSlot, setSelectedTimeSlot] = useState(TIME_SLOTS[0]);
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [availableDates, setAvailableDates] = useState<DateChip[]>([]);

  useEffect(() => {
    if (!branchId) return;
    api
      .get<any>('/restaurants')
      .then((res) => {
        if (res.success && Array.isArray(res.data)) {
          for (const rest of res.data) {
            const branch = rest.branches?.find((b: any) => b.id === branchId);
            if (branch) {
              setBranchName(branch.name);
              setRestaurantName(rest.name);
              break;
            }
          }
        }
      })
      .catch(() => {});

    const dates: DateChip[] = [];
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (let i = 0; i < 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() + i);
      dates.push({
        label: d.getDate().toString(),
        value: d.toISOString().split('T')[0],
        dayName: i === 0 ? 'Today' : days[d.getDay()],
        monthName: months[d.getMonth()],
      });
    }
    setAvailableDates(dates);
    setSelectedDate(dates[0].value);
    setSelectedDateObj(dates[0]);
  }, [branchId]);

  const handleConfirmReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res: any = await api.post('/reservations', {
        branchId,
        partySize,
        date: selectedDate,
        timeSlot: selectedTimeSlot,
        guestName: fullName.trim() || undefined,
        guestPhone: phone.replace(/\D/g, '').slice(-10) || undefined,
        notes,
      });

      if (res.success) {
        const dateStr = selectedDateObj
          ? `${selectedDateObj.dayName}, ${selectedDateObj.monthName} ${selectedDateObj.label}`
          : selectedDate;
        router.push(
          `/reserve/success?date=${encodeURIComponent(dateStr)}&time=${encodeURIComponent(
            selectedTimeSlot
          )}&guests=${partySize}&branchName=${encodeURIComponent(
            branchName
          )}&restaurantName=${encodeURIComponent(
            restaurantName
          )}&fullName=${encodeURIComponent(fullName || 'Guest')}&phone=${encodeURIComponent(
            phone
          )}&notes=${encodeURIComponent(notes)}&ref=${encodeURIComponent(res.data?.id || '')}`
        );
      } else {
        setError(res.message || 'Failed to book reservation.');
      }
    } catch (err: any) {
      setError(err.message || 'Failed to book reservation.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-2xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/discover" className="text-[#5B4B41] hover:text-[#1F1B10]">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <span className="font-bold text-base text-[#B02F00]">PostiKK Aaharr</span>
          </div>
          <span className="text-xs font-semibold text-[#5B4B41]">{restaurantName}</span>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-4 pt-6 space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1B10] tracking-tight">Reserve a Table</h1>
          <p className="text-xs text-[#5B4B41] mt-0.5">
            {restaurantName || 'Partner Outlet'}
            {branchName ? ` · ${branchName}` : ''}
          </p>
        </div>

        <form onSubmit={handleConfirmReservation} className="fm-card p-5 space-y-5 text-xs">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg font-semibold">
              {error}
            </div>
          )}

          {/* Guests */}
          <div className="flex items-center justify-between border-b border-[#F0E7DA] pb-4">
            <div>
              <p className="font-semibold text-[#1F1B10]">Party Size</p>
              <p className="text-[#7C665B]">Number of diners</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setPartySize(Math.max(1, partySize - 1))}
                className="w-8 h-8 rounded-lg border border-[#DDD2C3] bg-white font-bold"
              >
                −
              </button>
              <span className="font-bold text-base tabular-nums w-6 text-center">{partySize}</span>
              <button
                type="button"
                onClick={() => setPartySize(partySize + 1)}
                className="w-8 h-8 rounded-lg border border-[#DDD2C3] bg-white font-bold"
              >
                +
              </button>
            </div>
          </div>

          {/* Date */}
          <div className="space-y-2">
            <label className="font-semibold text-[#5B4B41] block">Select Date</label>
            <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
              {availableDates.map((d) => {
                const active = selectedDate === d.value;
                return (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => {
                      setSelectedDate(d.value);
                      setSelectedDateObj(d);
                    }}
                    className={`py-2 px-1 rounded-lg border text-center transition-colors ${
                      active
                        ? 'bg-[#B02F00] text-white border-[#B02F00]'
                        : 'bg-[#FCF9F3] border-[#E7DDD0] text-[#1F1B10]'
                    }`}
                  >
                    <span className="block text-[10px] opacity-80">{d.dayName}</span>
                    <span className="block text-sm font-bold tabular-nums">{d.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time */}
          <div className="space-y-2">
            <label className="font-semibold text-[#5B4B41] block">Select Time Slot</label>
            <div className="grid grid-cols-4 gap-2">
              {TIME_SLOTS.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setSelectedTimeSlot(slot)}
                  className={`py-2 rounded-lg border font-semibold tabular-nums transition-colors ${
                    selectedTimeSlot === slot
                      ? 'bg-[#B02F00] text-white border-[#B02F00]'
                      : 'bg-white border-[#DDD2C3] text-[#1F1B10]'
                  }`}
                >
                  {slot}
                </button>
              ))}
            </div>
          </div>

          {/* Contact */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#F0E7DA]">
            <div>
              <label className="font-semibold text-[#5B4B41] block mb-1">Full Name *</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                placeholder="Your Name"
              />
            </div>
            <div>
              <label className="font-semibold text-[#5B4B41] block mb-1">Phone *</label>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                placeholder="9876543210"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="font-semibold text-[#5B4B41] block mb-1">Email *</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                placeholder="guest@example.com"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="font-semibold text-[#5B4B41] block mb-1">Special Requests</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full p-3 bg-white border border-[#DDD2C3] rounded-lg resize-none"
                placeholder="Window seating, high chair, celebration note..."
              />
            </div>
          </div>

          <Button type="submit" disabled={submitting} className="w-full" size="lg">
            {submitting ? 'Confirming...' : 'Confirm Reservation'}
          </Button>
        </form>
      </main>
    </div>
  );
}
