'use client';

import React, { useState, useEffect } from 'react';
import { api } from '@foodmart/shared';
import { useQueue } from '../../hooks/useQueue';
import { Badge, Button, EmptyState, PageHeader, StatCard } from '@/components/ui';

interface QueueEntry {
  id: string;
  name: string;
  phone: string;
  partySize: number;
  position: number;
  status: 'WAITING' | 'CALLED' | 'SEATED' | 'LEFT';
  notes?: string;
  createdAt: string;
}

interface Branch {
  id: string;
  name: string;
}

export default function QueueTracker() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const [loadingBranches, setLoadingBranches] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [partySize, setPartySize] = useState(2);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [freeTables, setFreeTables] = useState<Array<{ id: string; number: number; floorName: string }>>([]);
  const [seatTableChoice, setSeatTableChoice] = useState<Record<string, string>>({});

  const { data: rawQueue = [], isLoading: loadingQueue, refetch: fetchQueue } = useQueue(
    selectedBranch?.id || null
  );
  const queue = (rawQueue as QueueEntry[]).filter((e) => ['WAITING', 'CALLED'].includes(e.status));
  const loading = loadingBranches || loadingQueue;

  useEffect(() => {
    api
      .get<any>('/owner/branches')
      .then((res) => {
        if (res.success && Array.isArray(res.data) && res.data.length > 0) {
          setBranches(res.data);
          setSelectedBranch(res.data[0]);
        }
      })
      .finally(() => setLoadingBranches(false));
  }, []);

  const handleAddGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBranch || !name || !phone) return;
    setSubmitting(true);
    try {
      const res: any = await api.post(`/queue/${selectedBranch.id}`, {
        name,
        phone,
        partySize: Number(partySize),
        notes: notes || undefined,
      });
      if (res.success) {
        setModalOpen(false);
        setName('');
        setPhone('');
        setPartySize(2);
        setNotes('');
        fetchQueue();
      }
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!selectedBranch?.id) return;
    api.get<any>(`/owner/branches/${selectedBranch.id}/floors`).then(async (fRes) => {
      const list: Array<{ id: string; number: number; floorName: string }> = [];
      for (const fl of fRes?.data || []) {
        const tRes: any = await api.get(`/owner/floors/${fl.id}/tables`).catch(() => null);
        for (const t of tRes?.data || []) {
          if (t.status === 'AVAILABLE') list.push({ id: t.id, number: t.number, floorName: fl.name });
        }
      }
      setFreeTables(list);
    }).catch(() => {});
  }, [selectedBranch?.id]);

  const handleCallGuest = async (id: string) => {
    await api.patch(`/queue/${id}/call`);
    fetchQueue();
  };

  const handleSeatGuest = async (id: string, tableId?: string) => {
    await api.patch(`/queue/${id}/seat`, tableId ? { tableId } : {});
    fetchQueue();
  };

  const getElapsedMins = (createdAt: string) =>
    Math.max(0, Math.floor((Date.now() - new Date(createdAt).getTime()) / 60000));

  const smallParties = queue.filter((q) => q.partySize <= 2).length;
  const largeParties = queue.filter((q) => q.partySize > 2).length;
  const calledCount = queue.filter((q) => q.status === 'CALLED').length;
  const longestWaitMins =
    queue.length > 0 ? Math.max(...queue.map((q) => getElapsedMins(q.createdAt))) : 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Host Desk"
        title="Walk-In Queue"
        subtitle="Manage waiting parties, page called guests, and seat groups smoothly."
        actions={
          <>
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
            <Button onClick={() => setModalOpen(true)}>+ Add Party</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <StatCard
          label="Waiting Parties"
          value={queue.length}
          icon="groups"
          valueClassName="text-[#B02F00]"
          hint={`${smallParties} small (1-2) · ${largeParties} large (3+)`}
        />
        <StatCard
          label="Called / Paged"
          value={calledCount}
          icon="notifications_active"
          hint="Notified to approach host desk"
        />
        <StatCard
          label="Longest Active Wait"
          value={queue.length > 0 ? `${longestWaitMins}m` : '0m'}
          icon="schedule"
          hint="Live elapsed from DB join time"
        />
      </div>

      {loading ? (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 bg-[#EFE7D8] rounded-xl" />
          ))}
        </div>
      ) : queue.length === 0 ? (
        <EmptyState
          icon="queue"
          title="No waiting walk-ins"
          description="Add a walk-in party to track turn times and call guests."
          action={<Button onClick={() => setModalOpen(true)}>Add Party to Queue</Button>}
        />
      ) : (
        <div className="space-y-2.5">
          {queue.map((entry, idx) => {
            const elapsed = getElapsedMins(entry.createdAt);
            const isCalled = entry.status === 'CALLED';
            return (
              <div
                key={entry.id}
                className="fm-card p-4 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="w-8 h-8 rounded-full bg-[#F6F0E4] border border-[#E7DDD0] font-mono font-bold text-xs text-[#1F1B10] flex items-center justify-center shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-semibold text-[#1F1B10]">{entry.name}</h3>
                      {isCalled && <Badge tone="primary">Called</Badge>}
                      {entry.notes && <Badge tone="neutral">{entry.notes}</Badge>}
                    </div>
                    <p className="text-xs text-[#7C665B] tabular-nums mt-0.5">
                      Party of {entry.partySize} · Waiting {elapsed}m · {entry.phone}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={`https://wa.me/91${entry.phone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(
                      `Hi ${entry.name}, your table for ${entry.partySize} is ready! Please come to the host desk.`
                    )}`}
                    className="px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-semibold"
                  >
                    WhatsApp Ready
                  </a>
                  <Button size="sm" variant="outline" onClick={() => handleCallGuest(entry.id)}>
                    {isCalled ? 'Recall' : 'Call Party'}
                  </Button>
                  {freeTables.length > 0 && (
                    <select
                      value={seatTableChoice[entry.id] || ''}
                      onChange={(e) => setSeatTableChoice((p) => ({ ...p, [entry.id]: e.target.value }))}
                      className="h-8 px-2 border border-[#DDD2C3] rounded-lg bg-white text-xs"
                    >
                      <option value="">Any / Walk-in</option>
                      {freeTables.map((t) => (
                        <option key={t.id} value={t.id}>
                          T-{t.number} ({t.floorName})
                        </option>
                      ))}
                    </select>
                  )}
                  <Button size="sm" onClick={() => handleSeatGuest(entry.id, seatTableChoice[entry.id])}>
                    Seat Now
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <form onSubmit={handleAddGuest} className="bg-white w-full max-w-md rounded-xl border border-[#E7DDD0] p-5 space-y-4 shadow-lg text-xs">
            <div className="flex justify-between items-center border-b border-[#EFE7DA] pb-3">
              <h3 className="text-base font-bold text-[#1F1B10]">Add Walk-In Party</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-[#5B4B41]">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-semibold text-[#5B4B41] block mb-1">Guest Name *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                  placeholder="Guest full name"
                />
              </div>
              <div>
                <label className="font-semibold text-[#5B4B41] block mb-1">Phone *</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                  placeholder="9876543210"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#5B4B41] block mb-1">Party Size *</label>
                  <input
                    type="number"
                    min="1"
                    max="20"
                    required
                    value={partySize}
                    onChange={(e) => setPartySize(Number(e.target.value))}
                    className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#5B4B41] block mb-1">Notes</label>
                  <input
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                    placeholder="Window / High chair"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Adding...' : 'Add to Queue'}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
