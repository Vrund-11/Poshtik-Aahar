'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@foodmart/shared';
import { Button, PageHeader } from '@/components/ui';

export default function AddStaffPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('MANAGER');
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedBranch, setSelectedBranch] = useState('');
  const [saving, setSaving] = useState(false);
  const [createdPassword, setCreatedPassword] = useState('');
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    api
      .get<any>('/owner/branches')
      .then((res) => {
        if (res?.success && Array.isArray(res.data)) {
          setBranches(res.data);
          if (res.data.length > 0) setSelectedBranch(res.data[0].id);
        }
      })
      .catch(() => {});
  }, []);

  const roleOptions = ['MANAGER', 'CASHIER', 'CHEF', 'WAITER'] as const;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim()) return;
    setSaving(true);
    setErrMsg('');
    try {
      const res: any = await api.post('/owner/staff', {
        name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim() || undefined,
        role: role.toUpperCase(),
      });
      if (res.data?.temporaryPassword) {
        setCreatedPassword(res.data.temporaryPassword);
      } else {
        router.push('/owner/staff');
      }
    } catch (err: any) {
      setErrMsg(err.message || 'Failed to add staff member.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <PageHeader
        eyebrow="Team Access"
        title="Add Staff Member"
        subtitle="Create login credentials for a floor manager, cashier, chef, or waiter."
        actions={
          <Button variant="outline" onClick={() => router.back()}>
            Back
          </Button>
        }
      />

      {errMsg && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
          {errMsg}
        </div>
      )}

      {createdPassword && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5 text-xs">
          <p className="font-semibold text-emerald-900">
            Staff account created for {fullName}. Share this one-time password:
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 bg-white px-3 py-2 rounded-lg border border-emerald-200 font-mono text-sm font-bold text-[#1F1B10]">
              {createdPassword}
            </code>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => navigator.clipboard.writeText(createdPassword)}
            >
              Copy
            </Button>
            <Button size="sm" onClick={() => router.push('/owner/staff')}>
              View Directory
            </Button>
          </div>
        </div>
      )}

      <form onSubmit={handleSave} className="fm-card p-5 space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="font-semibold text-[#5B4B41] block mb-1">Full Name *</label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
              placeholder="e.g. Rajesh Sharma"
            />
          </div>

          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Email Address *</label>
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
              placeholder="staff@restaurant.in"
            />
          </div>

          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Phone Number</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
              placeholder="9876543210"
            />
          </div>

          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Role *</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
            >
              {roleOptions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Primary Branch</label>
            <select
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
            >
              {branches.length === 0 ? (
                <option value="">Default Outlet</option>
              ) : (
                branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <div className="pt-2 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || !fullName.trim() || !email.trim()}>
            {saving ? 'Creating...' : 'Create Staff Account'}
          </Button>
        </div>
      </form>
    </div>
  );
}
