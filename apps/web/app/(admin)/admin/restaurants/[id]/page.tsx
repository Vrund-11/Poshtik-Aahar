'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { api, getCookie, setCookie, type SetupCheck } from '@foodmart/shared';
import { Badge, Button, PageHeader, StatCard, formatInr } from '@/components/ui';
import { DietaryDot, DishPhoto, compressImageForUpload } from '@/components/DishPhoto';
import { MenuImportModal } from '../../../../(pos)/owner/_components/MenuImportModal';

import { useParams } from 'next/navigation';

export default function AdminRestaurantMasterConsole() {
  const { id } = useParams<{ id: string }>();
  const [tab, setTab] = useState<'OVERVIEW' | 'MENU' | 'CONFIG' | 'STAFF'>('OVERVIEW');
  const [data, setData] = useState<any>(null);
  const [readiness, setReadiness] = useState<{ checks: SetupCheck[]; remainingRequired: number; configured: boolean } | null>(null);
  const [menuData, setMenuData] = useState<{ categories: any[]; branches: any[]; invoices: any[] }>({
    categories: [],
    branches: [],
    invoices: [],
  });
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Overview form
  const [plan, setPlan] = useState('');
  const [status, setStatus] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  // Config form
  const [securityMode, setSecurityMode] = useState('VERIFY_CODE');
  const [allowDineIn, setAllowDineIn] = useState(true);
  const [allowTakeaway, setAllowTakeaway] = useState(true);
  const [allowReservations, setAllowReservations] = useState(true);
  const [qrOrderingPaused, setQrOrderingPaused] = useState(false);

  // Quick Add Floor / Table
  const [newFloorName, setNewFloorName] = useState('');
  const [newTableFloorId, setNewTableFloorId] = useState('');
  const [newTableNum, setNewTableNum] = useState('1');
  const [newTableCap, setNewTableCap] = useState('4');

  // Importer & Temp Password
  const [importOpen, setImportOpen] = useState(false);
  const [tempCreds, setTempCreds] = useState<{ tempPassword: string; ownerEmail: string; ownerPhone?: string } | null>(null);
  const photoUploadRef = useRef<HTMLInputElement>(null);
  const uploadTargetItemId = useRef<string | null>(null);

  const loadAll = async () => {
    try {
      setReadiness(null);
      const [restRes, menuRes, readinessRes]: any = await Promise.all([
        api.get(`/api/v1/admin/restaurants/${id}`),
        api.get(`/api/v1/admin/restaurants/${id}/menu`),
        api.get(`/api/v1/admin/restaurants/${id}/readiness`).catch(() => null),
      ]);
      if (readinessRes?.success) setReadiness(readinessRes.data);
      if (restRes?.success && restRes.data) {
        setData(restRes.data);
        setPlan(restRes.data.plan);
        setStatus(restRes.data.status);
        setSecurityMode(restRes.data.securityMode || 'VERIFY_CODE');
        setAllowDineIn(Boolean(restRes.data.allowDineIn));
        setAllowTakeaway(Boolean(restRes.data.allowTakeaway));
        setAllowReservations(Boolean(restRes.data.allowReservations));
        setQrOrderingPaused(Boolean(restRes.data.qrOrderingPaused));
      }
      if (menuRes?.success && menuRes.data) {
        setMenuData(menuRes.data);
        const firstFloor = menuRes.data.branches?.[0]?.floors?.[0]?.id;
        if (firstFloor && !newTableFloorId) setNewTableFloorId(firstFloor);
      }
    } catch (e: any) {
      setErr(e.message || 'Failed to load restaurant');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [id]);

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPlan(true);
    setMsg('');
    setErr('');
    try {
      const res: any = await api.patch(`/api/v1/admin/restaurants/${id}`, { plan, status });
      if (!res?.success) throw new Error(res?.message || 'Update failed');
      setMsg('Plan & status updated.');
      await loadAll();
    } catch (e: any) {
      setErr(e.message || 'Failed to update');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleSaveOutletConfig = async () => {
    setMsg('');
    setErr('');
    try {
      const res: any = await api.patch(`/api/v1/admin/restaurants/${id}`, {
        securityMode,
        allowDineIn,
        allowTakeaway,
        allowReservations,
        qrOrderingPaused,
      });
      if (!res?.success) throw new Error(res?.message || 'Save failed');
      setMsg('Outlet operational configuration updated.');
      await loadAll();
    } catch (e: any) {
      setErr(e.message || 'Failed to save config');
    }
  };

  const handleToggleCat = async (cat: any) => {
    await api.patch(`/api/v1/admin/restaurants/${id}/menu/categories/${cat.id}`, { isActive: !cat.isActive });
    await loadAll();
  };

  const handleToggleItem = async (item: any) => {
    await api.patch(`/api/v1/admin/restaurants/${id}/menu/items/${item.id}`, { isAvailable: !item.isAvailable });
    await loadAll();
  };

  const handleItemPriceChange = async (item: any) => {
    const next = window.prompt(`New price (INR) for ${item.name}:`, String(item.price));
    if (!next || Number(next) <= 0) return;
    await api.patch(`/api/v1/admin/restaurants/${id}/menu/items/${item.id}`, { price: Number(next) });
    await loadAll();
  };

  const handleUploadDishPhoto = async (file: File) => {
    const itemId = uploadTargetItemId.current;
    if (!itemId) return;
    const compressed = await compressImageForUpload(file);
    const fd = new FormData();
    fd.append('image', compressed);
    const token = getCookie('staff_token');
    const res = await fetch(`/api/v1/admin/restaurants/${id}/menu/items/upload-image`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      credentials: 'include',
      body: fd,
    });
    const json = await res.json();
    if (res.ok && json?.data?.url) {
      await api.patch(`/api/v1/admin/restaurants/${id}/menu/items/${itemId}`, { imageUrl: json.data.url });
      await loadAll();
    }
  };

  const handleAddFloor = async () => {
    if (!newFloorName.trim()) return;
    await api.post(`/api/v1/admin/restaurants/${id}/floors`, { name: newFloorName.trim(), sortOrder: 0 });
    setNewFloorName('');
    await loadAll();
  };

  const handleAddTable = async () => {
    if (!newTableFloorId) return;
    await api.post(`/api/v1/admin/restaurants/${id}/tables`, {
      floorId: newTableFloorId,
      number: Number(newTableNum) || 1,
      capacity: Number(newTableCap) || 4,
      isActive: true,
    });
    setNewTableNum(String((Number(newTableNum) || 1) + 1));
    await loadAll();
  };

  const handleResetOwnerPassword = async () => {
    setMsg('');
    const res: any = await api.post(`/api/v1/admin/restaurants/${id}/reset-owner-password`);
    if (res?.success && res.data) {
      setTempCreds(res.data);
      setMsg('New temporary password issued (owner must change on first login).');
    }
  };

  const handleImpersonate = async () => {
    const res: any = await api.post(`/api/v1/admin/restaurants/${id}/impersonate`);
    if (res?.success && res.accessToken) {
      setCookie('staff_token', res.accessToken);
      window.location.href = '/owner';
    }
  };

  if (loading) return <div className="p-10 text-center text-xs text-[#7C665B]">Loading master console...</div>;
  if (!data) return <div className="p-8 text-xs text-red-700">{err || 'Restaurant not found'}</div>;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin Master Control"
        title={data.name}
        subtitle={`${data.cuisineType || 'Multi-cuisine'} · Owner: ${data.owner?.email || 'No owner linked'}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" href="/admin/restaurants">
              ← Directory
            </Button>
            <Button size="sm" variant="secondary" onClick={handleImpersonate}>
              Open as Owner (20m)
            </Button>
          </div>
        }
      />

      {msg && <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{msg}</div>}
      {err && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{err}</div>}

      <section className="rounded-xl border border-[#E7DDD0] bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Configuration handoff</h2><Button size="sm" variant="outline" onClick={loadAll}>Refresh progress</Button></div>
        {readiness ? <><p className="text-sm text-[#5B4B41]">{readiness.remainingRequired ? readiness.remainingRequired + ' required checks remaining' : 'Configuration complete — operational acceptance still required'}</p><div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2">{readiness.checks.map(check=><div key={check.id} className="rounded-lg border border-[#EFE7DA] p-3 text-xs"><span className="font-semibold block">{check.label}</span><span className={check.state==='complete'?'text-emerald-700':check.state==='required'?'text-amber-800':'text-[#5B4B41]'}>{check.state==='complete'?'Configured':check.state==='required'?'Needs attention':'Optional'}</span></div>)}</div></>:<p className="text-sm text-[#5B4B41]">Checklist unavailable. Refresh progress to verify configuration.</p>}
      </section>
      <div className="flex flex-wrap gap-2 border-b border-[#E7DDD0] pb-3 text-xs">
        {[
          { key: 'OVERVIEW', label: '1. Overview & Billing' },
          { key: 'MENU', label: `2. Menu & AI Importer (${menuData.categories.length} Cats)` },
          { key: 'CONFIG', label: '3. Outlet Config & Tables' },
          { key: 'STAFF', label: `4. Staff & Support (${data.staff?.length || 0})` },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key as any)}
            className={`px-3.5 py-2 rounded-lg font-semibold border ${
              tab === t.key
                ? 'bg-[#B02F00] text-white border-[#B02F00]'
                : 'bg-white text-[#5B4B41] border-[#DDD2C3] hover:bg-[#FBF7EF]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'OVERVIEW' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Total Orders" value={data.stats?.totalOrders ?? 0} icon="receipt_long" />
            <StatCard label="All Order Value" value={formatInr(data.stats?.totalRevenue ?? 0)} icon="payments" valueClassName="text-[#15803D]" hint="Includes unpaid and cancelled orders" />
            <StatCard
              label="Avg Guest Rating"
              value={data.stats?.avgRating != null ? `${data.stats.avgRating} ★` : 'Unrated'}
              icon="star"
            />
            <StatCard
              label="Avg Prep Time"
              value={data.stats?.avgPrepTime != null ? `${data.stats.avgPrepTime} min` : 'No data yet'}
              icon="timer"
            />
          </div>

          <form onSubmit={handleSavePlan} className="fm-card p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 items-end text-xs">
            <div>
              <label className="block font-semibold text-[#5B4B41] mb-1">Subscription Plan</label>
              <select value={plan} onChange={(e) => setPlan(e.target.value)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white">
                <option value="TRIAL">TRIAL</option>
                <option value="BASIC">BASIC</option>
                <option value="GROWTH">GROWTH</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#5B4B41] mb-1">Status</label>
              <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white">
                <option value="ACTIVE">ACTIVE</option>
                <option value="TRIAL">TRIAL</option>
                <option value="EXPIRED">EXPIRED</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>
            </div>
            <Button type="submit" disabled={savingPlan}>
              {savingPlan ? 'Saving...' : 'Update Subscription'}
            </Button>
          </form>

          <div className="fm-card p-5 space-y-2 text-xs">
            <h3 className="font-bold text-sm text-[#1F1B10]">Subscription Invoice Ledger</h3>
            {menuData.invoices.length === 0 ? (
              <p className="text-[#7C665B]">No SaaS subscription invoices yet.</p>
            ) : (
              menuData.invoices.map((inv) => (
                <div key={inv.id} className="flex justify-between py-2 border-b border-[#EFE7DA] last:border-none">
                  <span>{inv.plan} ({inv.billingCycle}) · {new Date(inv.createdAt).toLocaleDateString()}</span>
                  <span className="font-bold">{formatInr(inv.amount)} · {inv.status}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'MENU' && (
        <div className="space-y-4">
          <input
            ref={photoUploadRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) handleUploadDishPhoto(f);
            }}
          />
          <div className="flex justify-between items-center">
            <p className="text-xs text-[#7C665B]">Import the initial menu from JSON or CSV, then review dishes and prices before saving.</p>
            <Button size="sm" onClick={() => setImportOpen(true)}>
              + Paste AI JSON / Import Menu
            </Button>
          </div>
          {menuData.categories.map((cat) => (
            <div key={cat.id} className="fm-card p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-[#EFE7DA] pb-2">
                <span className="font-bold text-sm">{cat.name} ({cat.items?.length || 0})</span>
                <button
                  type="button"
                  onClick={() => handleToggleCat(cat)}
                  className={`px-2.5 py-1 rounded text-[11px] font-bold ${
                    cat.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-700'
                  }`}
                >
                  Category: {cat.isActive ? 'ON' : 'OFF'}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                {(cat.items || []).map((item: any) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <DishPhoto imageUrl={item.imageUrl} name={item.name} dietaryType={item.dietaryType} isVeg={item.isVeg} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <DietaryDot dietaryType={item.dietaryType} isVeg={item.isVeg} />
                          <span className="font-semibold truncate">{item.name}</span>
                        </div>
                        <span className="text-[#B02F00] font-bold">₹{Number(item.price)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleItemPriceChange(item)}
                        className="px-2 py-1 rounded border border-[#DDD2C3] bg-white"
                      >
                        Edit ₹
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          uploadTargetItemId.current = item.id;
                          photoUploadRef.current?.click();
                        }}
                        className="px-2 py-1 rounded border border-[#DDD2C3] bg-white"
                      >
                        Photo
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleItem(item)}
                        className={`px-2 py-1 rounded font-semibold ${
                          item.isAvailable ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                        }`}
                      >
                        {item.isAvailable ? 'In Stock' : 'Sold Out'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'CONFIG' && (
        <div className="space-y-5 text-xs">
          <div className="fm-card p-5 space-y-4">
            <h3 className="font-bold text-sm">Operational Mode & Safeguards</h3>
            <div className="flex flex-wrap gap-3">
              <label className="flex items-center gap-2"><input type="checkbox" checked={allowDineIn} onChange={(e) => setAllowDineIn(e.target.checked)} /> Dine-In</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={allowTakeaway} onChange={(e) => setAllowTakeaway(e.target.checked)} /> Takeaway</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={allowReservations} onChange={(e) => setAllowReservations(e.target.checked)} /> Reservations</label>
              <label className="flex items-center gap-2 text-red-700 font-semibold"><input type="checkbox" checked={qrOrderingPaused} onChange={(e) => setQrOrderingPaused(e.target.checked)} /> Pause New QR Orders</label>
            </div>
            <div className="flex items-center gap-3">
              <select value={securityMode} onChange={(e) => setSecurityMode(e.target.value)} className="h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white">
                <option value="OPEN">OPEN</option>
                <option value="VERIFY_CODE">VERIFY_CODE (2-Digit Verify)</option>
                <option value="PREPAID_FIRST">PREPAID_FIRST</option>
              </select>
              <Button size="sm" onClick={handleSaveOutletConfig}>Save Config</Button>
            </div>
          </div>

          <div className="fm-card p-5 space-y-3">
            <h3 className="font-bold text-sm">Floors, Tables & Backup Short Codes</h3>
            <div className="flex flex-wrap gap-2">
              <input value={newFloorName} onChange={(e) => setNewFloorName(e.target.value)} placeholder="New Floor Name" className="h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white" />
              <Button size="sm" variant="outline" onClick={handleAddFloor}>+ Add Floor</Button>
              <select value={newTableFloorId} onChange={(e) => setNewTableFloorId(e.target.value)} className="h-9 px-3 border border-[#DDD2C3] rounded-lg bg-white">
                {menuData.branches.flatMap((b) => b.floors || []).map((f: any) => (
                  <option key={f.id} value={f.id}>{f.name}</option>
                ))}
              </select>
              <input value={newTableNum} onChange={(e) => setNewTableNum(e.target.value)} placeholder="Table #" className="w-20 h-9 px-2 border border-[#DDD2C3] rounded-lg bg-white" />
              <input value={newTableCap} onChange={(e) => setNewTableCap(e.target.value)} placeholder="Seats" className="w-20 h-9 px-2 border border-[#DDD2C3] rounded-lg bg-white" />
              <Button size="sm" onClick={handleAddTable}>+ Add Table</Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
              {menuData.branches.flatMap((b) => b.floors || []).flatMap((f: any) => f.tables || []).map((t: any) => (
                <div key={t.id} className="p-3 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0] flex justify-between items-center">
                  <div>
                    <p className="font-bold">Table {t.number} ({t.capacity} seats)</p>
                    <p className="text-[11px] text-[#B02F00] font-mono">Code: {t.shortCode || t.qrCode.slice(0, 6)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(`${window.location.origin}/t/${t.qrCode}`)}
                    className="px-2 py-1 rounded border border-[#DDD2C3] bg-white font-semibold"
                  >
                    Copy QR Link
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'STAFF' && (
        <div className="space-y-4 text-xs">
          <div className="fm-card p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-sm">Support & Password Recovery</h3>
              <p className="text-[#7C665B]">Generate a new single-use temporary Owner password (never stored in plaintext) or open scoped Owner session.</p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={handleResetOwnerPassword}>
                Reset Owner Temp Password
              </Button>
              <Button size="sm" onClick={handleImpersonate}>
                Open as Owner (20m)
              </Button>
            </div>
          </div>

          {tempCreds && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
              <p className="font-bold text-amber-900">Temporary Credentials (shown once):</p>
              <p className="font-mono text-sm">Email: {tempCreds.ownerEmail} · Password: {tempCreds.tempPassword}</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => navigator.clipboard?.writeText(`Login: ${window.location.origin}/login\nEmail: ${tempCreds.ownerEmail}\nTemp Password: ${tempCreds.tempPassword}`)}>
                  Copy Credentials
                </Button>
                <a
                  href={`https://wa.me/${(tempCreds.ownerPhone || '').replace(/\D/g, '')}?text=${encodeURIComponent(
                    `Welcome to PostiKK Aaharr! Login at ${window.location.origin}/login\nEmail: ${tempCreds.ownerEmail}\nTemp Password: ${tempCreds.tempPassword}\n(You will be asked to change your password on first login.)`
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                >
                  Share via WhatsApp
                </a>
              </div>
            </div>
          )}

          <div className="fm-card divide-y divide-[#EFE7DA]">
            {(data.staff || []).map((s: any) => (
              <div key={s.id} className="px-4 py-3 flex items-center justify-between">
                <div>
                  <p className="font-semibold text-[#1F1B10]">{s.name} ({s.email})</p>
                  <p className="text-[#7C665B]">{s.phone || 'No phone'}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="neutral">{s.role}</Badge>
                  <Badge tone={s.isActive ? 'success' : 'danger'}>{s.isActive ? 'Active' : 'Disabled'}</Badge>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <MenuImportModal
        open={importOpen}
        adminRestaurantId={id}
        onClose={() => setImportOpen(false)}
        onImported={loadAll}
      />
    </div>
  );
}
