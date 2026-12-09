'use client';

import React, { useState, useEffect } from 'react';
import { api } from '@foodmart/shared';
import { useAuth } from '../../context/AuthContext';
import { Badge, Button, EmptyState, PageHeader, StatCard } from '@/components/ui';

interface Complaint {
  id: string;
  rawText: string;
  rating?: number;
  category?: string;
  urgency?: string;
  sentiment?: string;
  summary?: string;
  isResolved: boolean;
  createdAt: string;
  orderNumber?: string;
  guestName?: string;
}

export default function ComplaintsPage() {
  const { user } = useAuth();
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'RESOLVED'>('ALL');

  useEffect(() => {
    const fetchComplaints = async () => {
      try {
        if (!user?.restaurantId) return;
        const res: any = await api.get(`/api/v1/complaints/restaurant/${user.restaurantId}`);
        if (res.success && res.data) setComplaints(res.data);
      } catch (e) {
        console.error('Failed to load complaints:', e);
        setComplaints([]);
      } finally {
        setLoading(false);
      }
    };
    fetchComplaints();
  }, [user]);

  const markResolved = async (id: string) => {
    try {
      await api.patch(`/complaints/${id}/resolve`);
      setComplaints((prev) => prev.map((c) => (c.id === id ? { ...c, isResolved: true } : c)));
    } catch (e) {
      console.error('Failed to resolve complaint:', e);
    }
  };

  const positiveCount = complaints.filter(
    (c) => c.sentiment === 'POSITIVE' || (c.rating ?? 0) >= 4
  ).length;
  const overallSentiment =
    complaints.length > 0 ? Math.round((positiveCount / complaints.length) * 100) : 0;
  const criticalAlerts = complaints.filter(
    (c) => (c.urgency === 'CRITICAL' || c.urgency === 'HIGH') && !c.isResolved
  ).length;
  const resolvedCount = complaints.filter((c) => c.isResolved).length;
  const resolutionRate =
    complaints.length > 0 ? Math.round((resolvedCount / complaints.length) * 100) : 0;
  const aiSummaries = complaints.filter((c) => Boolean(c.summary)).length;

  const filteredComplaints = complaints.filter((c) => {
    if (statusFilter === 'OPEN' && c.isResolved) return false;
    if (statusFilter === 'RESOLVED' && !c.isResolved) return false;
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (c.rawText || '').toLowerCase().includes(q) ||
      (c.summary || '').toLowerCase().includes(q) ||
      (c.category || '').toLowerCase().includes(q) ||
      (c.guestName || '').toLowerCase().includes(q)
    );
  });

  const exportCsv = () => {
    const rows = [
      ['Date', 'Category', 'Sentiment', 'Urgency', 'Status', 'Summary', 'Feedback'],
      ...filteredComplaints.map((c) => [
        new Date(c.createdAt).toISOString().slice(0, 10),
        c.category || 'GENERAL',
        c.sentiment || '',
        c.urgency || '',
        c.isResolved ? 'Resolved' : 'Open',
        `"${(c.summary || '').replace(/"/g, '""')}"`,
        `"${(c.rawText || '').replace(/"/g, '""')}"`,
      ]),
    ];
    const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `guest-feedback-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const formatCategory = (cat?: string) =>
    (cat || 'General')
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (ch) => ch.toUpperCase());

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 bg-[#EFE7D8] rounded-lg w-48" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-[#EFE7D8] rounded-xl" />
          ))}
        </div>
        <div className="h-64 bg-[#EFE7D8] rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Voice of Guest"
        title="Guest Feedback & Complaints"
        subtitle="AI-triaged dining feedback, urgency alerts, and ticket resolution status."
        actions={
          <Button variant="outline" onClick={exportCsv}>
            Export CSV
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Positive Sentiment"
          value={`${overallSentiment}%`}
          icon="sentiment_satisfied"
          hint={`${positiveCount} of ${complaints.length} positive`}
        />
        <StatCard
          label="Open High / Critical"
          value={criticalAlerts}
          icon="warning"
          valueClassName={criticalAlerts > 0 ? 'text-[#B91C1C]' : 'text-[#15803D]'}
          hint="Needs immediate follow-up"
        />
        <StatCard
          label="Resolution Rate"
          value={`${resolutionRate}%`}
          icon="task_alt"
          hint={`${resolvedCount} resolved tickets`}
        />
        <StatCard
          label="AI Summarized"
          value={aiSummaries}
          icon="auto_awesome"
          hint="Categorized in database"
        />
      </div>

      {/* Filters */}
      <div className="fm-card p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <span className="material-symbols-outlined text-[18px] text-[#7C665B] absolute left-3 top-1/2 -translate-y-1/2">
            search
          </span>
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search summary, guest, or category..."
            className="w-full h-9 pl-9 pr-3 bg-[#FCF9F3] border border-[#DDD2C3] rounded-lg text-xs outline-none focus:border-[#B02F00]"
          />
        </div>

        <div className="inline-flex bg-[#EFE7D8] p-1 rounded-lg text-xs font-semibold">
          {(['ALL', 'OPEN', 'RESOLVED'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setStatusFilter(tab)}
              className={`px-3 py-1 rounded-md transition-colors ${
                statusFilter === tab
                  ? 'bg-white text-[#1F1B10] shadow-sm'
                  : 'text-[#5B4B41] hover:text-[#1F1B10]'
              }`}
            >
              {tab === 'ALL' ? 'All' : tab === 'OPEN' ? 'Open' : 'Resolved'}
            </button>
          ))}
        </div>
      </div>

      {filteredComplaints.length === 0 ? (
        <EmptyState
          icon="chat_bubble"
          title="No matching feedback"
          description="No guest feedback tickets match your active filters."
        />
      ) : (
        <div className="space-y-3">
          {filteredComplaints.map((complaint) => (
            <div
              key={complaint.id}
              className={`fm-card p-4 space-y-3 ${complaint.isResolved ? 'opacity-70' : ''}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge
                    tone={
                      complaint.urgency === 'CRITICAL' || complaint.urgency === 'HIGH'
                        ? 'danger'
                        : complaint.urgency === 'MEDIUM'
                          ? 'warning'
                          : 'neutral'
                    }
                  >
                    {complaint.urgency || 'LOW'}
                  </Badge>
                  <Badge tone="neutral">{formatCategory(complaint.category)}</Badge>
                  {complaint.sentiment && <Badge tone="primary">{complaint.sentiment}</Badge>}
                  {typeof complaint.rating === 'number' && (
                    <span className="text-xs font-semibold text-[#5B4B41] tabular-nums">
                      ★ {complaint.rating}/5
                    </span>
                  )}
                </div>

                <span className="text-xs text-[#7C665B] tabular-nums">
                  {new Date(complaint.createdAt).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
              </div>

              {complaint.summary && (
                <div className="bg-[#FBF7EF] border-l-2 border-[#B02F00] px-3 py-2 rounded-r-md">
                  <p className="text-xs font-semibold text-[#1F1B10]">{complaint.summary}</p>
                </div>
              )}

              <p className="text-xs text-[#5B4B41] leading-relaxed">&ldquo;{complaint.rawText}&rdquo;</p>

              <div className="flex items-center justify-between pt-2 border-t border-[#F0E7DA]">
                <span className="text-[11px] text-[#7C665B]">
                  {complaint.guestName || 'Diner'}
                  {complaint.orderNumber ? ` · Order ${complaint.orderNumber}` : ''}
                </span>
                {!complaint.isResolved ? (
                  <Button size="sm" onClick={() => markResolved(complaint.id)}>
                    Mark Resolved
                  </Button>
                ) : (
                  <Badge tone="success">Resolved</Badge>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
