'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { api } from '@foodmart/shared';
import { formatInr } from '@/components/ui';

interface Restaurant {
  id: string;
  name: string;
  cuisineType?: string;
  status: 'ACTIVE' | 'TRIAL' | 'EXPIRED' | 'SUSPENDED';
  plan: 'TRIAL' | 'BASIC' | 'GROWTH' | 'SUSPENDED';
  planExpiresAt: string;
  createdAt: string;
  staff: Array<{
    id: string;
    name: string;
    email: string;
    phone?: string;
    role?: string;
  }>;
}

interface Analytics {
  totalRestaurants: number;
  activeRestaurants: number;
  totalCustomers: number;
  totalActiveSessions: number;
  totalOrdersToday?: number;
  todayGmv?: number;
  totalOrdersAllTime?: number;
  openComplaints?: number;
  planBreakdown?: Record<string, number>;
}

export default function AdminDashboard() {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);

  const [newName, setNewName] = useState('');
  const [newOwnerName, setNewOwnerName] = useState('');
  const [newOwnerEmail, setNewOwnerEmail] = useState('');
  const [newOwnerPhone, setNewOwnerPhone] = useState('');
  const [newPlan, setNewPlan] = useState<'TRIAL' | 'BASIC' | 'GROWTH'>('TRIAL');
  const [newDuration, setNewDuration] = useState(30);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [editPlan, setEditPlan] = useState<'TRIAL' | 'BASIC' | 'GROWTH' | 'SUSPENDED'>('TRIAL');
  const [editStatus, setEditStatus] = useState<'ACTIVE' | 'TRIAL' | 'EXPIRED' | 'SUSPENDED'>('ACTIVE');
  const [editExpiry, setEditExpiry] = useState('');

  const fetchDashboardData = async () => {
    try {
      const [restRes, analyticsRes] = await Promise.all([
        api.get<any>('/api/v1/admin/restaurants'),
        api.get<any>('/api/v1/admin/analytics'),
      ]);
      if (restRes.success && restRes.data) setRestaurants(restRes.data);
      if (analyticsRes.success && analyticsRes.data) setAnalytics(analyticsRes.data);
    } catch (e) {
      console.error('Failed to load dashboard data:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);

  const handleCreateRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res: any = await api.post('/api/v1/admin/restaurants', {
        name: newName,
        ownerName: newOwnerName,
        ownerEmail: newOwnerEmail,
        ownerPhone: newOwnerPhone,
        plan: newPlan,
        planDurationDays: newDuration,
      });
      if (res.success) {
        setSuccessMsg(`Onboarded successfully! Generated Owner Password: ${res.data.owner.temporaryPassword}`);
        setNewName('');
        setNewOwnerName('');
        setNewOwnerEmail('');
        setNewOwnerPhone('');
        fetchDashboardData();
      } else {
        setErrorMsg(res.message || 'Failed to create partner.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenEditModal = (r: Restaurant) => {
    setSelectedRestaurant(r);
    setEditPlan(r.plan);
    setEditStatus(r.status);
    setEditExpiry(r.planExpiresAt.slice(0, 10));
    setEditModalOpen(true);
  };

  const handleEditRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRestaurant) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res: any = await api.patch(`/api/v1/admin/restaurants/${selectedRestaurant.id}`, {
        plan: editPlan,
        status: editStatus,
        planExpiresAt: new Date(editExpiry).toISOString(),
      });
      if (res.success) {
        setEditModalOpen(false);
        fetchDashboardData();
      } else {
        setErrorMsg(res.message || 'Failed to update partner plan.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeCount = restaurants.filter((r) => r.status === 'ACTIVE').length;
  const trialCount = restaurants.filter((r) => r.status === 'TRIAL').length;
  const issueCount = restaurants.filter((r) => r.status === 'EXPIRED' || r.status === 'SUSPENDED').length;

  const filteredRestaurants = restaurants.filter(
    (r) =>
      r.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (r.cuisineType || '').toLowerCase().includes(searchQuery.toLowerCase())
  );

  const statusBadge = (status: string) => {
    const map: Record<string, string> = {
      ACTIVE: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
      TRIAL: 'bg-blue-50 text-blue-700 border border-blue-200',
      EXPIRED: 'bg-amber-50 text-amber-800 border border-amber-200',
      SUSPENDED: 'bg-red-50 text-red-700 border border-red-200',
    };
    return map[status] || 'bg-[#F6F0E4] text-[#5B4B41] border border-[#E7DDD0]';
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 bg-[#EFE7D8] rounded-lg w-56" />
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[#7C665B]">Network Overview</p>
          <h1 className="text-2xl font-bold text-[#1F1B10] tracking-tight mt-0.5">
            Restaurant Partners
          </h1>
        </div>
        <button
          onClick={() => {
            setErrorMsg('');
            setSuccessMsg('');
            setCreateModalOpen(true);
          }}
          className="px-4 py-2 rounded-lg bg-[#B02F00] hover:bg-[#962800] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]">add</span>
          Add Restaurant
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="fm-card p-4 space-y-1">
          <p className="text-xs font-medium text-[#7C665B]">Total Partners</p>
          <p className="text-2xl font-bold text-[#1F1B10] tabular-nums">{restaurants.length}</p>
          <p className="text-[11px] text-[#7C665B]">
            {activeCount} Active · {trialCount} Trial{issueCount > 0 ? ` · ${issueCount} Issue` : ''}
          </p>
        </div>

        <div className="fm-card p-4 space-y-1">
          <p className="text-xs font-medium text-[#7C665B]">Platform GMV Today</p>
          <p className="text-2xl font-bold text-[#15803D] tabular-nums">
            {formatInr(analytics?.todayGmv ?? 0)}
          </p>
          <p className="text-[11px] text-[#7C665B] tabular-nums">
            {analytics?.totalOrdersToday ?? 0} orders across all outlets today
          </p>
        </div>

        <div className="fm-card p-4 space-y-1">
          <p className="text-xs font-medium text-[#7C665B]">Registered Diners</p>
          <p className="text-2xl font-bold text-[#1F1B10] tabular-nums">
            {analytics?.totalCustomers ?? 0}
          </p>
          <p className="text-[11px] text-[#7C665B] tabular-nums">
            {analytics?.totalOrdersAllTime ?? 0} cumulative platform orders
          </p>
        </div>

        <div className="fm-card p-4 space-y-1">
          <p className="text-xs font-medium text-[#7C665B]">Live Sessions</p>
          <p className="text-2xl font-bold text-[#B02F00] tabular-nums">
            {analytics?.totalActiveSessions ?? 0}
          </p>
          <p className="text-[11px] text-[#7C665B] tabular-nums">
            Active dine-in tables across venues
          </p>
        </div>
      </div>

      {/* Directory Table */}
      <div className="bg-white border border-[#E7DDD0] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#EFE7DA] flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <span className="material-symbols-outlined text-[18px] text-[#7C665B] absolute left-3 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search partner name or cuisine..."
              className="w-full h-9 pl-9 pr-3 bg-[#FCF9F3] border border-[#DDD2C3] rounded-lg text-xs focus:outline-none focus:border-[#B02F00]"
            />
          </div>
          <span className="text-xs text-[#7C665B] tabular-nums">
            Showing {filteredRestaurants.length} of {restaurants.length}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="bg-[#FBF7EF] border-b border-[#E7DDD0] text-[#5B4B41]">
                <th className="px-4 py-3 font-semibold">Restaurant</th>
                <th className="px-4 py-3 font-semibold">Cuisine</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Plan</th>
                <th className="px-4 py-3 font-semibold">Expiry</th>
                <th className="px-4 py-3 font-semibold text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0E7DA]">
              {filteredRestaurants.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-[#7C665B]">
                    No restaurants found.
                  </td>
                </tr>
              ) : (
                filteredRestaurants.map((r) => {
                  const owner = r.staff?.find((s) => s.role === 'OWNER') || r.staff?.[0];
                  return (
                    <tr key={r.id} className="hover:bg-[#FCF9F3] transition-colors">
                      <td className="px-4 py-3">
                        <Link href={`/admin/restaurants/${r.id}`} className="flex items-center gap-3">
                          <span className="w-8 h-8 rounded-lg bg-[#FFF1EB] border border-[#E7DDD0] text-[#B02F00] font-bold text-xs flex items-center justify-center shrink-0">
                            {r.name.slice(0, 2).toUpperCase()}
                          </span>
                          <div>
                            <p className="font-semibold text-[#1F1B10] hover:text-[#B02F00]">{r.name}</p>
                            <p className="text-[11px] text-[#7C665B]">{owner?.name || 'No owner assigned'}</p>
                          </div>
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-[#5B4B41]">{r.cuisineType || 'General'}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${statusBadge(r.status)}`}>
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium text-[#1F1B10]">{r.plan}</td>
                      <td className="px-4 py-3 text-[#7C665B] tabular-nums">{r.planExpiresAt.slice(0, 10)}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => handleOpenEditModal(r)}
                          className="px-2.5 py-1 rounded-md border border-[#E7DDD0] bg-white hover:border-[#B02F00] text-[11px] font-semibold text-[#1F1B10]"
                        >
                          Edit Plan
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* CREATE PARTNER MODAL */}
      {createModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-lg rounded-xl border border-[#E7DDD0] shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EFE7DA] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1F1B10]">Create Restaurant Partner</h3>
              <button onClick={() => setCreateModalOpen(false)} className="p-1 text-[#5B4B41]">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <div className="p-5 space-y-4">
              {errorMsg && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-xs p-3 rounded-lg font-medium">
                  {errorMsg}
                </div>
              )}

              {successMsg && successMsg.includes('Password:') && (
                <div className="bg-emerald-50 border border-emerald-200 p-3.5 rounded-lg space-y-2 text-xs">
                  <p className="font-semibold text-emerald-800">{successMsg.split('Generated')[0]}</p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 bg-white px-3 py-1.5 rounded border border-[#E7DDD0] font-mono text-sm font-bold text-[#1F1B10]">
                      {successMsg.split('Password:')[1].trim()}
                    </code>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard.writeText(successMsg.split('Password:')[1].trim())}
                      className="px-3 py-1.5 bg-[#1F1B10] text-white rounded font-semibold"
                    >
                      Copy
                    </button>
                  </div>
                </div>
              )}

              <form onSubmit={handleCreateRestaurant} className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-[#5B4B41] block mb-1">Restaurant Name *</label>
                  <input
                    className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                    placeholder="e.g. The Saffron Kitchen"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-[#5B4B41] block mb-1">Owner Name *</label>
                    <input
                      className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                      placeholder="Rahul Patel"
                      required
                      value={newOwnerName}
                      onChange={(e) => setNewOwnerName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#5B4B41] block mb-1">Phone Number *</label>
                    <input
                      className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                      placeholder="9876543210"
                      required
                      type="tel"
                      value={newOwnerPhone}
                      onChange={(e) => setNewOwnerPhone(e.target.value)}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-[#5B4B41] block mb-1">Owner Email *</label>
                    <input
                      className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                      placeholder="owner@restaurant.in"
                      required
                      type="email"
                      value={newOwnerEmail}
                      onChange={(e) => setNewOwnerEmail(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-[#5B4B41] block mb-1">Plan</label>
                    <select
                      value={newPlan}
                      onChange={(e) => setNewPlan(e.target.value as any)}
                      className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                    >
                      <option value="TRIAL">Trial (30 Days Free)</option>
                      <option value="BASIC">Starter (₹0 Forever)</option>
                      <option value="GROWTH">Growth (₹499/mo)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="font-semibold text-[#5B4B41] block mb-1">Duration (Days)</label>
                  <input
                    className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg tabular-nums"
                    type="number"
                    min={1}
                    value={newDuration}
                    onChange={(e) => setNewDuration(Number(e.target.value))}
                  />
                </div>
                <div className="flex justify-end gap-2 pt-3 border-t border-[#EFE7DA]">
                  <button
                    type="button"
                    onClick={() => setCreateModalOpen(false)}
                    className="px-4 py-2 rounded-lg border border-[#DDD2C3] font-semibold text-[#5B4B41]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 rounded-lg bg-[#B02F00] hover:bg-[#962800] text-white font-semibold"
                  >
                    {submitting ? 'Creating...' : 'Create Restaurant'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* EDIT PLAN MODAL */}
      {editModalOpen && selectedRestaurant && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-xl border border-[#E7DDD0] shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EFE7DA] flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#1F1B10]">Update Partner Plan</h3>
                <p className="text-xs text-[#7C665B]">{selectedRestaurant.name}</p>
              </div>
              <button onClick={() => setEditModalOpen(false)} className="p-1 text-[#5B4B41]">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            <form onSubmit={handleEditRestaurant} className="p-5 space-y-3.5 text-xs">
              {errorMsg && (
                <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-lg font-medium">
                  {errorMsg}
                </div>
              )}
              <div>
                <label className="font-semibold text-[#5B4B41] block mb-1">Subscription Plan</label>
                <select
                  value={editPlan}
                  onChange={(e) => setEditPlan(e.target.value as any)}
                  className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                >
                  <option value="TRIAL">Free Trial</option>
                  <option value="BASIC">Starter (₹0 Forever)</option>
                  <option value="GROWTH">Growth (₹499/mo)</option>
                  <option value="SUSPENDED">Suspended</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-[#5B4B41] block mb-1">Status</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as any)}
                  className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="TRIAL">Trial</option>
                  <option value="EXPIRED">Expired</option>
                  <option value="SUSPENDED">Suspended</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-[#5B4B41] block mb-1">Expiry Date</label>
                <input
                  type="date"
                  value={editExpiry}
                  onChange={(e) => setEditExpiry(e.target.value)}
                  className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#EFE7DA]">
                <button
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-[#DDD2C3] font-semibold text-[#5B4B41]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-[#B02F00] hover:bg-[#962800] text-white font-semibold"
                >
                  {submitting ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
