'use client';

import React, { useState, useEffect } from 'react';
import { api } from '@foodmart/shared';
import { Button, PageHeader } from '@/components/ui';

export default function DefaultPlansConfig() {
  const [trialDays, setTrialDays] = useState(30);
  const [defaultPlan, setDefaultPlan] = useState<'TRIAL' | 'BASIC' | 'GROWTH'>('TRIAL');
  const [plans, setPlans] = useState<Array<{ code: string; name: string; priceInr: number; maxTables: number }>>([]);
  const [success, setSuccess] = useState('');

  useEffect(() => {
    api.get('/api/v1/admin/settings').then((res: any) => {
      if (res?.success && res.data) {
        setTrialDays(Number(res.data.defaultLimits?.trialDays ?? 30));
        setDefaultPlan(res.data.defaultLimits?.defaultPlan || 'TRIAL');
        if (Array.isArray(res.data.plans)) setPlans(res.data.plans);
      }
    }).catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const res: any = await api.patch('/api/v1/admin/settings', {
      defaultLimits: { trialDays, defaultPlan },
      plans,
    });
    if (res?.success) {
      setSuccess('Default subscription plans & trial limits saved.');
      setTimeout(() => setSuccess(''), 4000);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        eyebrow="SaaS Tier Configuration"
        title="Default Subscription Plans"
        subtitle="Configure default trial duration and tier limits persisted to Postgres."
      />
      {success && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{success}</div>}
      <form onSubmit={handleSave} className="fm-card p-5 space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold mb-1">Default Trial Duration (Days)</label>
            <input type="number" value={trialDays} onChange={(e) => setTrialDays(Number(e.target.value))} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Default New-Outlet Plan</label>
            <select value={defaultPlan} onChange={(e) => setDefaultPlan(e.target.value as any)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white">
              <option value="TRIAL">TRIAL</option>
              <option value="BASIC">BASIC</option>
              <option value="GROWTH">GROWTH</option>
            </select>
          </div>
        </div>
        <div className="space-y-2 pt-2">
          {plans.map((p, i) => (
            <div key={p.code} className="grid grid-cols-3 gap-2 p-2.5 bg-[#FCF9F3] rounded-lg border border-[#E7DDD0] items-center">
              <span className="font-bold">{p.code} — {p.name}</span>
              <input
                type="number"
                value={p.priceInr}
                onChange={(e) => setPlans((prev) => prev.map((x, idx) => (idx === i ? { ...x, priceInr: Number(e.target.value) } : x)))}
                className="h-8 px-2 border border-[#DDD2C3] rounded bg-white"
                placeholder="Price INR"
              />
              <input
                type="number"
                value={p.maxTables}
                onChange={(e) => setPlans((prev) => prev.map((x, idx) => (idx === i ? { ...x, maxTables: Number(e.target.value) } : x)))}
                className="h-8 px-2 border border-[#DDD2C3] rounded bg-white"
                placeholder="Max Tables"
              />
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <Button type="submit" size="sm">Save Plan Rules</Button>
        </div>
      </form>
    </div>
  );
}
