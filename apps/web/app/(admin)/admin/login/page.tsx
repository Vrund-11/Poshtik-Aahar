'use client';

import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';
import Link from 'next/link';

export default function AdminLoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    document.body.classList.add('auth-page-active');
    return () => {
      document.body.classList.remove('auth-page-active');
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError('Please fill in all fields.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      await login(email, password);
    } catch (err: any) {
      setError(err.message || 'Access denied or invalid credentials.');
      setLoading(false);
    }
  };

  return (
    <div className="auth-page min-h-screen w-full bg-[#FCF9F3] flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-1">
          <span className="text-2xl font-bold tracking-tight text-[#B02F00]">PostiKK Aaharr Admin</span>
          <p className="text-xs font-medium text-[#7C665B]">Platform Administration</p>
        </div>

        <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 sm:p-7 space-y-5">
          <div>
            <h1 className="text-xl font-bold text-[#1F1B10]">Admin Login</h1>
            <p className="text-xs text-[#5B4B41] mt-1">
              Manage partner restaurants, subscriptions, complaints, and platform metrics.
            </p>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-medium p-3 rounded-lg flex items-center gap-2">
              <span className="material-symbols-outlined text-base">error</span>
              <span>{error}</span>
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label className="block text-xs font-semibold text-[#5B4B41] mb-1.5" htmlFor="admin-email">
                Admin Email
              </label>
              <input
                id="admin-email"
                name="email"
                type="email"
                required
                placeholder="admin@foodmart.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-11 px-3.5 bg-white border border-[#DDD2C3] rounded-lg text-sm text-[#1F1B10] placeholder:text-[#9D8A81] focus:outline-none focus:border-[#B02F00]"
              />
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-[#5B4B41]" htmlFor="admin-password">
                  Password
                </label>
                <Link className="text-xs font-medium text-[#B02F00] hover:underline" href="/forgot-password">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  id="admin-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full h-11 pl-3.5 pr-11 bg-white border border-[#DDD2C3] rounded-lg text-sm text-[#1F1B10] placeholder:text-[#9D8A81] focus:outline-none focus:border-[#B02F00]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7C665B] hover:text-[#1F1B10] bg-transparent border-none p-1"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 bg-[#B02F00] hover:bg-[#962800] text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <span>{loading ? 'Verifying...' : 'Sign In'}</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </button>
          </form>
        </div>

        <p className="text-center text-[11px] text-[#8C766D]">© 2026 PostiKK Aaharr</p>
      </div>
    </div>
  );
}
