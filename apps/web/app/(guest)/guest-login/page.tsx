'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { loginCustomerSchema } from '@foodmart/shared';
import { useAuthStore } from '../stores/authStore';

type LoginFormValues = typeof loginCustomerSchema._input;

export default function LoginPage() {
  const { login } = useAuthStore();
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginCustomerSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (data: LoginFormValues) => {
    setError('');
    setSubmitting(true);
    try {
      await login(data.email, data.password);
    } catch (err: any) {
      setError(err.message || 'Invalid email or password');
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page min-h-screen w-full bg-[#FCF9F3] flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-1">
          <Link href="/discover" className="text-2xl font-bold tracking-tight text-[#B02F00]">
            PostiKK Aaharr
          </Link>
          <p className="text-xs font-medium text-[#7C665B]">Guest Dining & Rewards</p>
        </div>

        <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 sm:p-7 space-y-5">
          <div>
            <h1 className="text-xl font-bold text-[#1F1B10]">Welcome back</h1>
            <p className="text-xs text-[#5B4B41] mt-1">Sign in to view your orders, reservations, and stamps.</p>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-medium p-3 rounded-lg">
              {error}
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit(onSubmit)}>
            <div>
              <label className="block text-xs font-semibold text-[#5B4B41] mb-1.5" htmlFor="guest-email">
                Email Address
              </label>
              <input
                id="guest-email"
                type="email"
                placeholder="you@example.com"
                className="w-full h-11 px-3.5 bg-white border border-[#DDD2C3] rounded-lg text-sm"
                {...register('email')}
              />
              {errors.email && <p className="text-xs text-red-600 mt-1">{errors.email.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#5B4B41] mb-1.5" htmlFor="guest-password">
                Password
              </label>
              <div className="relative">
                <input
                  id="guest-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  className="w-full h-11 pl-3.5 pr-11 bg-white border border-[#DDD2C3] rounded-lg text-sm"
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#7C665B] bg-transparent border-none p-1"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {showPassword ? 'visibility_off' : 'visibility'}
                  </span>
                </button>
              </div>
              {errors.password && <p className="text-xs text-red-600 mt-1">{errors.password.message}</p>}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 bg-[#B02F00] hover:bg-[#962800] text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-60"
            >
              {submitting ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <div className="pt-4 border-t border-[#EFE7DA] text-center text-xs text-[#5B4B41]">
            Don&apos;t have an account?{' '}
            <Link className="text-[#B02F00] font-semibold hover:underline" href="/guest-register">
              Register
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
