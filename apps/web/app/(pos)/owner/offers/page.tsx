'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@foodmart/shared';

export default function OwnerOffersPage() {
  const [offers, setOffers] = useState<any[]>([]);
  const [combos, setCombos] = useState<any[]>([]);
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<Array<{ id: string; name: string; price: number }>>([]);
  const [dishRules, setDishRules] = useState<any[]>([]);
  const [tierConfig, setTierConfig] = useState<any>(null);
  const [stampConfig, setStampConfig] = useState<any>(null);

  const [title, setTitle] = useState('');
  const [discountType, setDiscountType] = useState<'PERCENT' | 'FLAT' | 'FREE_ITEM'>('PERCENT');
  const [discountValue, setDiscountValue] = useState('10');
  const [minOrderAmt, setMinOrderAmt] = useState('0');
  const [rewardItemId, setRewardItemId] = useState('');
  const [rewardLabel, setRewardLabel] = useState('');
  const [allDay, setAllDay] = useState(true);
  const [startTime, setStartTime] = useState('15:00');
  const [endTime, setEndTime] = useState('18:00');

  // Dish Punch Rule form ("Order N× -> Free")
  const [punchItemId, setPunchItemId] = useState('');
  const [punchCount, setPunchCount] = useState('4');
  const [punchMsg, setPunchMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadAll = async () => {
    setError('');
    try {
      const [offerRes, rulesRes, crmRes, catRes] = await Promise.all([
        api.get<any>('/offers'),
        api.get<any>('/crm/dish-rules').catch(() => ({ success: false })),
        api.get<any>('/crm/config').catch(() => ({ success: false })),
        api.get<any>('/owner/menus/categories').catch(() => ({ success: false })),
      ]);
      if (!offerRes.success || !rulesRes.success || !crmRes.success || !catRes.success) {
        setError('Some offer or loyalty data could not be loaded. Retry before making changes.');
      }
      if (offerRes.success && offerRes.data) {
        setOffers(offerRes.data.offers || []);
        setCombos(offerRes.data.combos || []);
      }
      if (rulesRes?.success && Array.isArray(rulesRes.data)) {
        setDishRules(rulesRes.data);
      }
      if (crmRes?.success && crmRes.data) {
        setTierConfig(crmRes.data.tierConfig || null);
        setStampConfig(crmRes.data.stampCardConfig || null);
      }
      if (catRes?.success && Array.isArray(catRes.data)) {
        const flat = catRes.data.flatMap((c: any) =>
          (c.items || []).map((i: any) => ({ id: i.id, name: i.name, price: Number(i.price) }))
        );
        setMenuItems(flat);
        if (flat.length > 0 && !punchItemId) setPunchItemId(flat[0].id);
      }
    } catch {
      setError('Could not load offers. Check your connection and retry.');
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api.post('/offers', {
        title: title.trim(),
        discountType,
        discountValue: discountType === 'FREE_ITEM' ? Number(discountValue || 0) : Number(discountValue),
        minOrderAmt: Number(minOrderAmt || 0),
        rewardItemId: discountType === 'FREE_ITEM' && rewardItemId ? rewardItemId : null,
        rewardLabel: discountType === 'FREE_ITEM' ? rewardLabel.trim() || title.trim() : null,
        startTime: allDay ? null : startTime || null,
        endTime: allDay ? null : endTime || null,
      });
      setTitle('');
      setRewardLabel('');
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'The request could not be completed. Refresh and check before retrying.');
    } finally {
      setBusy(false);
    }
  };

  const handleSuggestCombos = async () => {
    setBusy(true);
    setError('');
    try {
      const res: any = await api.post('/offers/combos/suggest', {});
      if (res.success) setSuggestions(res.data || []);
    } catch (err: any) {
      setError(err?.message || 'The request could not be completed. Refresh and check before retrying.');
    } finally {
      setBusy(false);
    }
  };

  const handlePublishCombo = async (sug: any) => {
    setBusy(true);
    setError('');
    try {
      await api.post('/offers/combos', {
        name: sug.name,
        comboPrice: sug.suggestedComboPrice,
        originalPrice: sug.originalPrice,
        itemIds: sug.itemIds,
      });
      setSuggestions((prev) => prev.filter((x) => x.name !== sug.name));
      await loadAll();
    } catch (err: any) {
      setError(err?.message || 'The request could not be completed. Refresh and check before retrying.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-lg">
      <div>
        <h2 className="font-headline-lg text-headline-lg text-primary">Offers, Happy Hours & Smart Combos</h2>
        <p className="text-sm text-on-surface-variant">
          Automatically show discount badges on the QR menu and apply best deals at bill settlement.
        </p>
      </div>

      {error && <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error} <button type="button" onClick={() => void loadAll()} className="ml-2 underline">Reload</button></div>}

      <form onSubmit={handleCreateOffer} className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
        <div className="md:col-span-2">
          <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Offer Title</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Happy Hour 10% OFF"
            className="w-full bg-surface border border-outline-variant rounded-xl px-3 py-2 text-sm"
            required
          />
        </div>
        <div>
          <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Type</label>
          <select
            value={discountType}
            onChange={(e) => setDiscountType(e.target.value as any)}
            className="w-full bg-surface border border-outline-variant rounded-xl px-3 py-2 text-sm"
          >
            <option value="PERCENT">% Percent</option>
            <option value="FLAT">₹ Flat</option>
            <option value="FREE_ITEM">🎁 Free Dish</option>
          </select>
        </div>
        <div>
          <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">
            {discountType === 'FREE_ITEM' ? 'Worth / Cap (₹)' : 'Value'}
          </label>
          <input
            type="number"
            value={discountValue}
            onChange={(e) => setDiscountValue(e.target.value)}
            className="w-full bg-surface border border-outline-variant rounded-xl px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Min Order (₹)</label>
          <input
            type="number"
            value={minOrderAmt}
            onChange={(e) => setMinOrderAmt(e.target.value)}
            placeholder="0"
            className="w-full bg-surface border border-outline-variant rounded-xl px-3 py-2 text-sm"
          />
        </div>
        <div>
          <label className="text-[10px] font-bold uppercase text-on-surface-variant flex items-center gap-1 mb-1">
            <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} />
            {allDay ? 'All Day' : 'Hours (IST)'}
          </label>
          {!allDay && (
            <div className="flex gap-1 items-center">
              <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-xl px-2 py-2 text-xs" />
              <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-full bg-surface border border-outline-variant rounded-xl px-2 py-2 text-xs" />
            </div>
          )}
        </div>
        {discountType === 'FREE_ITEM' && (
          <div className="md:col-span-5 grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Free Menu Dish (optional)</label>
              <select
                value={rewardItemId}
                onChange={(e) => {
                  const id = e.target.value;
                  setRewardItemId(id);
                  const found = menuItems.find((m) => m.id === id);
                  if (found) {
                    setDiscountValue(String(found.price));
                    if (!rewardLabel) setRewardLabel(`Free ${found.name}`);
                  }
                }}
                className="w-full bg-surface border border-outline-variant rounded-xl px-3 py-2 text-xs"
              >
                <option value="">-- Custom complimentary item --</option>
                {menuItems.map((m) => (
                  <option key={m.id} value={m.id}>{m.name} (₹{m.price})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Badge Label Shown to Guest</label>
              <input
                value={rewardLabel}
                onChange={(e) => setRewardLabel(e.target.value)}
                placeholder="e.g. Free Gulab Jamun on ₹1500+"
                className="w-full bg-surface border border-outline-variant rounded-xl px-3 py-2 text-xs"
              />
            </div>
          </div>
        )}
        <button type="submit" disabled={busy} className="py-2.5 px-4 rounded-full bg-primary text-on-primary font-bold text-xs uppercase">
          Add Offer
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-lg">
        <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-3">
          <h3 className="font-headline-sm text-sm uppercase text-primary">Active & Scheduled Offers ({offers.length})</h3>
          {offers.map((o) => (
            <div key={o.id} className="flex justify-between items-center p-3 rounded-xl bg-surface border border-outline-variant/40 text-xs">
              <div>
                <p className="font-bold text-sm">{o.title}</p>
                <p className="text-on-surface-variant">
                  {o.discountType === 'PERCENT'
                    ? `${o.discountValue}% OFF`
                    : o.discountType === 'FREE_ITEM'
                      ? o.rewardLabel || `Free Item (₹${o.discountValue})`
                      : `₹${o.discountValue} OFF`}
                  {Number(o.minOrderAmt || 0) > 0 ? ` · Min ₹${o.minOrderAmt}` : ''} ·{' '}
                  {o.startTime && o.endTime ? `${o.startTime}–${o.endTime} IST` : 'All day'} · Applied {o.ordersApplied}x
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={async () => {
                    await api.patch(`/offers/${o.id}`, { isActive: !o.isActive });
                    loadAll();
                  }}
                  className={`px-3 py-1 rounded-full font-bold ${o.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-surface-variant text-on-surface-variant'}`}
                >
                  {o.isActive ? 'ON' : 'OFF'}
                </button>
                <button
                  onClick={async () => {
                    await api.delete(`/offers/${o.id}`);
                    loadAll();
                  }}
                  className="text-error font-bold px-2"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-3">
          <div className="flex justify-between items-center">
            <h3 className="font-headline-sm text-sm uppercase text-primary">Combo Bundles ({combos.length})</h3>
            <button onClick={handleSuggestCombos} disabled={busy} className="px-3 py-1.5 rounded-full bg-on-surface text-surface text-xs font-bold">
              Suggest From 60d Orders
            </button>
          </div>
          {suggestions.map((sug) => (
            <div key={sug.name} className="p-3 rounded-xl bg-amber-50 border border-amber-300 flex justify-between items-center text-xs">
              <div>
                <p className="font-bold">{sug.name}</p>
                <p>Ordered together {sug.coOccurrences}x · Original ₹{sug.originalPrice} → Suggested ₹{sug.suggestedComboPrice}</p>
              </div>
              <button onClick={() => handlePublishCombo(sug)} className="px-3 py-1.5 rounded-full bg-primary text-on-primary font-bold">
                Publish
              </button>
            </div>
          ))}
          {combos.map((cb) => (
            <div key={cb.id} className="flex justify-between items-center p-3 rounded-xl bg-surface border border-outline-variant/40 text-xs">
              <div>
                <p className="font-bold text-sm">{cb.name}</p>
                <p className="text-on-surface-variant">
                  ₹{cb.comboPrice} <span className="line-through">₹{cb.originalPrice}</span>
                </p>
              </div>
              <button
                onClick={async () => {
                  await api.delete(`/offers/combos/${cb.id}`);
                  loadAll();
                }}
                className="text-error font-bold"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Dish Punch Cards ("Order N× -> Next Free") + Stamp/Tier Loyalty Settings */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-lg">
        <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-3">
          <div>
            <h3 className="font-headline-sm text-sm uppercase text-primary">Dish Punch Rewards ("Buy N× Get 1 Free")</h3>
            <p className="text-xs text-on-surface-variant">
              Auto-unlocks a single-use FM-XXXX reward code when a guest buys this dish N times.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 items-end text-xs">
            <div className="flex-1 min-w-[160px]">
              <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Dish</label>
              <select
                value={punchItemId}
                onChange={(e) => setPunchItemId(e.target.value)}
                className="w-full bg-surface border border-outline-variant rounded-xl px-2.5 py-2 text-xs"
              >
                {menuItems.map((m) => (
                  <option key={m.id} value={m.id}>{m.name} (₹{m.price})</option>
                ))}
              </select>
            </div>
            <div className="w-24">
              <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Count N</label>
              <input
                type="number"
                min={2}
                max={20}
                value={punchCount}
                onChange={(e) => setPunchCount(e.target.value)}
                className="w-full bg-surface border border-outline-variant rounded-xl px-2.5 py-2 text-xs"
              />
            </div>
            <button
              type="button"
              disabled={busy || !punchItemId}
              onClick={async () => {
                setBusy(true);
                try {
                  await api.post('/crm/dish-rules', {
                    menuItemId: punchItemId,
                    requiredCount: Number(punchCount || 4),
                    rewardType: 'FREE_ITEM',
                    rewardItemId: punchItemId,
                  });
                  setPunchMsg('Dish punch rule saved!');
                  await loadAll();
                } finally {
                  setBusy(false);
                }
              }}
              className="px-4 py-2 rounded-full bg-primary text-on-primary font-bold"
            >
              Save Rule
            </button>
          </div>
          {punchMsg && <p className="text-[11px] font-semibold text-emerald-700">{punchMsg}</p>}
          <div className="space-y-2">
            {dishRules.map((r) => {
              const dishName = menuItems.find((m) => m.id === r.menuItemId)?.name || 'Dish';
              return (
                <div key={r.id} className="flex justify-between items-center p-2.5 rounded-xl bg-surface border border-outline-variant/40 text-xs">
                  <span>
                    Order <strong>{r.requiredCount}× {dishName}</strong> → Free {dishName} code
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.delete(`/crm/dish-rules/${r.id}`);
                      loadAll();
                    }}
                    className="text-error font-bold"
                  >
                    Delete
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-headline-sm text-sm uppercase text-primary">Visit Stamp Card &amp; Member Tiers</h3>
              <p className="text-on-surface-variant">Auto-issues FM-XXXX stamp codes &amp; VIP repeat discounts.</p>
            </div>
            {stampConfig && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api.patch('/crm/config', {
                      stampCardConfig: { ...stampConfig, isActive: !stampConfig.isActive },
                    });
                    await loadAll();
                  } finally {
                    setBusy(false);
                  }
                }}
                className={`px-3 py-1 rounded-full font-bold ${
                  stampConfig.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-surface-variant text-on-surface-variant'
                }`}
              >
                Stamps: {stampConfig.isActive ? 'ON' : 'OFF'}
              </button>
            )}
          </div>
          {stampConfig && (
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Visits Needed</label>
                <input
                  type="number"
                  min={2}
                  max={30}
                  value={stampConfig.stampsRequired}
                  onChange={(e) => setStampConfig({ ...stampConfig, stampsRequired: Number(e.target.value) })}
                  className="w-full bg-surface border border-outline-variant rounded-lg px-2 py-1.5"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-on-surface-variant block mb-1">Reward Value (₹)</label>
                <input
                  type="number"
                  value={Number(stampConfig.rewardValue || 0)}
                  onChange={(e) => setStampConfig({ ...stampConfig, rewardValue: Number(e.target.value) })}
                  className="w-full bg-surface border border-outline-variant rounded-lg px-2 py-1.5"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await api.patch('/crm/config', { stampCardConfig: stampConfig, tierConfig });
                      setPunchMsg('Loyalty config saved!');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="w-full py-1.5 rounded-lg bg-primary text-on-primary font-bold"
                >
                  Save Loyalty
                </button>
              </div>
            </div>
          )}
          {tierConfig && (
            <div className="p-2.5 rounded-lg bg-surface border border-outline-variant/40 flex flex-wrap gap-3 justify-between items-center">
              <span>Silver ({tierConfig.silverMinVisits}+ visits): <strong>{tierConfig.silverDiscount}%</strong></span>
              <span>Gold ({tierConfig.goldMinVisits}+ visits): <strong>{tierConfig.goldDiscount}%</strong></span>
              <span>Platinum ({tierConfig.platMinVisits}+ visits): <strong>{tierConfig.platDiscount}%</strong></span>
              <button
                type="button"
                onClick={async () => {
                  await api.patch('/crm/config', { tierConfig: { ...tierConfig, isActive: !tierConfig.isActive } });
                  await loadAll();
                }}
                className={`px-2.5 py-0.5 rounded-full font-bold ${
                  tierConfig.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-surface-variant text-on-surface-variant'
                }`}
              >
                Tiers: {tierConfig.isActive ? 'ON' : 'OFF'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
