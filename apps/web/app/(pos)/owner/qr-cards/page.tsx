'use client';

import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '@foodmart/shared';

interface TableCard {
  id: string;
  number: number;
  capacity: number;
  qrCode: string;
  shortCode?: string | null;
  floorName: string;
  branchName: string;
  dataUrl: string;
}

export default function QrCardsPage() {
  const [cards, setCards] = useState<TableCard[]>([]);
  const [loading, setLoading] = useState(true);

  const customerBaseUrl = (typeof window !== 'undefined' ? window.location.origin : (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3000'));

  useEffect(() => {
    const loadTables = async () => {
      try {
        const bRes: any = await api.get('/owner/branches');
        const list: TableCard[] = [];
        for (const b of bRes.data || []) {
          const fRes: any = await api.get(`/owner/branches/${b.id}/floors`);
          for (const f of fRes.data || []) {
            const tRes: any = await api.get(`/owner/floors/${f.id}/tables`);
            for (const t of tRes.data || []) {
              const url = `${customerBaseUrl}/t/${t.qrCode}`;
              const dataUrl = await QRCode.toDataURL(url, { width: 220, margin: 1 });
              list.push({
                id: t.id,
                number: t.number,
                capacity: t.capacity,
                qrCode: t.qrCode,
                shortCode: t.shortCode,
                floorName: f.name,
                branchName: b.name,
                dataUrl,
              });
            }
          }
        }
        setCards(list);
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    loadTables();
  }, [customerBaseUrl]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between items-center gap-3 print:hidden">
        <div>
          <p className="text-xs font-medium text-[#7C665B]">Table Ordering</p>
          <h1 className="text-2xl font-bold text-[#1F1B10] tracking-tight">Table QR Standees</h1>
          <p className="text-xs text-[#5B4B41] mt-0.5">
            Print and place on each table — opens directly in the guest&apos;s phone browser.
          </p>
        </div>
        <button
          onClick={() => window.print()}
          className="fm-btn px-4 py-2 bg-[#B02F00] hover:bg-[#962800] text-white rounded-lg text-xs font-semibold"
        >
          Print All QR Cards
        </button>
      </div>

      {loading ? (
        <div className="h-64 bg-[#EFE7D8] rounded-xl animate-pulse" />
      ) : cards.length === 0 ? (
        <div className="fm-card p-10 text-center text-sm text-[#7C665B]">
          No tables created yet. Add branches, floors, and tables under Branches & Floor.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {cards.map((card) => (
            <div
              key={card.id}
              className="bg-white text-[#1F1B10] border border-[#1F1B10] rounded-xl p-6 text-center space-y-3 break-inside-avoid"
            >
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#5B4B41]">
                {card.branchName} · {card.floorName}
              </p>
              <h3 className="font-mono font-bold text-2xl tabular-nums">
                Table T-{String(card.number).padStart(2, '0')}
              </h3>
              <img src={card.dataUrl} alt={`Table ${card.number} QR`} className="mx-auto w-44 h-44" />
              <div className="px-3 py-1.5 rounded-lg bg-[#FCF9F3] border border-[#DDD2C3] inline-block">
                <p className="text-[10px] font-semibold text-[#7C665B] uppercase">Camera Not Working? Visit /scan</p>
                <p className="font-mono font-bold text-sm text-[#1F1B10] tracking-wider">
                  Code: {card.shortCode || card.qrCode.slice(0, 6).toUpperCase()}
                </p>
              </div>
              <p className="font-semibold text-xs text-[#B02F00] uppercase tracking-wider">
                Scan to Order & Pay
              </p>
              <p className="text-[11px] text-[#7C665B]">No app install · Direct 0% UPI</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
