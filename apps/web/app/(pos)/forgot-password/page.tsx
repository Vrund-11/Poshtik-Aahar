'use client';

import React, { useState, useEffect } from 'react';
import { api } from '@foodmart/shared';
import Link from 'next/link';

export default function PartnerForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    document.body.classList.add('auth-page-active');
    return () => {
      document.body.classList.remove('auth-page-active');
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;

    setLoading(true);
    setError('');
    try {
      const res: any = await api.post('/api/v1/auth/forgot-password', { email });
      if (res && res.success) {
        setSuccess(true);
      } else {
        setError(res.message || 'Failed to request reset link.');
      }
    } catch (err: any) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page min-h-screen w-full bg-[#FCF9F3] flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-1">
          <Link href="/" className="text-2xl font-bold tracking-tight text-[#B02F00]">
            PostiKK Aaharr
          </Link>
          <p className="text-xs font-medium text-[#7C665B]">Partner Account Recovery</p>
        </div>

        <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 sm:p-7 space-y-5">
          <div>
            <h1 className="text-xl font-bold text-[#1F1B10]">Forgot Password</h1>
            <p className="text-xs text-[#5B4B41] mt-1">
              Enter your registered restaurant email to receive a reset link.
            </p>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-medium p-3 rounded-lg">
              {error}
            </div>
          )}

          {success && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium p-3 rounded-lg">
              Reset link sent if that email is registered. Link expires in 5 minutes.
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label className="block text-xs font-semibold text-[#5B4B41] mb-1.5" htmlFor="email">
                Restaurant Email
              </label>
              <input
                id="email"
                type="email"
                required
                placeholder="owner@restaurant.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-11 px-3.5 bg-white border border-[#DDD2C3] rounded-lg text-sm text-[#1F1B10] placeholder:text-[#9D8A81] focus:outline-none focus:border-[#B02F00]"
              />
            </div>

            <button
              type="submit"
              disabled={loading || success}
              className="w-full h-11 bg-[#B02F00] hover:bg-[#962800] text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60"
            >
              {loading ? 'Sending...' : success ? 'Link Sent' : 'Send Reset Link'}
            </button>
          </form>

          <div className="pt-3 border-t border-[#EFE7DA] text-center">
            <Link className="text-xs font-semibold text-[#5B4B41] hover:text-[#B02F00]" href="/login">
              ← Back to Partner Login
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
