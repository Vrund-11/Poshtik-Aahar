'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ROLE_PERMISSION_TEMPLATES } from '@foodmart/shared';
import { useAuthStore } from '../../stores/authStore';
import { Button, PageHeader } from '@/components/ui';

export default function OwnerOnboardingQuizPage() {
  const router = useRouter();
  const refreshMe = useAuthStore((s) => s.refreshMe);

  const [placeType, setPlaceType] = useState<'CAFE_SNACKS' | 'CASUAL_DINEIN' | 'TAKEAWAY_CLOUD' | 'FINE_DINE'>('CASUAL_DINEIN');
  const [teamTemplate, setTeamTemplate] = useState<'SOLO_CAFE' | 'WAITER_KITCHEN' | 'FULL_TEAM'>('WAITER_KITCHEN');
  const [securityMode, setSecurityMode] = useState<'OPEN' | 'VERIFY_CODE' | 'PREPAID_FIRST'>('VERIFY_CODE');
  const [allowDineIn, setAllowDineIn] = useState(true);
  const [allowTakeaway, setAllowTakeaway] = useState(true);
  const [allowReservations, setAllowReservations] = useState(true);
  const [upiId, setUpiId] = useState('');
  const [gstPercent, setGstPercent] = useState(5);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res: any = await api.post('/owner/onboarding', {
        placeType,
        teamTemplate,
        securityMode,
        allowDineIn,
        allowTakeaway,
        allowReservations,
        upiId: upiId.trim(),
        gstPercent: Number(gstPercent),
      });
      if (!res?.success) throw new Error(res?.message || 'Setup failed');
      await refreshMe();
      router.push('/owner');
    } catch (err: any) {
      setError(err.message || 'Could not save setup defaults');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <PageHeader
        eyebrow="30-Second Outlet Setup"
        title="Configure Your Restaurant Defaults"
        subtitle="Answer 4 quick questions and we will configure team screens, GST, QR security, and modules automatically."
      />

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Q1 Place Type */}
        <div className="fm-card p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#1F1B10]">1. What kind of food business is this?</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
            {[
              { id: 'CAFE_SNACKS', label: 'Cafe / Snacks' },
              { id: 'CASUAL_DINEIN', label: 'Casual Dine-In' },
              { id: 'TAKEAWAY_CLOUD', label: 'Takeaway / Cloud' },
              { id: 'FINE_DINE', label: 'Fine Dining' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  const v = opt.id as typeof placeType;
                  setPlaceType(v);
                  if (v === 'CAFE_SNACKS') setTeamTemplate('SOLO_CAFE');
                  if (v === 'TAKEAWAY_CLOUD') {
                    setAllowDineIn(false);
                    setAllowTakeaway(true);
                    setSecurityMode('PREPAID_FIRST');
                  } else {
                    setAllowDineIn(true);
                  }
                }}
                className={`p-3 rounded-xl border text-left font-semibold transition-all ${
                  placeType === opt.id
                    ? 'border-[#B02F00] bg-[#FFF4EE] text-[#B02F00]'
                    : 'border-[#E7DDD0] bg-white text-[#1F1B10] hover:bg-[#FCF9F3]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Q2 Team Size Template */}
        <div className="fm-card p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#1F1B10]">2. How does your team operate?</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            {(['SOLO_CAFE', 'WAITER_KITCHEN', 'FULL_TEAM'] as const).map((key) => {
              const tpl = ROLE_PERMISSION_TEMPLATES[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTeamTemplate(key)}
                  className={`p-3.5 rounded-xl border text-left space-y-1 transition-all ${
                    teamTemplate === key
                      ? 'border-[#B02F00] bg-[#FFF4EE]'
                      : 'border-[#E7DDD0] bg-white hover:bg-[#FCF9F3]'
                  }`}
                >
                  <p className="font-bold text-[#1F1B10]">{tpl.label}</p>
                  <p className="text-[11px] text-[#7C665B]">{tpl.subtitle}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Q3 Security Mode */}
        <div className="fm-card p-5 space-y-3">
          <h3 className="text-sm font-bold text-[#1F1B10]">3. QR Ordering Security Mode</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            {[
              { id: 'OPEN', title: 'Open QR', desc: 'Scan and order directly with zero code verification' },
              { id: 'VERIFY_CODE', title: '2-Digit Verify (Recommended)', desc: 'Staff sees 2-digit table code to stop fake remote orders' },
              { id: 'PREPAID_FIRST', title: 'Prepaid Online First', desc: 'Customer pays via UPI/Razorpay before kitchen starts' },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSecurityMode(m.id as typeof securityMode)}
                className={`p-3.5 rounded-xl border text-left space-y-1 transition-all ${
                  securityMode === m.id
                    ? 'border-[#B02F00] bg-[#FFF4EE]'
                    : 'border-[#E7DDD0] bg-white hover:bg-[#FCF9F3]'
                }`}
              >
                <p className="font-bold text-[#1F1B10]">{m.title}</p>
                <p className="text-[11px] text-[#7C665B]">{m.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Q4 Services, GST, UPI */}
        <div className="fm-card p-5 space-y-4">
          <h3 className="text-sm font-bold text-[#1F1B10]">4. Services, UPI & GST Setup</h3>
          <div className="flex flex-wrap gap-3 text-xs">
            <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#E7DDD0] bg-white cursor-pointer">
              <input type="checkbox" checked={allowDineIn} onChange={(e) => setAllowDineIn(e.target.checked)} />
              Dine-In Tables & QR
            </label>
            <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#E7DDD0] bg-white cursor-pointer">
              <input type="checkbox" checked={allowTakeaway} onChange={(e) => setAllowTakeaway(e.target.checked)} />
              Takeaway & Prepaid Links
            </label>
            <label className="flex items-center gap-2 px-3 py-2 rounded-lg border border-[#E7DDD0] bg-white cursor-pointer">
              <input type="checkbox" checked={allowReservations} onChange={(e) => setAllowReservations(e.target.checked)} />
              Table Reservations
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div>
              <label className="block font-semibold text-[#5B4B41] mb-1">Restaurant UPI ID (Optional)</label>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g. spicegarden@okicici"
                className="w-full px-3 py-2 border border-[#DDD2C3] rounded-lg bg-white outline-none focus:border-[#B02F00]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#5B4B41] mb-1">GST Rate</label>
              <select
                value={gstPercent}
                onChange={(e) => setGstPercent(Number(e.target.value))}
                className="w-full px-3 py-2 border border-[#DDD2C3] rounded-lg bg-white outline-none focus:border-[#B02F00]"
              >
                <option value={0}>0% (Non-GST / Composition)</option>
                <option value={5}>5% (Standard Restaurant 2.5% + 2.5%)</option>
                <option value={18}>18% (Hotel / AC Bar)</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3">
          <Button type="submit" disabled={saving}>
            {saving ? 'Applying Defaults...' : 'Apply Setup & Go to Dashboard →'}
          </Button>
        </div>
      </form>
    </div>
  );
}
