'use client';

import React, { useState, useEffect } from 'react';
import { api } from '@foodmart/shared';

interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  createdAt: string;
  totalOrders: number;
  totalSpent: number;
  isActive: boolean;
}

export default function AdminCustomers() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const fetchCustomers = async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (search) params.search = search;
      const res: any = await api.get('/api/v1/admin/customers', { params });
      if (res.success && res.data) setCustomers(res.data);
    } catch (e) {
      console.error('Failed to load customers:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCustomers();
  }, [search]);

  const handleToggleActive = async (cust: Customer) => {
    try {
      const res: any = await api.patch(`/api/v1/admin/customers/${cust.id}`, {
        isActive: !cust.isActive,
      });
      if (res.success) fetchCustomers();
    } catch (e) {
      console.error('Failed to toggle customer status:', e);
    }
  };

  const totalSpentAll = customers.reduce((sum, c) => sum + (c.totalSpent || 0), 0);
  const activeCount = customers.filter((c) => c.isActive).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#1F1B10] tracking-tight">Customer Directory</h1>
        <p className="text-xs text-[#5B4B41]">Registered guest accounts across all outlets.</p>
      </div>

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white p-4 rounded-xl border border-[#E7DDD0] space-y-1">
          <p className="text-xs font-medium text-[#7C665B]">Total Registered</p>
          <p className="text-2xl font-bold text-[#1F1B10] tabular-nums">{customers.length.toLocaleString()}</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-[#E7DDD0] space-y-1">
          <p className="text-xs font-medium text-[#7C665B]">Active Accounts</p>
          <p className="text-2xl font-bold text-[#15803D] tabular-nums">{activeCount.toLocaleString()}</p>
        </div>
        <div className="bg-white p-4 rounded-xl border border-[#E7DDD0] space-y-1">
          <p className="text-xs font-medium text-[#7C665B]">Total Order Value</p>
          <p className="text-2xl font-bold text-[#B02F00] tabular-nums">₹{Math.round(totalSpentAll).toLocaleString()}</p>
        </div>
      </section>

      <div className="bg-white border border-[#E7DDD0] rounded-xl overflow-hidden">
        <div className="p-4 border-b border-[#EFE7DA] flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <span className="material-symbols-outlined text-[18px] text-[#7C665B] absolute left-3 top-1/2 -translate-y-1/2">search</span>
            <input
              type="text"
              placeholder="Search by name, email, phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 pl-9 pr-3 bg-[#FCF9F3] border border-[#DDD2C3] rounded-lg text-xs outline-none focus:border-[#B02F00]"
            />
          </div>
          <span className="text-xs text-[#7C665B] tabular-nums">{customers.length} customer(s)</span>
        </div>

        <div className="overflow-x-auto">
          {loading ? (
            <div className="p-10 text-center text-xs text-[#7C665B]">Loading customer directory...</div>
          ) : customers.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#7C665B]">No registered customers found.</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#FBF7EF] border-b border-[#E7DDD0] text-[#5B4B41]">
                  <th className="px-4 py-3 font-semibold">Customer</th>
                  <th className="px-4 py-3 font-semibold">Contact</th>
                  <th className="px-4 py-3 font-semibold">Joined</th>
                  <th className="px-4 py-3 font-semibold text-center">Orders</th>
                  <th className="px-4 py-3 font-semibold text-right">Total Spend</th>
                  <th className="px-4 py-3 font-semibold text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0E7DA]">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-[#FCF9F3]">
                    <td className="px-4 py-3 font-semibold text-[#1F1B10]">{c.name}</td>
                    <td className="px-4 py-3 text-[#5B4B41]">
                      <p>{c.email}</p>
                      <p className="text-[11px] text-[#7C665B]">{c.phone || '—'}</p>
                    </td>
                    <td className="px-4 py-3 text-[#7C665B] tabular-nums">{new Date(c.createdAt).toLocaleDateString('en-IN')}</td>
                    <td className="px-4 py-3 text-center font-semibold tabular-nums">{c.totalOrders}</td>
                    <td className="px-4 py-3 text-right font-semibold text-[#B02F00] tabular-nums">₹{c.totalSpent.toLocaleString()}</td>
                    <td className="px-4 py-3 text-center">
                      <button
                        onClick={() => handleToggleActive(c)}
                        className={`px-2.5 py-0.5 rounded text-[11px] font-semibold ${
                          c.isActive ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-red-50 text-red-700 border border-red-200'
                        }`}
                      >
                        {c.isActive ? 'Active' : 'Suspended'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
