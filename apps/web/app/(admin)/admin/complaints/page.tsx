'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { api } from '@foodmart/shared';

interface Complaint {
  id: string;
  restaurantId: string;
  orderId?: string;
  rawText: string;
  category?: string;
  urgency?: string;
  sentiment?: string;
  summary?: string;
  isResolved: boolean;
  createdAt: string;
  restaurant: { name: string };
  customer?: { name: string; email: string };
}

export default function AdminComplaints() {
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [urgencyFilter, setUrgencyFilter] = useState('');

  const fetchComplaints = async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (statusFilter) params.status = statusFilter;
      if (categoryFilter) params.category = categoryFilter;
      if (urgencyFilter) params.urgency = urgencyFilter;
      const res: any = await api.get('/api/v1/admin/complaints', { params });
      if (res.success && res.data) setComplaints(res.data);
    } catch (e) {
      console.error('Failed to fetch complaints:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchComplaints();
  }, [statusFilter, categoryFilter, urgencyFilter]);

  const urgencyBadge = (urgency?: string) => {
    switch (urgency) {
      case 'CRITICAL':
        return 'bg-red-50 text-red-700 border border-red-200';
      case 'HIGH':
        return 'bg-amber-50 text-amber-800 border border-amber-200';
      default:
        return 'bg-[#F6F0E4] text-[#5B4B41] border border-[#E7DDD0]';
    }
  };

  const unresolvedCount = complaints.filter((c) => !c.isResolved).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#1F1B10] tracking-tight">Guest Complaints & Feedback</h1>
          <p className="text-xs text-[#5B4B41]">{unresolvedCount} open ticket(s) across partner outlets</p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <input
            type="text"
            placeholder="Filter category..."
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
          />
          <select
            value={urgencyFilter}
            onChange={(e) => setUrgencyFilter(e.target.value)}
            className="h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg"
          >
            <option value="">All Urgencies</option>
            <option value="CRITICAL">Critical</option>
            <option value="HIGH">High</option>
            <option value="MEDIUM">Medium</option>
            <option value="LOW">Low</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg"
          >
            <option value="">All Status</option>
            <option value="OPEN">Open</option>
            <option value="RESOLVED">Resolved</option>
          </select>
        </div>
      </div>

      <div className="bg-white border border-[#E7DDD0] rounded-xl divide-y divide-[#EFE7DA]">
        {loading ? (
          <div className="p-10 text-center text-xs text-[#7C665B]">Loading complaints...</div>
        ) : complaints.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#7C665B]">No complaints found.</div>
        ) : (
          complaints.map((c) => (
            <div key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-[#1F1B10]">{c.restaurant.name}</span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${urgencyBadge(c.urgency)}`}>
                    {c.urgency || 'MEDIUM'}
                  </span>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${c.isResolved ? 'bg-emerald-50 text-emerald-700' : 'bg-[#FFF1EB] text-[#B02F00]'}`}>
                    {c.isResolved ? 'Resolved' : 'Open'}
                  </span>
                </div>
                <p className="text-sm text-[#1F1B10] font-medium">{c.summary || c.rawText}</p>
                <p className="text-xs text-[#7C665B]">
                  {c.category || 'General'} · {c.customer?.name || 'Guest'} · {new Date(c.createdAt).toLocaleDateString('en-IN')}
                </p>
              </div>
              <Link
                href={`/admin/complaints/${c.id}`}
                className="px-3.5 py-1.5 rounded-lg border border-[#E7DDD0] hover:border-[#B02F00] text-xs font-semibold text-[#1F1B10] shrink-0 self-start sm:self-center"
              >
                Inspect →
              </Link>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
