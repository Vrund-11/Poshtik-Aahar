'use client';

import React, { useState, useEffect } from 'react';
import { api } from '@foodmart/shared';
import { useAuth } from '../context/AuthContext';
import { Button, PageHeader } from '@/components/ui';

export default function AdminSettings() {
  const { user, logout } = useAuth();
  const [displayName, setDisplayName] = useState(user?.name || 'Platform Administrator');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [platformName, setPlatformName] = useState('PostiKK Aaharr');
  const [supportEmail, setSupportEmail] = useState('support@postikkaaharr.in');
  const [trialDays, setTrialDays] = useState(30);
  const [defaultPlan, setDefaultPlan] = useState('TRIAL');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [success, setSuccess] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/api/v1/admin/settings').then((res: any) => {
      if (res?.success && res.data) {
        setPlatformName(res.data.platformName || 'PostiKK Aaharr');
        setSupportEmail(res.data.supportEmail || 'support@postikkaaharr.in');
        setMaintenanceMode(Boolean(res.data.maintenanceMode));
        setTrialDays(Number(res.data.defaultLimits?.trialDays ?? 30));
        setDefaultPlan(res.data.defaultLimits?.defaultPlan || 'TRIAL');
      }
    }).catch(() => {});
  }, []);

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (newPassword && newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    try {
      const res: any = await api.patch('/api/v1/admin/profile', {
        name: displayName,
        ...(newPassword ? { newPassword } : {}),
      });
      if (!res?.success) throw new Error(res?.message || 'Failed');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('Admin profile & password saved in database.');
    } catch (err: any) {
      setError(err.message || 'Update failed');
    }
  };

  const handleSavePlatform = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      const res: any = await api.patch('/api/v1/admin/settings', {
        platformName,
        supportEmail,
        maintenanceMode,
        defaultLimits: { trialDays, defaultPlan },
      });
      if (!res?.success) throw new Error(res?.message || 'Save failed');
      setSuccess('Platform settings saved cleanly.');
    } catch (err: any) {
      setError(err.message || 'Save failed');
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        eyebrow="Platform Administration"
        title="Admin Settings"
        subtitle="Update administrator credentials and persistent platform onboarding defaults."
      />
      {success && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{success}</div>}
      {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}

      <form onSubmit={handleSaveAccount} className="fm-card p-5 space-y-4 text-xs">
        <h3 className="font-bold text-sm">Administrator Account</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Display Name" className="h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white" />
          <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New Password (optional)" className="h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white" />
          <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Confirm Password" className="h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white" />
        </div>
        <div className="flex justify-between">
          <Button type="button" variant="outline" size="sm" onClick={logout}>Sign Out</Button>
          <Button type="submit" size="sm">Update Admin Credentials</Button>
        </div>
      </form>

      <form onSubmit={handleSavePlatform} className="fm-card p-5 space-y-4 text-xs">
        <h3 className="font-bold text-sm">Platform Defaults</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input value={platformName} onChange={(e) => setPlatformName(e.target.value)} placeholder="Platform Name" className="h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white" />
          <input value={supportEmail} onChange={(e) => setSupportEmail(e.target.value)} placeholder="Support Email" className="h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white" />
          <input type="number" value={trialDays} onChange={(e) => setTrialDays(Number(e.target.value))} className="h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white" />
          <select value={defaultPlan} onChange={(e) => setDefaultPlan(e.target.value)} className="h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white">
            <option value="TRIAL">TRIAL</option>
            <option value="BASIC">BASIC</option>
            <option value="GROWTH">GROWTH</option>
          </select>
        </div>
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" checked={maintenanceMode} onChange={(e) => setMaintenanceMode(e.target.checked)} />
          Maintenance Mode Flag
        </label>
        <div className="flex justify-end">
          <Button type="submit" size="sm">Save Platform Defaults</Button>
        </div>
      </form>
    </div>
  );
}
