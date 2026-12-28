'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { api, setCookie } from '@foodmart/shared';

export default function RegisterRestaurantPage() {
  const [restaurantName, setRestaurantName] = useState('');
  const [cuisineType, setCuisineType] = useState('');
  const [address, setAddress] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    document.body.classList.add('auth-page-active');
    return () => document.body.classList.remove('auth-page-active');
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res: any = await api.post('/auth/restaurant/register', {
        restaurantName,
        cuisineType,
        address,
        ownerName,
        email,
        phone,
        password,
      });
      if (!res.success || !res.accessToken) {
        throw new Error(res.message || 'Registration could not be completed. Please try again.');
      }
      setCookie('staff_token', res.accessToken);
      window.location.href = '/owner/setup';
    } catch (err: any) {
      setError(err.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    'w-full h-10 bg-white border border-[#DDD2C3] rounded-lg px-3 text-sm text-[#1F1B10] placeholder:text-[#9D8A81] focus:outline-none focus:border-[#B02F00]';

  return (
    <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center p-5">
      <div className="w-full max-w-lg bg-white rounded-xl p-6 md:p-8 border border-[#E7DDD0] space-y-6">
        <div className="space-y-1">
          <Link href="/" className="text-xs font-semibold text-[#B02F00] hover:underline">
            ← PostiKK Aaharr Home
          </Link>
          <h1 className="text-2xl font-bold text-[#1F1B10] tracking-tight pt-1">
            Register Your Restaurant
          </h1>
          <p className="text-xs text-[#5B4B41]">
            Create your account, then finish your menu, tax and outlet setup before taking orders.
          </p>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-[#5B4B41] block mb-1">Restaurant Name *</label>
              <input
                required
                value={restaurantName}
                onChange={(e) => setRestaurantName(e.target.value)}
                placeholder="Spice Garden"
                className={inputClass}
              />
            </div>
            <div>
              <label className="font-semibold text-[#5B4B41] block mb-1">Cuisine Type</label>
              <input
                value={cuisineType}
                onChange={(e) => setCuisineType(e.target.value)}
                placeholder="North Indian, Cafe"
                className={inputClass}
              />
            </div>
          </div>

          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Branch Address *</label>
            <input
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="CG Road, Ahmedabad"
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-[#5B4B41] block mb-1">Owner Name *</label>
              <input
                required
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                placeholder="Rahul Patel"
                className={inputClass}
              />
            </div>
            <div>
              <label className="font-semibold text-[#5B4B41] block mb-1">Phone *</label>
              <input
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className={inputClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="font-semibold text-[#5B4B41] block mb-1">Owner Email *</label>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="owner@spicegarden.in"
                className={inputClass}
              />
            </div>
            <div>
              <label className="font-semibold text-[#5B4B41] block mb-1">Password *</label>
              <input
                required
                minLength={6}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 chars"
                className={inputClass}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 bg-[#B02F00] text-white rounded-lg font-semibold text-sm hover:bg-[#962800] disabled:opacity-50 transition-colors"
          >
            {loading ? 'Creating Restaurant...' : 'Create restaurant'}
          </button>
        </form>

        <p className="text-center text-xs text-[#5B4B41]">
          Already registered?{' '}
          <Link href="/login" className="text-[#B02F00] font-semibold hover:underline">
            Partner Login
          </Link>
        </p>
      </div>
    </div>
  );
}
