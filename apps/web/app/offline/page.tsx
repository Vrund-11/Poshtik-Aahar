'use client';

import React from 'react';
import Link from 'next/link';

export default function OfflineFallbackPage() {
  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-[#E7DDD0] rounded-2xl p-6 space-y-4 text-center shadow-sm">
        <span className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-amber-50 text-amber-800 border border-amber-200 mx-auto">
          <span className="material-symbols-outlined text-2xl">wifi_off</span>
        </span>
        <h1 className="text-lg font-bold text-[#1F1B10]">You are currently offline</h1>
        <p className="text-xs text-[#5B4B41] leading-relaxed">
          PostiKK Aaharr Counter POS and Floor Billing keep working offline using local IndexedDB
          storage. Queued orders and settlements will sync automatically as soon as Wi-Fi returns.
        </p>
        <div className="flex flex-wrap justify-center gap-2 pt-2">
          <Link
            href="/pos"
            className="px-4 py-2 rounded-lg bg-[#B02F00] text-white text-xs font-semibold"
          >
            Open Counter POS
          </Link>
          <Link
            href="/manager"
            className="px-4 py-2 rounded-lg border border-[#DDD2C3] bg-white text-[#1F1B10] text-xs font-semibold"
          >
            Open Floor Plan
          </Link>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2 rounded-lg bg-[#EFE7D8] text-[#1F1B10] text-xs font-semibold"
          >
            Retry Connection
          </button>
        </div>
      </div>
    </div>
  );
}
