'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@foodmart/shared';

export default function SetupRestaurant() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [plan, setPlan] = useState<'BASIC' | 'GROWTH'>('GROWTH');
  const [expiryDate, setExpiryDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    const futureDate = new Date();
    futureDate.setFullYear(futureDate.getFullYear() + 1);
    setExpiryDate(futureDate.toISOString().split('T')[0]);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    const diffTime = new Date(expiryDate).getTime() - Date.now();
    const planDurationDays = Math.max(1, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));
    try {
      const res: any = await api.post('/api/v1/admin/restaurants', {
        name,
        ownerName,
        ownerEmail,
        ownerPhone,
        plan,
        planDurationDays,
      });
      if (res.success) {
        setSuccessMsg(`Onboarded successfully! Temporary Password: ${res.data.owner.temporaryPassword}`);
        setName('');
        setOwnerName('');
        setOwnerEmail('');
        setOwnerPhone('');
        <Link href={`/admin/restaurants/${res.data.restaurant.id}`} className="text-xs font-semibold text-[#B02F00] underline">
          Open 4-Tab Setup & Menu Importer →
        </Link>
      } else {
        setErrorMsg(res.message || 'Failed to create restaurant.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 max-w-lg">
      <div>
        <Link href="/admin/restaurants" className="text-xs font-semibold text-[#5B4B41] hover:text-[#B02F00]">
          ← Back to Restaurants
        </Link>
        <h1 className="text-xl font-bold text-[#1F1B10] tracking-tight mt-1">New Restaurant Partner</h1>
        <p className="text-xs text-[#5B4B41]">Onboard an outlet onto PostiKK Aaharr.</p>
      </div>

      {errorMsg && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">{errorMsg}</div>}
      {successMsg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{successMsg}</div>}

      <form onSubmit={handleSubmit} className="bg-white border border-[#E7DDD0] rounded-xl p-5 space-y-4 text-xs">
        <div>
          <label className="font-semibold text-[#5B4B41] block mb-1">Restaurant Name *</label>
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Spice Garden" className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg" />
        </div>
        <div>
          <label className="font-semibold text-[#5B4B41] block mb-1">Owner Name *</label>
          <input required value={ownerName} onChange={(e) => setOwnerName(e.target.value)} placeholder="Full name" className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Owner Email *</label>
            <input required type="email" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} placeholder="owner@restaurant.in" className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg" />
          </div>
          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Owner Phone *</label>
            <input required type="tel" value={ownerPhone} onChange={(e) => setOwnerPhone(e.target.value)} placeholder="9876543210" className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg" />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Plan</label>
            <select value={plan} onChange={(e) => setPlan(e.target.value as any)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white">
              <option value="BASIC">Starter (₹0 Forever)</option>
              <option value="GROWTH">Growth (₹499/mo)</option>
            </select>
          </div>
          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Expiry Date *</label>
            <input required type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2 border-t border-[#EFE7DA]">
          <Link href="/admin/restaurants" className="px-4 py-2 rounded-lg border border-[#DDD2C3] font-semibold text-[#5B4B41]">Cancel</Link>
          <button type="submit" disabled={submitting} className="px-4 py-2 rounded-lg bg-[#B02F00] hover:bg-[#962800] text-white font-semibold">
            {submitting ? 'Creating...' : 'Create Restaurant'}
          </button>
        </div>
      </form>
    </div>
  );
}
