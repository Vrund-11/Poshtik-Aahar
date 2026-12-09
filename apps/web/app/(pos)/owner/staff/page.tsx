'use client';

import React, { useState, useEffect } from 'react';
import {
  api,
  STAFF_PERMISSION_KEYS,
  STAFF_PERMISSION_LABELS,
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_PERMISSION_TEMPLATES,
  hasStaffPermission,
  StaffPermissionKey,
  RolePermissionMatrix,
} from '@foodmart/shared';
import { useAuth } from '../../context/AuthContext';
import { useAuthStore } from '../../stores/authStore';
import { Badge, Button, EmptyState, PageHeader, StatCard } from '@/components/ui';

interface StaffMember {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  role: string;
  isActive: boolean;
  permissionsOverride?: Record<string, boolean> | null;
  createdAt?: string;
}

const EDITABLE_ROLES = ['MANAGER', 'CASHIER', 'WAITER', 'CHEF'] as const;

export default function StaffManagementPage() {
  const { user } = useAuth();
  const hydrate = useAuthStore((s) => s.hydrate);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [roleMatrix, setRoleMatrix] = useState<RolePermissionMatrix>(DEFAULT_ROLE_PERMISSIONS);
  const [savingPerms, setSavingPerms] = useState(false);
  const [permMsg, setPermMsg] = useState('');
  const [overrideTarget, setOverrideTarget] = useState<StaffMember | null>(null);
  const [overrideMap, setOverrideMap] = useState<Record<string, boolean>>({});

  const fetchStaff = async () => {
    try {
      const [staffRes, profRes]: any = await Promise.all([
        api.get('/owner/staff'),
        api.get('/owner/profile').catch(() => ({ success: false })),
      ]);
      if (staffRes.success && Array.isArray(staffRes.data)) {
        setStaff(staffRes.data);
      }
      if (profRes?.success && profRes.data?.rolePermissions) {
        setRoleMatrix({ ...DEFAULT_ROLE_PERMISSIONS, ...profRes.data.rolePermissions });
      }
    } catch (e) {
      console.error('Failed to load staff:', e);
      setStaff([]);
    } finally {
      setLoading(false);
    }
  };

  const applyTemplate = async (templateKey: 'SOLO_CAFE' | 'WAITER_KITCHEN' | 'FULL_TEAM') => {
    setSavingPerms(true);
    setPermMsg('');
    try {
      const res: any = await api.put('/owner/role-permissions', { templateKey });
      if (res.success && res.data) {
        setRoleMatrix({ ...DEFAULT_ROLE_PERMISSIONS, ...res.data });
        setPermMsg(`Applied "${ROLE_PERMISSION_TEMPLATES[templateKey].label}" template.`);
        hydrate();
      }
    } catch {
      setPermMsg('Failed to update role template.');
    } finally {
      setSavingPerms(false);
    }
  };

  const toggleRolePerm = (roleKey: string, perm: StaffPermissionKey) => {
    setRoleMatrix((prev) => ({
      ...prev,
      [roleKey]: {
        ...(prev[roleKey] || {}),
        [perm]: !hasStaffPermission(roleKey, perm, prev),
      },
    }));
  };

  const saveMatrix = async () => {
    setSavingPerms(true);
    setPermMsg('');
    try {
      const res: any = await api.put('/owner/role-permissions', { rolePermissions: roleMatrix });
      if (res.success) {
        setPermMsg('Role permission matrix saved!');
        hydrate();
      }
    } catch {
      setPermMsg('Could not save role permissions.');
    } finally {
      setSavingPerms(false);
    }
  };

  const saveStaffOverride = async (resetToDefault = false) => {
    if (!overrideTarget) return;
    setSavingPerms(true);
    try {
      const nextOverride = resetToDefault ? null : overrideMap;
      await api.patch(`/owner/staff/${overrideTarget.id}`, { permissionsOverride: nextOverride });
      setStaff((prev) =>
        prev.map((m) => (m.id === overrideTarget.id ? { ...m, permissionsOverride: nextOverride } : m))
      );
      setOverrideTarget(null);
      hydrate();
    } finally {
      setSavingPerms(false);
    }
  };

  useEffect(() => {
    if (user) fetchStaff();
  }, [user]);

  const toggleActive = async (member: StaffMember) => {
    try {
      await api.patch(`/owner/staff/${member.id}`, { isActive: !member.isActive });
      setStaff((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, isActive: !m.isActive } : m))
      );
    } catch (e) {
      console.error('Failed to update staff status:', e);
    }
  };

  const activeCount = staff.filter((s) => s.isActive).length;
  const kitchenCount = staff.filter((s) => s.role === 'CHEF').length;
  const serviceCount = staff.filter((s) => ['MANAGER', 'CASHIER', 'WAITER'].includes(s.role)).length;

  const filtered =
    roleFilter === 'ALL' ? staff : staff.filter((s) => s.role === roleFilter);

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
        eyebrow="Team Access"
        title="Staff Directory"
        subtitle="Manage owner, manager, cashier, waiter, and chef login accounts."
        actions={<Button href="/owner/staff/add">+ Add Staff Member</Button>}
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total Team" value={staff.length} icon="badge" hint="Registered accounts" />
        <StatCard
          label="Active Access"
          value={activeCount}
          icon="verified_user"
          valueClassName="text-[#15803D]"
          hint={`${staff.length - activeCount} disabled`}
        />
        <StatCard label="Front of House" value={serviceCount} icon="support_agent" hint="Managers, Cashiers, Waiters" />
        <StatCard label="Kitchen Crew" value={kitchenCount} icon="skillet" hint="KDS chef accounts" />
      </div>

      <div className="flex flex-wrap gap-2">
        {['ALL', 'OWNER', 'MANAGER', 'CASHIER', 'CHEF', 'WAITER'].map((role) => (
          <button
            key={role}
            onClick={() => setRoleFilter(role)}
            className={`fm-btn px-3 py-1.5 rounded-lg text-xs font-semibold ${
              roleFilter === role
                ? 'bg-[#B02F00] text-white'
                : 'bg-white border border-[#E7DDD0] text-[#5B4B41] hover:text-[#1F1B10]'
            }`}
          >
            {role === 'ALL' ? 'All Roles' : role}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="group"
          title="No staff members found"
          description="Add a manager, cashier, or chef to grant dashboard access."
          action={<Button href="/owner/staff/add">Add Staff Member</Button>}
        />
      ) : (
        <div className="fm-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-[#FBF7EF] border-b border-[#E7DDD0] text-[#5B4B41]">
                  <th className="px-4 py-3 font-semibold">Member</th>
                  <th className="px-4 py-3 font-semibold">Contact</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold text-right">Access</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0E7DA]">
                {filtered.map((member) => (
                  <tr key={member.id} className="hover:bg-[#FCF9F3] transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="w-8 h-8 rounded-full bg-[#FFF1EB] border border-[#FAD4C5] text-[#B02F00] font-bold text-xs flex items-center justify-center shrink-0">
                          {member.name.slice(0, 2).toUpperCase()}
                        </span>
                        <div>
                          <p className="font-semibold text-[#1F1B10]">{member.name}</p>
                          {member.createdAt && (
                            <p className="text-[11px] text-[#7C665B]">
                              Joined {new Date(member.createdAt).toLocaleDateString('en-IN')}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-[#1F1B10]">{member.email || '—'}</p>
                      <p className="text-[11px] text-[#7C665B] tabular-nums">{member.phone || '—'}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={member.role === 'OWNER' ? 'primary' : 'neutral'}>
                        {member.role}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={member.isActive ? 'success' : 'neutral'}>
                        {member.isActive ? 'Active' : 'Disabled'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {member.role !== 'OWNER' && (
                        <div className="inline-flex items-center gap-1.5 flex-wrap justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setOverrideTarget(member);
                              const effective: Record<string, boolean> = {};
                              STAFF_PERMISSION_KEYS.forEach((pk) => {
                                effective[pk] = hasStaffPermission(
                                  member.role,
                                  pk,
                                  roleMatrix,
                                  member.permissionsOverride
                                );
                              });
                              setOverrideMap(effective);
                            }}
                            className="px-2.5 py-1 rounded border border-[#DDD2C3] bg-white hover:border-[#B02F00] text-[11px] font-semibold"
                          >
                            {member.permissionsOverride ? 'Custom Perms*' : 'Perms'}
                          </button>
                          {member.phone && (
                            <a
                              target="_blank"
                              rel="noreferrer"
                              href={`https://wa.me/91${member.phone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(
                                `Hi ${member.name}, your PostiKK Aaharr ${member.role} staff login is ready!\nURL: ${typeof window !== 'undefined' ? window.location.origin : ''}/login\nEmail: ${member.email || ''}`
                              )}`}
                              className="px-2.5 py-1 rounded bg-[#15803D] text-white text-[11px] font-semibold"
                            >
                              WhatsApp
                            </a>
                          )}
                          <Button size="sm" variant="outline" onClick={() => toggleActive(member)}>
                            {member.isActive ? 'Disable' : 'Activate'}
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Guided Role Permission Templates & Matrix */}
      <div className="fm-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-[#1F1B10]">Guided Role Permissions (Who Sees What)</h2>
            <p className="text-xs text-[#7C665B]">
              Pick a quick preset or customize toggles per role. Sidebar &amp; POS actions update automatically.
            </p>
          </div>
          <Button size="sm" onClick={saveMatrix} disabled={savingPerms}>
            {savingPerms ? 'Saving...' : 'Save Role Matrix'}
          </Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          {(['SOLO_CAFE', 'WAITER_KITCHEN', 'FULL_TEAM'] as const).map((tplKey) => {
            const tpl = ROLE_PERMISSION_TEMPLATES[tplKey];
            return (
              <button
                key={tplKey}
                type="button"
                disabled={savingPerms}
                onClick={() => applyTemplate(tplKey)}
                className="text-left p-3.5 rounded-xl bg-[#FCF9F3] border border-[#E7DDD0] hover:border-[#B02F00] transition-colors space-y-1"
              >
                <p className="font-bold text-[#1F1B10]">{tpl.label}</p>
                <p className="text-[11px] text-[#7C665B]">{tpl.subtitle}</p>
              </button>
            );
          })}
        </div>

        {permMsg && (
          <p className="text-xs font-semibold text-emerald-700">{permMsg}</p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#E7DDD0] text-[#5B4B41]">
                <th className="py-2 pr-3 font-semibold">Feature / Action</th>
                {EDITABLE_ROLES.map((rk) => (
                  <th key={rk} className="px-3 py-2 text-center font-semibold">{rk}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0E7DA]">
              {STAFF_PERMISSION_KEYS.map((permKey) => (
                <tr key={permKey} className="hover:bg-[#FCF9F3]">
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-[#1F1B10]">{STAFF_PERMISSION_LABELS[permKey].label}</p>
                    <p className="text-[11px] text-[#7C665B]">{STAFF_PERMISSION_LABELS[permKey].description}</p>
                  </td>
                  {EDITABLE_ROLES.map((rk) => {
                    const checked = hasStaffPermission(rk, permKey, roleMatrix);
                    return (
                      <td key={rk} className="px-3 py-2.5 text-center">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRolePerm(rk, permKey)}
                          className="w-4 h-4 accent-[#B02F00] cursor-pointer"
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2">
          {EDITABLE_ROLES.map((rk) => {
            const visible = STAFF_PERMISSION_KEYS.filter((pk) => hasStaffPermission(rk, pk, roleMatrix));
            return (
              <div key={rk} className="p-2.5 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0] text-[11px]">
                <p className="font-bold text-[#1F1B10] mb-1">What {rk} Sees:</p>
                <p className="text-[#5B4B41]">{visible.length > 0 ? visible.join(' · ') : 'Minimal access'}</p>
              </div>
            );
          })}
        </div>
      </div>

      {overrideTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-5 space-y-4 border border-[#E7DDD0] shadow-lg text-xs">
            <div>
              <h3 className="font-bold text-sm text-[#1F1B10]">
                Custom Access for {overrideTarget.name} ({overrideTarget.role})
              </h3>
              <p className="text-[#7C665B] mt-0.5">Override individual staff permissions without changing the whole role.</p>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              {STAFF_PERMISSION_KEYS.map((pk) => (
                <label key={pk} className="flex items-center justify-between p-2 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0] cursor-pointer">
                  <div>
                    <p className="font-semibold text-[#1F1B10]">{STAFF_PERMISSION_LABELS[pk].label}</p>
                    <p className="text-[10px] text-[#7C665B]">{STAFF_PERMISSION_LABELS[pk].description}</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(overrideMap[pk])}
                    onChange={(e) => setOverrideMap((p) => ({ ...p, [pk]: e.target.checked }))}
                    className="w-4 h-4 accent-[#B02F00]"
                  />
                </label>
              ))}
            </div>
            <div className="flex gap-2 pt-2 border-t border-[#EFE7DA]">
              <button
                type="button"
                onClick={() => saveStaffOverride(true)}
                className="px-3 py-2 rounded-lg border border-[#DDD2C3] font-semibold"
              >
                Reset to {overrideTarget.role} Default
              </button>
              <button
                type="button"
                onClick={() => setOverrideTarget(null)}
                className="px-3 py-2 rounded-lg border border-[#DDD2C3]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => saveStaffOverride(false)}
                className="flex-1 py-2 rounded-lg bg-[#B02F00] text-white font-semibold"
              >
                Save Override
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
