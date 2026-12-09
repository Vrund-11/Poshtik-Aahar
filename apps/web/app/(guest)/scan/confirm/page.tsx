'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useSessionStore } from '../../stores/sessionStore';

export default function ConfirmTableNumberPage() {
  const { activeSession, verifySession, regenerateCode, requestService } = useSessionStore();
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [selectedCode, setSelectedCode] = useState<number | null>(null);
  const [codes, setCodes] = useState<number[]>([]);
  const [timeLeft, setTimeLeft] = useState(165);
  const [verified, setVerified] = useState(false);

  useEffect(() => {
    if (activeSession?.verificationCodes) {
      setCodes(activeSession.verificationCodes);
    }
  }, [activeSession]);

  useEffect(() => {
    if (!activeSession) {
      router.push('/scan');
    }
  }, [activeSession, router]);

  useEffect(() => {
    if (timeLeft <= 0) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [timeLeft]);

  if (!activeSession) return null;

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const handleCodeSelection = async (code: number) => {
    setSelectedCode(code);
    setSubmitting(true);
    setError('');
    try {
      await verifySession(activeSession.id, code);
      setVerified(true);
      setTimeout(() => {
        router.push(`/dine-in/${activeSession.id}/menu`);
      }, 600);
    } catch (err: any) {
      setError(err.message || 'Wrong code — ask staff which number matches your table.');
      try {
        const freshCodes = await regenerateCode(activeSession.id);
        setCodes(freshCodes);
      } catch {}
      setSelectedCode(null);
      setSubmitting(false);
    }
  };

  const handleRegenerate = async () => {
    setError('');
    setInfoMsg('');
    try {
      const freshCodes = await regenerateCode(activeSession.id);
      setCodes(freshCodes);
      setTimeLeft(165);
      setInfoMsg('New verification code sent to staff counter.');
    } catch (err: any) {
      setError(err.message || 'Could not regenerate code');
    }
  };

  const handleCallServer = async () => {
    setInfoMsg('');
    try {
      await requestService('CALL_WAITER', `Need verify code at Table ${activeSession.tableNumber}`);
      setInfoMsg(`Waiter notified for Table ${activeSession.tableNumber}.`);
    } catch (err: any) {
      setError(err.message || 'Failed to notify staff');
    }
  };

  return (
    <div className="min-h-screen bg-[#FCF9F3] flex flex-col">
      {verified && (
        <div className="fixed inset-0 z-50 bg-[#B02F00] text-white flex flex-col items-center justify-center p-5 text-center space-y-2">
          <span className="material-symbols-outlined text-5xl">check_circle</span>
          <p className="text-xl font-bold">Table Verified</p>
          <p className="text-xs text-white/85">Opening menu...</p>
        </div>
      )}

      <header className="h-14 border-b border-[#E7DDD0] bg-white px-5 flex items-center justify-between">
        <Link href="/discover" className="text-lg font-bold text-[#B02F00]">
          PostiKK Aaharr
        </Link>
        <span className="text-xs font-semibold text-[#5B4B41] tabular-nums">
          Table {activeSession.tableNumber}
        </span>
      </header>

      <main className="flex-1 flex items-center justify-center p-5">
        <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 sm:p-8 max-w-md w-full space-y-5 text-center">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#B02F00] uppercase tracking-wider">Table Check</p>
            <h1 className="text-xl font-bold text-[#1F1B10]">
              {activeSession.restaurantName} · Table {activeSession.tableNumber}
            </h1>
            <p className="text-xs text-[#5B4B41]">
              Select the 2-digit code shown by staff counter ({formatTime(timeLeft)})
            </p>
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 text-xs font-medium p-3 rounded-lg">
              {error}
            </div>
          )}
          {infoMsg && (
            <div className="bg-[#FFF1EB] border border-[#E7DDD0] text-[#B02F00] text-xs font-medium p-3 rounded-lg">
              {infoMsg}
            </div>
          )}

          <div className="grid grid-cols-3 gap-3">
            {codes.map((code) => {
              const isSelected = selectedCode === code;
              return (
                <button
                  key={code}
                  onClick={() => handleCodeSelection(code)}
                  disabled={submitting}
                  className={`py-4 rounded-xl font-mono font-bold text-2xl border transition-colors tabular-nums ${
                    isSelected
                      ? 'bg-[#B02F00] text-white border-[#B02F00]'
                      : 'bg-[#FBF7EF] text-[#1F1B10] border-[#E7DDD0] hover:border-[#B02F00]'
                  }`}
                >
                  {code}
                </button>
              );
            })}
          </div>

          <div className="flex gap-2.5 pt-2 border-t border-[#EFE7DA]">
            <button
              onClick={handleRegenerate}
              className="flex-1 py-2.5 rounded-lg bg-[#FBF7EF] border border-[#E7DDD0] text-xs font-semibold text-[#1F1B10]"
            >
              Get New Code
            </button>
            <button
              onClick={handleCallServer}
              className="flex-1 py-2.5 rounded-lg bg-white border border-[#B02F00] text-xs font-semibold text-[#B02F00]"
            >
              Call Server
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
