'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';

interface TourStepInfo {
  title: string;
  tip: string;
  highlights: string[];
}

const TOUR_CONTENT: Record<string, TourStepInfo> = {
  '/owner': {
    title: 'Owner Control Tower',
    tip: 'Switch Dine-In, Takeaway, Reservations or Pause New QR orders anytime from one screen.',
    highlights: [
      'Use Panic QR Pause during peak rush without turning off counter POS.',
      'Re-run the 30-sec Setup Quiz anytime to change team permissions.',
    ],
  },
  '/pos': {
    title: 'Fast Counter POS & Prepaid Links',
    tip: 'Take Dine-In rounds (even for messy-hands guests) or send a Prepaid Takeaway link to WhatsApp calls.',
    highlights: [
      'Click "Send Prepaid Link" to share a payment-first takeaway link.',
      'Select an occupied table to punch Round 2 synced live to guest phones.',
    ],
  },
  '/manager': {
    title: 'Live Floor & Bill Settle Desk',
    tip: 'Approve 2-digit table codes, tap + Add Round for waiters, look up FM-XXXX loyalty codes & print receipts.',
    highlights: [
      'Food Ready banner flashes as soon as kitchen marks any round ready.',
      'Settle Drawer can look up active FM-XXXX reward codes by customer phone.',
    ],
  },
  '/kitchen': {
    title: 'Kitchen Display (KDS)',
    tip: '1-tap Start Cooking -> Ready. Marks pickup banner for waiters & updates customer tracking live.',
    highlights: [
      'Round numbers & cooking notes are highlighted per KOT.',
      'Use Dish ON/OFF permission if kitchen runs out of stock mid-service.',
    ],
  },
  '/owner/menu': {
    title: 'Smart Menu & Domino’s Switches',
    tip: 'Flip entire categories ON/OFF (e.g. Breakfast vs Dinner) or import menus with AI Paste + Free Photos.',
    highlights: [
      'Click "Import / Paste AI Menu" to use free ChatGPT/Gemini prompts + Wikimedia photos.',
      'Changes push live to customer QR menus immediately.',
    ],
  },
  '/owner/staff': {
    title: 'Team Access & Role Controls',
    tip: 'Pick a 1-click template (Solo Cafe / Waiter+Kitchen / Full Team) or customize toggles per role & staff member.',
    highlights: [
      'Share staff logins in 1 tap on WhatsApp.',
      'Control exactly who can Void KOTs, Settle Bills, or toggle Stock.',
    ],
  },
  '/owner/offers': {
    title: 'Redeem-Code Loyalty & Combos',
    tip: 'Set Spend >= Rs 3000 deals, Visit Stamps, 4x Same Dish rewards — no SMS OTP or forgotten PINs.',
    highlights: [
      'Guests get single-use FM-XXXX codes on their WhatsApp bill.',
      'Auto-applies best reward with 1-tap Swap/Remove.',
    ],
  },
  '/owner/analytics': {
    title: 'Growth & Dish Rating Insights',
    tip: 'See your Stars, Fix Now complaints, Hidden Gems, and Dead Weight dishes side by side.',
    highlights: [
      '1-2 star verified eater ratings auto-tag issues like Cold or Salty.',
      'Channel breakdown compares QR vs Counter vs Takeaway revenue.',
    ],
  },
};

export function HelpTour({
  forceOpen,
  onCloseForce,
}: {
  forceOpen: boolean;
  onCloseForce: () => void;
}) {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);

  const matchedKey =
    Object.keys(TOUR_CONTENT)
      .sort((a, b) => b.length - a.length)
      .find((k) => pathname === k || pathname.startsWith(`${k}/`)) || '';

  const info = matchedKey ? TOUR_CONTENT[matchedKey] : null;

  useEffect(() => {
    if (!matchedKey || typeof window === 'undefined') {
      setVisible(false);
      return;
    }
    if (forceOpen) {
      setVisible(true);
      return;
    }
    if (localStorage.getItem('foodmart_tours_skip_all') === '1') {
      setVisible(false);
      return;
    }
    const seenRaw = localStorage.getItem('foodmart_tours_seen') || '{}';
    try {
      const seen = JSON.parse(seenRaw);
      setVisible(!seen[matchedKey]);
    } catch {
      setVisible(true);
    }
  }, [matchedKey, forceOpen]);

  if (!visible || !info) return null;

  const dismissThis = () => {
    if (typeof window !== 'undefined' && matchedKey) {
      try {
        const seen = JSON.parse(localStorage.getItem('foodmart_tours_seen') || '{}');
        seen[matchedKey] = true;
        localStorage.setItem('foodmart_tours_seen', JSON.stringify(seen));
      } catch {}
    }
    setVisible(false);
    onCloseForce();
  };

  const skipAll = () => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('foodmart_tours_skip_all', '1');
    }
    setVisible(false);
    onCloseForce();
  };

  return (
    <div className="mb-4 rounded-xl border border-[#F2C6B0] bg-[#FFF8F3] px-4 py-3 flex flex-wrap items-start justify-between gap-3 shadow-sm">
      <div className="space-y-1 min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded bg-[#B02F00] text-white text-[10px] font-bold uppercase tracking-wider">
            Quick Tip
          </span>
          <h4 className="text-xs font-bold text-[#1F1B10]">{info.title}</h4>
        </div>
        <p className="text-xs text-[#5B4B41]">{info.tip}</p>
        <ul className="text-[11px] text-[#7C665B] list-disc pl-4 space-y-0.5 pt-0.5">
          {info.highlights.map((h) => (
            <li key={h}>{h}</li>
          ))}
        </ul>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={skipAll}
          className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[#7C665B] hover:text-[#1F1B10]"
        >
          Skip All Tours
        </button>
        <button
          type="button"
          onClick={dismissThis}
          className="px-3 py-1.5 rounded-lg bg-[#B02F00] text-white text-[11px] font-semibold hover:bg-[#962800]"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
