'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { api } from '@foodmart/shared';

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

export default function AdminRestaurants() {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(null);

  const [newName, setNewName] = useState('');
  const [newOwnerName, setNewOwnerName] = useState('');
  const [newOwnerEmail, setNewOwnerEmail] = useState('');
  const [newOwnerPhone, setNewOwnerPhone] = useState('');
  const [newPlan, setNewPlan] = useState<'TRIAL' | 'BASIC' | 'GROWTH'>('TRIAL');
  const [newDuration, setNewDuration] = useState(30);
  const [successMsg, setSuccessMsg] = useState('');

  const [editPlan, setEditPlan] = useState<'TRIAL' | 'BASIC' | 'GROWTH' | 'SUSPENDED'>('TRIAL');
  const [editStatus, setEditStatus] = useState<'ACTIVE' | 'TRIAL' | 'EXPIRED' | 'SUSPENDED'>('ACTIVE');
  const [editExpiry, setEditExpiry] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const fetchRestaurants = async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (search) params.search = search;
      if (planFilter) params.plan = planFilter;
      if (statusFilter) params.status = statusFilter;

      const res: any = await api.get('/api/v1/admin/restaurants', { params });
      if (res.success && res.data) {
        setRestaurants(res.data);
      }
    } catch (e) {
      console.error('Failed to load restaurants:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRestaurants();
  }, [search, planFilter, statusFilter]);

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
        fetchRestaurants();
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
        fetchRestaurants();
      } else {
        setErrorMsg(res.message || 'Failed to update partner plan.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickToggle = async (r: Restaurant, action: 'suspend' | 'activate') => {
    try {
      const updatedStatus = action === 'suspend' ? 'SUSPENDED' : 'ACTIVE';
      const res: any = await api.patch(`/api/v1/admin/restaurants/${r.id}`, { status: updatedStatus });
      if (res.success) fetchRestaurants();
    } catch (e) {
      console.error(e);
    }
  };

  const totalCount = restaurants.length;
  const activeCount = restaurants.filter((r) => r.status === 'ACTIVE').length;
  const trialCount = restaurants.filter((r) => r.status === 'TRIAL').length;

  const badgeClass = (status: string) => {
    const map: Record<string, string> = {
      ACTIVE: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
      TRIAL: 'bg-blue-50 text-blue-700 border border-blue-200',
      EXPIRED: 'bg-amber-50 text-amber-800 border border-amber-200',
      SUSPENDED: 'bg-red-50 text-red-700 border border-red-200',
    };
    return map[status] || 'bg-[#F6F0E4] text-[#5B4B41] border border-[#E7DDD0]';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#1F1B10] tracking-tight">Restaurants</h1>
          <p className="text-xs text-[#5B4B41]">
            Onboard outlets and manage active subscriptions ({totalCount} total, {activeCount} active, {trialCount} trial)
          </p>
        </div>
        <button
          onClick={() => {
            setErrorMsg('');
            setSuccessMsg('');
            setCreateModalOpen(true);
          }}
          className="px-4 py-2 rounded-lg bg-[#B02F00] hover:bg-[#962800] text-white text-xs font-semibold flex items-center gap-1.5"
        >
          <span className="material-symbols-outlined text-[18px]">add</span>
          Add Restaurant
        </button>
      </div>

      <div className="bg-white border border-[#E7DDD0] rounded-xl p-3.5 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <span className="material-symbols-outlined text-[18px] text-[#7C665B] absolute left-3 top-1/2 -translate-y-1/2">search</span>
          <input
            type="text"
            placeholder="Search partner..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-9 pl-9 pr-3 bg-[#FCF9F3] border border-[#DDD2C3] rounded-lg text-xs outline-none focus:border-[#B02F00]"
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg text-xs font-medium">
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="TRIAL">Trial</option>
          <option value="EXPIRED">Expired</option>
          <option value="SUSPENDED">Suspended</option>
        </select>
        <select value={planFilter} onChange={(e) => setPlanFilter(e.target.value)} className="h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg text-xs font-medium">
          <option value="">All Plans</option>
          <option value="TRIAL">Trial</option>
          <option value="BASIC">Basic</option>
          <option value="GROWTH">Growth</option>
        </select>
      </div>

      <div className="bg-white border border-[#E7DDD0] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-[#7C665B]">Loading restaurants...</div>
        ) : restaurants.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#7C665B]">No restaurants match filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#FBF7EF] border-b border-[#E7DDD0] text-[#5B4B41]">
                  <th className="px-4 py-3 font-semibold">Partner</th>
                  <th className="px-4 py-3 font-semibold">Owner Contact</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Plan</th>
                  <th className="px-4 py-3 font-semibold">Expires</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0E7DA]">
                {restaurants.map((r) => {
                  const owner = r.staff?.find((s) => s.role === 'OWNER') || r.staff?.[0];
                  return (
                    <tr key={r.id} className="hover:bg-[#FCF9F3]">
                      <td className="px-4 py-3">
                        <Link href={`/admin/restaurants/${r.id}`} className="font-semibold text-[#1F1B10] hover:text-[#B02F00]">
                          {r.name}
                        </Link>
                        <p className="text-[11px] text-[#7C665B]">{r.cuisineType || 'Dining'}</p>
                      </td>
                      <td className="px-4 py-3 text-[#5B4B41]">
                        <p className="font-medium text-[#1F1B10]">{owner?.name || 'N/A'}</p>
                        <p className="text-[11px] text-[#7C665B]">{owner?.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded text-[11px] font-semibold ${badgeClass(r.status)}`}>
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-medium">{r.plan}</td>
                      <td className="px-4 py-3 text-[#7C665B] tabular-nums">{r.planExpiresAt.slice(0, 10)}</td>
                      <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                        <button onClick={() => handleOpenEditModal(r)} className="px-2.5 py-1 rounded border border-[#E7DDD0] hover:border-[#B02F00] font-semibold text-[11px]">
                          Edit Plan
                        </button>
                        <button
                          onClick={() => handleQuickToggle(r, r.status === 'SUSPENDED' ? 'activate' : 'suspend')}
                          className="px-2.5 py-1 rounded border border-[#E7DDD0] text-[11px] font-semibold text-[#5B4B41] hover:text-[#B02F00]"
                        >
                          {r.status === 'SUSPENDED' ? 'Activate' : 'Suspend'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {createModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-lg rounded-xl border border-[#E7DDD0] shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EFE7DA] flex justify-between items-center">
              <h3 className="text-base font-bold text-[#1F1B10]">Add Restaurant Partner</h3>
              <button onClick={() => setCreateModalOpen(false)} className="text-[#5B4B41]">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <form onSubmit={handleCreateRestaurant} className="p-5 space-y-3 text-xs">
              {errorMsg && <div className="p-2.5 rounded bg-red-50 border border-red-200 text-red-700">{errorMsg}</div>}
              {successMsg && <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800">{successMsg}</div>}
              <div>
                <label className="font-semibold text-[#5B4B41] block mb-1">Restaurant Name *</label>
                <input required value={newName} onChange={(e) => setNewName(e.target.value)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#5B4B41] block mb-1">Owner Name *</label>
                  <input required value={newOwnerName} onChange={(e) => setNewOwnerName(e.target.value)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#5B4B41] block mb-1">Phone *</label>
                  <input required value={newOwnerPhone} onChange={(e) => setNewOwnerPhone(e.target.value)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#5B4B41] block mb-1">Email *</label>
                  <input required type="email" value={newOwnerEmail} onChange={(e) => setNewOwnerEmail(e.target.value)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg" />
                </div>
                <div>
                  <label className="font-semibold text-[#5B4B41] block mb-1">Plan</label>
                  <select value={newPlan} onChange={(e) => setNewPlan(e.target.value as any)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white">
                    <option value="TRIAL">Trial</option>
                    <option value="BASIC">Basic</option>
                    <option value="GROWTH">Growth</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="font-semibold text-[#5B4B41] block mb-1">Duration (Days)</label>
                <input type="number" min={1} value={newDuration} onChange={(e) => setNewDuration(Number(e.target.value))} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#EFE7DA]">
                <button type="button" onClick={() => setCreateModalOpen(false)} className="px-4 py-2 rounded-lg border border-[#DDD2C3] font-semibold">Cancel</button>
                <button type="submit" disabled={submitting} className="px-4 py-2 rounded-lg bg-[#B02F00] text-white font-semibold">{submitting ? 'Saving...' : 'Create'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editModalOpen && selectedRestaurant && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-md rounded-xl border border-[#E7DDD0] shadow-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EFE7DA] flex justify-between items-center">
              <h3 className="text-base font-bold text-[#1F1B10]">Edit Plan · {selectedRestaurant.name}</h3>
              <button onClick={() => setEditModalOpen(false)} className="text-[#5B4B41]">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>
            <form onSubmit={handleEditRestaurant} className="p-5 space-y-3 text-xs">
              <div>
                <label className="font-semibold text-[#5B4B41] block mb-1">Plan</label>
                <select value={editPlan} onChange={(e) => setEditPlan(e.target.value as any)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white">
                  <option value="TRIAL">Trial</option>
                  <option value="BASIC">Starter (₹0 Forever)</option>
                  <option value="GROWTH">Growth (₹499/mo)</option>
                  <option value="SUSPENDED">Suspended</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-[#5B4B41] block mb-1">Status</label>
                <select value={editStatus} onChange={(e) => setEditStatus(e.target.value as any)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white">
                  <option value="ACTIVE">Active</option>
                  <option value="TRIAL">Trial</option>
                  <option value="EXPIRED">Expired</option>
                  <option value="SUSPENDED">Suspended</option>
                </select>
              </div>
              <div>
                <label className="font-semibold text-[#5B4B41] block mb-1">Expires On</label>
                <input type="date" value={editExpiry} onChange={(e) => setEditExpiry(e.target.value)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#EFE7DA]">
                <button type="button" onClick={() => setEditModalOpen(false)} className="px-4 py-2 rounded-lg border border-[#DDD2C3] font-semibold">Cancel</button>
                <button type="submit" disabled={submitting} className="px-4 py-2 rounded-lg bg-[#B02F00] text-white font-semibold">{submitting ? 'Saving...' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
