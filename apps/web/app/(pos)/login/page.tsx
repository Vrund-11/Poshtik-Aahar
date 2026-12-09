'use client';

import React, { useState, useEffect } from 'react';
import { useAuthStore } from '../stores/authStore';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginStaffSchema } from '@foodmart/shared';
import { useRouter } from 'next/navigation';

type LoginFormValues = typeof loginStaffSchema._input;

export default function PartnerLoginPage() {
  const { login, user } = useAuthStore();
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginStaffSchema),
    defaultValues: { email: '', password: '' },
  });

  const handleRouteRedirect = (role: string) => {
    if (role === 'ADMIN') {
      window.location.href = '/admin';
    } else if (role === 'OWNER') {
      router.push('/owner');
    } else if (role === 'MANAGER') {
      router.push('/manager');
    } else if (role === 'CASHIER' || role === 'WAITER') {
      router.push('/pos');
    } else if (role === 'CHEF') {
      router.push('/kitchen');
    }
  };

  useEffect(() => {
    document.body.classList.add('auth-page-active');
    if (user) {
      handleRouteRedirect(user.role);
    }
    return () => {
      document.body.classList.remove('auth-page-active');
    };
  }, [user]);

  const onSubmit = async (data: LoginFormValues) => {
    setError('');
    setLoading(true);
    try {
      await login(data.email, data.password);
    } catch (err: any) {
      setError(err.message || 'Invalid email or password.');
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
          <p className="text-xs font-medium text-[#7C665B]">Restaurant Operating System</p>
        </div>

        <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 sm:p-7 space-y-5">
          <div>
            <h1 className="text-xl font-bold text-[#1F1B10]">Partner Login</h1>
            <p className="text-xs text-[#5B4B41] mt-1">Sign in to access Floor Plan, POS, Kitchen or Owner console.</p>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-medium p-3 rounded-lg flex items-center gap-2">
              <span className="material-symbols-outlined text-base">error</span>
              <span>{error}</span>
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit(onSubmit)}>
            <div>
              <label className="block text-xs font-semibold text-[#5B4B41] mb-1.5" htmlFor="email">
                Email Address
              </label>
              <input
                id="email"
                type="email"
                placeholder="owner@restaurant.in"
                className="w-full h-11 px-3.5 bg-white border border-[#DDD2C3] rounded-lg text-sm text-[#1F1B10] placeholder:text-[#9D8A81] focus:outline-none focus:border-[#B02F00]"
                {...register('email')}
              />
              {errors.email && (
                <p className="text-xs text-red-600 font-medium mt-1">{errors.email.message}</p>
              )}
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-[#5B4B41]" htmlFor="password">
                  Password
                </label>
                <Link className="text-xs font-medium text-[#B02F00] hover:underline" href="/forgot-password">
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  className="w-full h-11 pl-3.5 pr-11 bg-white border border-[#DDD2C3] rounded-lg text-sm text-[#1F1B10] placeholder:text-[#9D8A81] focus:outline-none focus:border-[#B02F00]"
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7C665B] hover:text-[#1F1B10] bg-transparent border-none p-1"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
              {errors.password && (
                <p className="text-xs text-red-600 font-medium mt-1">{errors.password.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 bg-[#B02F00] hover:bg-[#962800] text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <span>{loading ? 'Signing in...' : 'Sign In'}</span>
              <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
            </button>
          </form>

          <div className="pt-4 border-t border-[#EFE7DA] flex items-center justify-between text-xs text-[#5B4B41]">
            <span>New outlet?</span>
            <Link href="/register" className="font-semibold text-[#B02F00] hover:underline">
              Register Free →
            </Link>
          </div>
        </div>

        <p className="text-center text-[11px] text-[#8C766D]">© 2026 PostiKK Aaharr</p>
      </div>
    </div>
  );
}
