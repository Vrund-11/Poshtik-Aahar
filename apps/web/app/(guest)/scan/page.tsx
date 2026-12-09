'use client';

import React, { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useSessionStore } from '../stores/sessionStore';

export default function ScanQRPage() {
  const { initiateSession } = useSessionStore();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [otp, setOtp] = useState<string[]>(Array(6).fill(''));
  const [manualCode, setManualCode] = useState('');
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const handleOtpChange = (element: HTMLInputElement, index: number) => {
    const val = element.value;
    const nextOtp = [...otp];
    nextOtp[index] = val.substring(val.length - 1);
    setOtp(nextOtp);
    if (val && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    if (e.key === 'Backspace' && !otp[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handleScan = async (qrContent: string) => {
    const clean = qrContent.trim();
    if (!clean) return;
    setLoading(true);
    setError('');
    try {
      await initiateSession(clean);
      router.push('/scan/confirm');
    } catch (err: any) {
      setError(err.message || 'Failed to find table QR. Check the table code and try again.');
      setLoading(false);
    }
  };

  const handleSubmitOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = otp.join('').trim() || manualCode.trim();
    if (code.length < 2) {
      setError('Please enter your table code.');
      return;
    }
    await handleScan(code);
  };

  return (
    <div className="min-h-screen bg-[#FCF9F3] flex flex-col">
      <header className="h-14 border-b border-[#E7DDD0] bg-white px-5 flex items-center justify-between">
        <Link href="/discover" className="text-lg font-bold text-[#B02F00]">
          PostiKK Aaharr
        </Link>
        <Link href="/discover" className="text-xs font-semibold text-[#5B4B41] hover:text-[#1F1B10]">
          Close
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center p-5">
        <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 sm:p-8 max-w-md w-full space-y-6">
          <div className="space-y-1 text-center">
            <span className="material-symbols-outlined text-3xl text-[#B02F00]">qr_code_scanner</span>
            <h1 className="text-xl font-bold text-[#1F1B10]">Enter Table Code</h1>
            <p className="text-xs text-[#5B4B41]">
              Point your phone camera at the table QR or enter the code printed below it.
            </p>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-medium p-3 rounded-lg text-center">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmitOtp} className="space-y-4">
            <div className="flex justify-center gap-2">
              {otp.map((digit, index) => (
                <input
                  key={index}
                  ref={(el) => {
                    inputRefs.current[index] = el;
                  }}
                  maxLength={1}
                  type="text"
                  value={digit}
                  onChange={(e) => handleOtpChange(e.target, index)}
                  onKeyDown={(e) => handleOtpKeyDown(e, index)}
                  className="w-10 h-12 rounded-lg bg-white border border-[#DDD2C3] text-center font-mono text-lg font-bold text-[#1F1B10] focus:border-[#B02F00] focus:outline-none uppercase"
                />
              ))}
            </div>

            <div className="relative flex items-center gap-2 text-xs">
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Enter 5-char Table Code (e.g. 4829K) or paste QR code..."
                className="flex-1 h-10 bg-white border border-[#DDD2C3] rounded-lg px-3 text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 bg-[#B02F00] hover:bg-[#962800] text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
            >
              {loading ? 'Connecting...' : 'Open Table Menu'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
