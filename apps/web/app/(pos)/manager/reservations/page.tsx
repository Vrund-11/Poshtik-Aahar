'use client';

import React, { useState, useEffect } from 'react';
import { api } from '@foodmart/shared';
import { Badge, Button, EmptyState, PageHeader, StatCard } from '@/components/ui';

interface Reservation {
  id: string;
  partySize: number;
  date: string;
  timeSlot: string;
  status: 'PENDING' | 'CONFIRMED' | 'CANCELLED' | 'COMPLETED' | 'NO_SHOW';
  notes?: string;
  guestName?: string | null;
  guestPhone?: string | null;
  customer?: {
    name: string;
    phone: string;
    email?: string | null;
  } | null;
}

interface Branch {
  id: string;
  name: string;
}

export default function ReservationsBoard() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [activeTab, setActiveTab] = useState<'ALL' | 'PENDING' | 'CONFIRMED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    api
      .get<any>('/api/v1/owner/branches')
      .then((res) => {
        if (res.success && Array.isArray(res.data) && res.data.length > 0) {
          setBranches(res.data);
          setSelectedBranch(res.data[0]);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const fetchReservations = async () => {
    if (!selectedBranch) return;
    setLoading(true);
    try {
      const res: any = await api.get(`/api/v1/reservations/${selectedBranch.id}?date=${selectedDate}`);
      if (res.success && res.data) setReservations(res.data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReservations();
  }, [selectedBranch, selectedDate]);

  const handleUpdateStatus = async (id: string, status: Reservation['status']) => {
    const res: any = await api.patch(`/api/v1/reservations/${id}/status`, { status });
    if (res.success) fetchReservations();
  };

  const filteredReservations = reservations.filter((r) => {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      const cName = (r.customer?.name || r.guestName || '').toLowerCase();
      const cPhone = r.customer?.phone || r.guestPhone || '';
      if (!cName.includes(q) && !cPhone.includes(q) && !r.timeSlot.includes(q)) {
        return false;
      }
    }
    if (activeTab === 'PENDING') return r.status === 'PENDING';
    if (activeTab === 'CONFIRMED') return r.status === 'CONFIRMED';
    return true;
  });

  const totalCovers = reservations
    .filter((r) => !['CANCELLED', 'NO_SHOW'].includes(r.status))
    .reduce((s, r) => s + r.partySize, 0);
  const pendingCount = reservations.filter((r) => r.status === 'PENDING').length;
  const confirmedCount = reservations.filter((r) => r.status === 'CONFIRMED').length;

  const daysWindow = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - 1 + i);
    return d;
  });

  const statusTone = (status: Reservation['status']) => {
    if (status === 'CONFIRMED' || status === 'COMPLETED') return 'success';
    if (status === 'PENDING') return 'warning';
    if (status === 'CANCELLED' || status === 'NO_SHOW') return 'danger';
    return 'neutral';
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Guest Bookings"
        title="Table Reservations"
        subtitle="Confirm upcoming table requests, track covers, and manage daily bookings."
        actions={
          <>
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search guest or time..."
              className="h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg text-xs outline-none focus:border-[#B02F00]"
            />
            {branches.length > 0 && (
              <select
                value={selectedBranch?.id || ''}
                onChange={(e) => {
                  const b = branches.find((x) => x.id === e.target.value);
                  if (b) setSelectedBranch(b);
                }}
                className="h-9 bg-white border border-[#DDD2C3] rounded-lg px-3 text-xs font-semibold text-[#1F1B10] outline-none"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
          </>
        }
      />

      <div className="grid grid-cols-3 gap-4">
        <StatCard label="Bookings on Date" value={reservations.length} icon="event" hint={`${totalCovers} expected covers`} />
        <StatCard label="Pending Review" value={pendingCount} icon="pending_actions" valueClassName="text-[#B45309]" hint="Needs host confirmation" />
        <StatCard label="Confirmed" value={confirmedCount} icon="check_circle" valueClassName="text-[#15803D]" hint="Ready for arrival" />
      </div>

      {/* Date Strip & Filter Tabs */}
      <div className="fm-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {daysWindow.map((d) => {
            const iso = d.toISOString().split('T')[0];
            const active = iso === selectedDate;
            return (
              <button
                key={iso}
                onClick={() => setSelectedDate(iso)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold tabular-nums transition-colors ${
                  active
                    ? 'bg-[#B02F00] text-white'
                    : 'bg-[#FCF9F3] border border-[#E7DDD0] text-[#5B4B41] hover:text-[#1F1B10]'
                }`}
              >
                {d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' })}
              </button>
            );
          })}
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="h-8 px-2.5 bg-white border border-[#DDD2C3] rounded-lg text-xs tabular-nums"
          />
        </div>

        <div className="inline-flex bg-[#EFE7D8] p-1 rounded-lg text-xs font-semibold">
          {(['ALL', 'PENDING', 'CONFIRMED'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3 py-1 rounded-md transition-colors ${
                activeTab === tab
                  ? 'bg-white text-[#1F1B10] shadow-sm'
                  : 'text-[#5B4B41] hover:text-[#1F1B10]'
              }`}
            >
              {tab === 'ALL' ? 'All' : tab === 'PENDING' ? 'Pending' : 'Confirmed'}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 bg-[#EFE7D8] rounded-xl" />
          ))}
        </div>
      ) : filteredReservations.length === 0 ? (
        <EmptyState
          icon="event_busy"
          title="No reservations for selected date"
          description="Pick another date or wait for online guest table bookings."
        />
      ) : (
        <div className="space-y-2.5">
          {filteredReservations.map((r) => (
            <div
              key={r.id}
              className="fm-card p-4 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-semibold text-[#1F1B10]">{r.customer?.name || r.guestName || 'Guest'}</h3>
                  <Badge tone={statusTone(r.status) as any}>{r.status}</Badge>
                </div>
                <p className="text-xs text-[#7C665B] tabular-nums">
                  {r.customer?.phone || r.guestPhone || 'No phone'} · Party of {r.partySize}
                  {r.notes ? ` · "${r.notes}"` : ''}
                </p>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono font-bold text-sm text-[#1F1B10] bg-[#FBF7EF] border border-[#E7DDD0] px-2.5 py-1 rounded-md tabular-nums">
                  {r.timeSlot}
                </span>
                {(r.customer?.phone || r.guestPhone) && (
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={`https://wa.me/91${(r.customer?.phone || r.guestPhone || '').replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(
                      `Hi ${r.customer?.name || r.guestName || 'Guest'}, your table reservation for ${r.partySize} at ${r.timeSlot} on ${selectedDate} is confirmed!`
                    )}`}
                    className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-semibold"
                  >
                    WhatsApp
                  </a>
                )}

                {r.status === 'PENDING' && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleUpdateStatus(r.id, 'CANCELLED')}
                    >
                      Decline
                    </Button>
                    <Button size="sm" onClick={() => handleUpdateStatus(r.id, 'CONFIRMED')}>
                      Confirm
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
