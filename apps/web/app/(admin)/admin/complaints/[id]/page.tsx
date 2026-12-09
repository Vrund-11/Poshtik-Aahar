'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { api } from '@foodmart/shared';

interface ComplaintDetailsProps {
  params: { id: string };
}

export default function ComplaintDetails({ params }: ComplaintDetailsProps) {
  const { id } = params;
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [resolving, setResolving] = useState(false);
  const [success, setSuccess] = useState('');

  const fetchDetails = async () => {
    try {
      const res: any = await api.get(`/api/v1/admin/complaints/${id}`);
      if (res.success && res.data) {
        setData(res.data);
      } else {
        setError(res.message || 'Failed to fetch complaint details.');
      }
    } catch (e: any) {
      setError(e.message || 'Error occurred while loading data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDetails();
  }, [id]);

  const handleResolve = async () => {
    setResolving(true);
    setError('');
    setSuccess('');
    try {
      const res: any = await api.patch(`/api/v1/admin/complaints/${id}/resolve`);
      if (res.success) {
        setSuccess('Complaint resolved successfully.');
        fetchDetails();
      } else {
        setError(res.message || 'Failed to resolve complaint.');
      }
    } catch (err: any) {
      setError(err.message || 'Something went wrong.');
    } finally {
      setResolving(false);
    }
  };

  if (loading) {
    return <div className="p-12 text-center text-xs text-[#7C665B]">Loading ticket details...</div>;
  }

  if (error || !data) {
    return (
      <div className="max-w-lg mx-auto space-y-4">
        <div className="bg-red-50 border border-red-200 p-5 rounded-xl space-y-2 text-xs text-red-700">
          <h3 className="font-bold text-sm">Could not load ticket</h3>
          <p>{error || 'Complaint details could not be found.'}</p>
        </div>
        <Link href="/admin/complaints" className="text-xs font-semibold text-[#B02F00] hover:underline">
          ← Back to Complaints
        </Link>
      </div>
    );
  }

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

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/admin/complaints" className="text-xs font-semibold text-[#5B4B41] hover:text-[#B02F00]">
          ← Back to Complaints
        </Link>
        <span className={`px-2.5 py-0.5 rounded text-xs font-semibold ${urgencyBadge(data.urgency)}`}>
          {data.urgency || 'MEDIUM'}
        </span>
      </div>

      {success && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
          {success}
        </div>
      )}

      <div className="bg-white border border-[#E7DDD0] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap justify-between items-start gap-2 border-b border-[#EFE7DA] pb-4">
          <div>
            <p className="text-xs font-mono text-[#7C665B]">Ticket #{id.slice(0, 8).toUpperCase()}</p>
            <h1 className="text-xl font-bold text-[#1F1B10] mt-0.5">{data.category || 'Guest Feedback'}</h1>
            <p className="text-xs text-[#5B4B41] mt-0.5">
              Outlet: <strong>{data.restaurant?.name}</strong> · Guest: {data.customer?.name || 'Anonymous'}
            </p>
          </div>
          <span
            className={`px-2.5 py-1 rounded text-xs font-semibold ${
              data.isResolved
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-[#FFF1EB] text-[#B02F00] border border-[#E7DDD0]'
            }`}
          >
            {data.isResolved ? 'Resolved' : 'Open'}
          </span>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-[#7C665B]">Guest Message</p>
          <p className="text-sm text-[#1F1B10] leading-relaxed">{data.rawText}</p>
        </div>

        {data.summary && (
          <div className="p-3.5 rounded-lg bg-[#FBF7EF] border border-[#E7DDD0] text-xs space-y-1">
            <p className="font-semibold text-[#B02F00]">Summary</p>
            <p className="text-[#5B4B41]">{data.summary}</p>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs pt-2">
          <div className="p-3 rounded-lg bg-[#FBF7EF] border border-[#E7DDD0]">
            <p className="text-[#7C665B]">Order Ref</p>
            <p className="font-mono font-semibold text-[#1F1B10] mt-0.5">
              {data.orderId ? `#${data.orderId.slice(0, 8).toUpperCase()}` : 'General'}
            </p>
          </div>
          <div className="p-3 rounded-lg bg-[#FBF7EF] border border-[#E7DDD0]">
            <p className="text-[#7C665B]">Sentiment</p>
            <p className="font-semibold text-[#1F1B10] mt-0.5">{data.sentiment || 'NEUTRAL'}</p>
          </div>
          <div className="p-3 rounded-lg bg-[#FBF7EF] border border-[#E7DDD0]">
            <p className="text-[#7C665B]">Submitted</p>
            <p className="font-semibold text-[#1F1B10] mt-0.5 tabular-nums">
              {new Date(data.createdAt).toLocaleDateString('en-IN')}
            </p>
          </div>
        </div>

        <div className="pt-3 border-t border-[#EFE7DA] flex justify-end">
          <button
            onClick={handleResolve}
            disabled={resolving || data.isResolved}
            className={`px-5 py-2.5 rounded-lg text-xs font-semibold transition-colors ${
              data.isResolved
                ? 'bg-[#EFE7D8] text-[#7C665B] cursor-not-allowed'
                : 'bg-[#15803D] hover:bg-[#166534] text-white'
            }`}
          >
            {data.isResolved ? 'Resolved' : resolving ? 'Updating...' : 'Mark Resolved'}
          </button>
        </div>
      </div>
    </div>
  );
}
