'use client';

import React, { useEffect, useState, useMemo, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '@foodmart/shared';
import { useAuthStore } from '../stores/authStore';
import {
  cacheMenuOffline,
  getCachedMenuOffline,
  cacheTablesOffline,
  getCachedTablesOffline,
  cacheTaxOffline,
  queueDineInCounterOrderOffline,
  queueCounterOrderOffline,
  getPendingOfflineCount,
  syncPendingOrders,
  settlementBlockMessage,
} from '../lib/offlineQueue';
import { printKotTicket } from '../lib/thermalPrinter';

interface MenuItem {
  id: string;
  name: string;
  price: number;
  isVeg: boolean;
  isAvailable: boolean;
  modifiers?: any[];
}

interface MenuCategory {
  id: string;
  name: string;
  items: MenuItem[];
}

interface CartLine {
  key: string;
  menuItemId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  notes: string;
  selectedModifiers?: Array<{ group?: string; name: string; price: number }>;
}

function CounterPosContent() {
  const searchParams = useSearchParams();
  const initialTableId = searchParams.get('tableId') || '';
  const user = useAuthStore((s) => s.user);

  const [orderType, setOrderType] = useState<'DINE_IN' | 'TAKEAWAY'>(
    initialTableId ? 'DINE_IN' : 'DINE_IN'
  );
  const [tables, setTables] = useState<any[]>([]);
  const [selectedTableId, setSelectedTableId] = useState<string>(initialTableId);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [activeCategory, setActiveCategory] = useState<string>('');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [takeawayPaid, setTakeawayPaid] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI' | 'CARD'>('CASH');
  const [autoPrintKot, setAutoPrintKot] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [offlineQueued, setOfflineQueued] = useState(0);
  const [modifierTarget, setModifierTarget] = useState<MenuItem | null>(null);
  const [pickedModifiers, setPickedModifiers] = useState<Record<string, Array<{ group?: string; name: string; price: number }>>>({});
  const [prepaidLinkOpen, setPrepaidLinkOpen] = useState(false);
  const [linkName, setLinkName] = useState('');
  const [linkPhone, setLinkPhone] = useState('');

  const restaurantId = user?.restaurantId;

  const loadData = async () => {
    if (!restaurantId) return;
    try {
      const menuRes: any = await api.get(`/menus/${restaurantId}/menu`);
      const cats = (menuRes.data?.categories || menuRes.data || []) as MenuCategory[];
      setCategories(cats);
      if (cats.length > 0 && !activeCategory) setActiveCategory(cats[0].name);
      await cacheMenuOffline(restaurantId, cats);
    } catch {
      const cached = await getCachedMenuOffline(restaurantId);
      if (cached) {
        setCategories(cached);
        if (cached.length > 0 && !activeCategory) setActiveCategory(cached[0].name);
      }
    }

    try {
      const bRes: any = await api.get('/owner/branches');
      const branches = bRes.data || [];
      const allTables: any[] = [];
      for (const b of branches) {
        const fRes: any = await api.get(`/owner/branches/${b.id}/floors`);
        for (const f of fRes.data || []) {
          const tRes: any = await api.get(`/owner/floors/${f.id}/tables`);
          for (const t of tRes.data || []) {
            allTables.push({ ...t, floorName: f.name });
          }
        }
      }
      setTables(allTables);
      await cacheTablesOffline(restaurantId, allTables);
      if (!selectedTableId && allTables.length > 0) {
        setSelectedTableId(allTables[0].id);
      }
    } catch {
      const cachedTables = await getCachedTablesOffline(restaurantId);
      if (cachedTables && cachedTables.length > 0) {
        setTables(cachedTables);
        if (!selectedTableId) setSelectedTableId(cachedTables[0].id);
      }
    }

    try {
      const taxRes: any = await api.get('/owner/tax', { skipAuthRedirect: true });
      if (taxRes?.success && taxRes?.data) {
        await cacheTaxOffline(restaurantId, taxRes.data);
      }
    } catch {}

    getPendingOfflineCount().then(setOfflineQueued).catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, [restaurantId]);

  const displayedItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return categories.flatMap((c) => c.items).filter((i) => i.name.toLowerCase().includes(q));
    }
    const cat = categories.find((c) => c.name === activeCategory) || categories[0];
    return cat ? cat.items : [];
  }, [categories, activeCategory, search]);

  const parseModifierGroups = (raw: any): Array<{ name: string; legacy?: boolean; required: boolean; minSelections: number; maxSelections: number; options: Array<{ name: string; price: number }> }> => {
    if (raw == null || raw === '') return [];
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(arr)) throw new Error('Invalid modifier configuration');
    const names = new Set<string>();
    const flat = arr.filter((g: any) => g && !('options' in g));
    const grouped = arr.filter((g: any) => !g || 'options' in g).map((g: any) => g ? { ...g, legacy: false } : g);
    const normalized = flat.length ? [...grouped, { name: '__legacy_options__', legacy: true, required: false, minSelections: 0, maxSelections: flat.length, options: flat }] : grouped;
    return normalized.map((g: any) => {
      const min = g?.minSelections ?? (g?.required ? 1 : 0);
      const max = g?.maxSelections ?? g?.options?.length;
      if (!g || typeof g.name !== 'string' || !g.name.trim() || names.has(g.name.trim().toLowerCase()) ||
          (g.required !== undefined && typeof g.required !== 'boolean') ||
          !Array.isArray(g.options) || !g.options.length ||
          !Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < 1 ||
          min > max || max > g.options.length || (g.required && max < 1) ||
          g.options.some((o: any) => !o || typeof o.name !== 'string' || !o.name.trim() ||
            !Number.isFinite(Number(o.price)) || Number(o.price) < 0) ||
          new Set(g.options.map((o: any) => o.name.trim().toLowerCase())).size !== g.options.length) {
        throw new Error('Invalid modifier configuration');
      }
      names.add(g.name.trim().toLowerCase());
      return { name: g.name, legacy: Boolean(g.legacy), required: Boolean(g.required), minSelections: min, maxSelections: max, options: g.options };
    });
  };

  const handleDishTap = (item: MenuItem) => {
    if (!item.isAvailable) return;
    let groups: ReturnType<typeof parseModifierGroups>;
    try { groups = parseModifierGroups(item.modifiers); }
    catch { window.alert('This item has invalid options. Ask the owner to update the menu before ordering.'); return; }
    if (groups.length > 0) {
      setPickedModifiers({});
      setModifierTarget(item);
      return;
    }
    addToCart(item, []);
  };

  const addToCart = (item: MenuItem, mods: Array<{ group?: string; name: string; price: number }> = []) => {
    if (!item.isAvailable) return;
    const modDelta = mods.reduce((s, m) => s + Number(m.price || 0), 0);
    const modifierKey = (entries: typeof mods) => JSON.stringify(entries.map((m) => [m.group || '', m.name]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
    const modKey = modifierKey(mods);
    setCart((prev) => {
      const idx = prev.findIndex(
        (c) =>
          c.menuItemId === item.id &&
          !c.notes &&
          modifierKey(c.selectedModifiers || []) === modKey
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          key: `${item.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          menuItemId: item.id,
          name: mods.length ? `${item.name} (${mods.map((m) => m.name).join(', ')})` : item.name,
          unitPrice: Number(item.price) + modDelta,
          quantity: 1,
          notes: '',
          selectedModifiers: mods,
        },
      ];
    });
  };

  const updateQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.key === key ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const toggleNoteTag = (tag: string) => {
    setOrderNotes((prev) => {
      const parts = prev.split(',').map((s) => s.trim()).filter(Boolean);
      return parts.includes(tag) ? parts.filter((p) => p !== tag).join(', ') : [...parts, tag].join(', ');
    });
  };

  const subtotal = cart.reduce((s, c) => s + c.unitPrice * c.quantity, 0);

  const handleSendKot = async () => {
    if (!restaurantId || cart.length === 0) return;
    if (orderType === 'DINE_IN' && !selectedTableId) {
      setStatusMsg('Select a table first.');
      return;
    }

    setSubmitting(true);
    setStatusMsg('');

    const idempotencyKey =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const payload = {
      restaurantId,
      orderType,
      tableId: orderType === 'DINE_IN' ? selectedTableId : undefined,
      customerName: customerName.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      items: cart.map((c) => ({
        menuItemId: c.menuItemId,
        quantity: c.quantity,
        notes: c.notes || undefined,
        selectedModifiers: c.selectedModifiers || [],
      })),
      notes: orderNotes.trim() || undefined,
      ...(orderType === 'TAKEAWAY' && takeawayPaid ? { markPaid: true, paymentMethod } : {}),
      clientIdempotencyKey: idempotencyKey,
    };

    const selectedTable = tables.find((t) => t.id === selectedTableId);
    const tableLabel =
      orderType === 'TAKEAWAY'
        ? 'Takeaway / Parcel'
        : `Table T-${selectedTable?.number ?? '?'}`;

    try {
      const res: any = await api.post('/orders/counter', payload);
      if (!res?.success || !res.data?.id) throw new Error(res?.message || 'Order response could not be verified. Check the order list before retrying.');
      let printFailed = false;
      if (autoPrintKot) {
        try { await printKotTicket({
          kotNumber: res.data?.kotNumber,
          orderId: res.data?.id || idempotencyKey,
          tableLabel,
          roundNumber: res.data?.roundNumber,
          notes: orderNotes,
          createdAt: new Date(),
          items: cart.map((c) => ({ name: c.name, quantity: c.quantity, notes: c.notes })),
        }); } catch { printFailed = true; }
      }
      setCart([]);
      setOrderNotes('');
      setStatusMsg(`KOT sent (${res.data?.tokenNumber || tableLabel}).${printFailed ? ' Printing failed; check the printer.' : ''}`);
      loadData();
    } catch (err: any) {
      const isNetworkErr =
        !navigator.onLine ||
        err?.message?.toLowerCase().includes('fetch') ||
        err?.message?.toLowerCase().includes('network');
      if (isNetworkErr) {
        try {
        if (orderType === 'DINE_IN' && selectedTableId) {
          await queueDineInCounterOrderOffline(payload, {
            tableId: selectedTableId,
            tableNumber: selectedTable?.number,
            guestName: customerName.trim() || undefined,
            guestPhone: customerPhone.trim() || undefined,
            clientIdempotencyKey: idempotencyKey,
            items: cart.map((c) => ({
              menuItemId: c.menuItemId,
              name: c.name,
              quantity: c.quantity,
              unitPrice: c.unitPrice,
              notes: c.notes || undefined,
            })),
          });
          setTables((prev) =>
            prev.map((t) =>
              t.id === selectedTableId ? { ...t, status: 'ORDER_PENDING' } : t
            )
          );
        } else {
          await queueCounterOrderOffline(payload);
        }
        let printFailed = false;
        if (autoPrintKot) {
          try { await printKotTicket({
            orderId: idempotencyKey,
            tableLabel: `${tableLabel} (OFFLINE)`,
            notes: orderNotes,
            createdAt: new Date(),
            items: cart.map((c) => ({ name: c.name, quantity: c.quantity, notes: c.notes })),
          }); } catch { printFailed = true; }
        }
        setCart([]);
        setOrderNotes('');
        const count = await getPendingOfflineCount().catch(() => null);
        if (count !== null) setOfflineQueued(count);
        setStatusMsg(`${count === null ? 'Saved offline; queue count unavailable.' : `Saved offline (${count} queued).`}${printFailed ? ' Printing failed; check the printer.' : ''}`);
        } catch (storageError: any) {
          setStatusMsg(storageError?.message || 'Could not save the order offline. Keep the cart and ask staff to check before retrying.');
        }
      } else {
        setStatusMsg(err.message || 'Failed to place counter order');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#1F1B10] tracking-tight">Counter POS</h2>
          <p className="text-xs text-[#5B4B41]">Walk-in dine-in, round additions & parcel billing</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {offlineQueued > 0 && (
            <button
              onClick={async () => {
                const res = await syncPendingOrders();
                setOfflineQueued(res.remaining);
                setStatusMsg(settlementBlockMessage(res) || `Synced ${res.synced} offline item(s).`);
              }}
              className="px-3 py-1.5 rounded-lg bg-amber-50 text-amber-800 text-xs font-semibold border border-amber-300"
            >
              Sync Offline ({offlineQueued})
            </button>
          )}
          <button
            type="button"
            onClick={() => setPrepaidLinkOpen((v) => !v)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold border bg-[#FFF4EE] border-[#F2C6B0] text-[#B02F00]"
          >
            Send Prepaid Takeaway Link
          </button>
          <button
            onClick={() => setAutoPrintKot(!autoPrintKot)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
              autoPrintKot
                ? 'bg-[#B02F00] text-white border-[#B02F00]'
                : 'bg-white border-[#DDD2C3] text-[#5B4B41]'
            }`}
          >
            Auto-Print KOT: {autoPrintKot ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {prepaidLinkOpen && restaurantId && (
        <div className="bg-white border border-[#F2C6B0] rounded-xl p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-[#1F1B10]">Share Prepaid Phone-Order Link</h3>
            <button onClick={() => setPrepaidLinkOpen(false)} className="text-[#7C665B]">Close</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input value={linkName} onChange={(e) => setLinkName(e.target.value)} placeholder="Customer Name (optional)" className="h-9 px-3 border border-[#DDD2C3] rounded-lg" />
            <input value={linkPhone} onChange={(e) => setLinkPhone(e.target.value)} placeholder="Phone # (for WhatsApp share)" className="h-9 px-3 border border-[#DDD2C3] rounded-lg" />
          </div>
          {(() => {
            const origin = typeof window !== 'undefined' ? window.location.origin : '';
            const qs = new URLSearchParams({ prepaid: '1' });
            if (linkName.trim()) qs.set('name', linkName.trim());
            if (linkPhone.trim()) qs.set('phone', linkPhone.trim());
            const url = `${origin}/takeaway/${restaurantId}/menu?${qs.toString()}`;
            return (
              <div className="flex flex-wrap items-center gap-2">
                <input readOnly value={url} className="flex-1 min-w-[200px] h-9 px-3 bg-[#FCF9F3] border border-[#E7DDD0] rounded-lg font-mono text-[11px]" />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(url);
                    setStatusMsg('Prepaid takeaway link copied!');
                  }}
                  className="px-3 py-2 rounded-lg border border-[#DDD2C3] bg-white font-semibold"
                >
                  Copy Link
                </button>
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={`https://wa.me/${linkPhone.replace(/\D/g, '') ? `91${linkPhone.replace(/\D/g, '').slice(-10)}` : ''}?text=${encodeURIComponent(
                    `Order online & pay cleanly here for quick pickup: ${url}`
                  )}`}
                  className="px-3 py-2 rounded-lg bg-[#15803D] text-white font-semibold"
                >
                  Share WhatsApp
                </a>
              </div>
            );
          })()}
        </div>
      )}

      {statusMsg && (
        <div className="p-3 rounded-lg bg-[#FFF1EB] border border-[#E7DDD0] text-[#B02F00] text-xs font-medium">
          {statusMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 65%: Controls + Menu Grid */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white p-4 rounded-xl border border-[#E7DDD0] space-y-3">
            <div className="flex flex-wrap gap-3 items-center justify-between">
              <div className="flex bg-[#EFE7D8] p-1 rounded-lg">
                {(['DINE_IN', 'TAKEAWAY'] as const).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => setOrderType(mode)}
                    className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                      orderType === mode ? 'bg-white text-[#1F1B10] shadow-sm' : 'text-[#5B4B41]'
                    }`}
                  >
                    {mode === 'DINE_IN' ? 'Dine-In Table' : 'Takeaway / Parcel'}
                  </button>
                ))}
              </div>

              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dish..."
                className="flex-1 min-w-[200px] bg-white border border-[#DDD2C3] rounded-lg px-3.5 py-1.5 text-xs font-medium outline-none focus:border-[#B02F00]"
              />
            </div>

            {orderType === 'DINE_IN' && tables.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tables.map((t) => {
                  const selected = t.id === selectedTableId;
                  const free = t.status === 'AVAILABLE';
                  return (
                    <button
                      key={t.id}
                      onClick={() => setSelectedTableId(t.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors tabular-nums ${
                        selected
                          ? 'bg-[#B02F00] text-white border-[#B02F00]'
                          : free
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      T-{String(t.number).padStart(2, '0')} · {free ? 'Free' : 'Busy'}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex gap-1.5 overflow-x-auto pb-1 hide-scrollbar">
              {categories.map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    setSearch('');
                    setActiveCategory(c.name);
                  }}
                  className={`px-3 py-1 rounded-md text-xs font-semibold whitespace-nowrap transition-colors ${
                    activeCategory === c.name && !search
                      ? 'bg-[#1F1B10] text-white'
                      : 'bg-[#FBF7EF] border border-[#E7DDD0] text-[#5B4B41] hover:text-[#1F1B10]'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {displayedItems.map((item) => (
              <button
                key={item.id}
                onClick={() => handleDishTap(item)}
                disabled={!item.isAvailable}
                className={`min-h-[84px] p-3 rounded-lg border text-left flex flex-col justify-between transition-colors ${
                  item.isAvailable
                    ? 'bg-white border-[#E7DDD0] hover:border-[#B02F00]'
                    : 'bg-[#F6F0E4] opacity-50 cursor-not-allowed border-[#E7DDD0]'
                }`}
              >
                <div className="flex justify-between items-start gap-1.5">
                  <span className="font-semibold text-xs text-[#1F1B10] line-clamp-2">{item.name}</span>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 mt-1 ${
                      item.isVeg ? 'bg-[#15803D]' : 'bg-[#B91C1C]'
                    }`}
                  />
                </div>
                <div className="flex justify-between items-center pt-2">
                  <span className="font-semibold text-sm text-[#B02F00] tabular-nums">₹{Number(item.price)}</span>
                  <span className="text-[11px] font-semibold text-[#7C665B]">
                    {item.isAvailable ? '+ Add' : 'Out'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Right 35%: Ticket & Checkout */}
        <div className="lg:col-span-4 bg-white p-4 rounded-xl border border-[#E7DDD0] h-fit sticky top-20 space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5B4B41] border-b border-[#EFE7DA] pb-2 tabular-nums">
            Current Ticket ({cart.reduce((s, c) => s + c.quantity, 0)} items)
          </h3>

          <div className="space-y-2 max-h-64 overflow-y-auto custom-scrollbar">
            {cart.length === 0 ? (
              <p className="text-xs text-[#7C665B] py-6 text-center">Tap dishes on the left to add.</p>
            ) : (
              cart.map((c) => (
                <div key={c.key} className="flex items-center justify-between gap-2 bg-[#FBF7EF] p-2.5 rounded-lg border border-[#EFE7DA] text-xs">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate text-[#1F1B10]">{c.name}</p>
                    <p className="text-[11px] text-[#7C665B] tabular-nums">₹{c.unitPrice} × {c.quantity}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => updateQty(c.key, -1)} className="w-6 h-6 rounded bg-white border border-[#E7DDD0] font-semibold">−</button>
                    <span className="font-semibold w-4 text-center tabular-nums">{c.quantity}</span>
                    <button onClick={() => updateQty(c.key, 1)} className="w-6 h-6 rounded bg-white border border-[#E7DDD0] font-semibold">+</button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {['Jain', 'No Onion', 'Less Spicy', 'Parcel Pack'].map((tag) => {
                const active = orderNotes.split(',').map((s) => s.trim()).includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleNoteTag(tag)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium border ${
                      active ? 'bg-[#B02F00] text-white border-[#B02F00]' : 'bg-white border-[#DDD2C3] text-[#5B4B41]'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            <input
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="Kitchen notes..."
              className="w-full bg-white border border-[#DDD2C3] rounded-lg px-3 py-2 text-xs outline-none focus:border-[#B02F00]"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Guest Name (opt)"
                className="bg-white border border-[#DDD2C3] rounded-lg px-3 py-2 text-xs outline-none focus:border-[#B02F00]"
              />
              <input
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="Phone (WhatsApp)"
                className="bg-white border border-[#DDD2C3] rounded-lg px-3 py-2 text-xs outline-none focus:border-[#B02F00]"
              />
            </div>
          </div>

          {orderType === 'TAKEAWAY' && (
            <div className="bg-[#FBF7EF] p-3 rounded-lg border border-[#E7DDD0] space-y-2 text-xs">
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={takeawayPaid}
                  onChange={(e) => setTakeawayPaid(e.target.checked)}
                />
                Mark Parcel Paid Now
              </label>
              {takeawayPaid && (
                <div className="flex gap-1.5">
                  {(['CASH', 'UPI', 'CARD'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPaymentMethod(m)}
                      className={`flex-1 py-1.5 rounded-md font-semibold border ${
                        paymentMethod === m ? 'bg-[#B02F00] text-white border-[#B02F00]' : 'bg-white border-[#DDD2C3]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="border-t border-[#EFE7DA] pt-3 flex justify-between items-center">
            <span className="text-xs font-semibold text-[#5B4B41]">Subtotal</span>
            <span className="font-bold text-lg text-[#B02F00] tabular-nums">₹{subtotal.toFixed(2)}</span>
          </div>

          <button
            onClick={handleSendKot}
            disabled={submitting || cart.length === 0}
            className="w-full py-2.5 bg-[#B02F00] hover:bg-[#962800] text-white rounded-lg text-xs font-semibold disabled:bg-[#EFE7D8] disabled:text-[#8C766D] disabled:cursor-not-allowed transition-colors"
          >
            {submitting ? 'Sending...' : 'Send KOT to Kitchen'}
          </button>
        </div>
      </div>

      {modifierTarget && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-[#DDD2C3] max-w-sm w-full p-5 space-y-4 text-xs shadow-xl">
            <div className="flex justify-between items-center border-b border-[#EFE7DA] pb-2.5">
              <h3 className="font-bold text-sm text-[#1F1B10]">{modifierTarget.name}</h3>
              <button onClick={() => setModifierTarget(null)} className="text-[#7C665B]">Close</button>
            </div>
            <div className="space-y-3">
              {parseModifierGroups(modifierTarget.modifiers).map((group) => (
                <div key={group.name} className="space-y-1.5">
                  <p className="font-semibold text-[#5B4B41]">{group.legacy ? 'Additional options' : group.name}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {group.options.map((opt) => {
                      const active = (pickedModifiers[group.name] || []).some((choice) => choice.name === opt.name);
                      return (
                        <button
                          key={opt.name}
                          type="button"
                          onClick={() =>
                            setPickedModifiers((prev) => {
                              const current = prev[group.name] || [];
                              const existing = current.some((choice) => choice.name === opt.name);
                              const choice = { ...(group.legacy ? {} : { group: group.name }), name: opt.name, price: Number(opt.price || 0) };
                              const next = existing ? current.filter((entry) => entry.name !== opt.name) :
                                group.maxSelections === 1 ? [choice] : current.length < group.maxSelections ? [...current, choice] : current;
                              return { ...prev, [group.name]: next };
                            })
                          }
                          className={`px-3 py-1.5 rounded-lg border font-semibold ${
                            active ? 'bg-[#B02F00] text-white border-[#B02F00]' : 'bg-[#FCF9F3] border-[#DDD2C3]'
                          }`}
                        >
                          {opt.name} {Number(opt.price) > 0 ? `(+₹${opt.price})` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                const groups = parseModifierGroups(modifierTarget.modifiers);
                const invalid = groups.find((group) => (pickedModifiers[group.name] || []).length < (group.required ? Math.max(1, group.minSelections) : group.minSelections));
                if (invalid) { window.alert(`Please select at least ${invalid.required ? Math.max(1, invalid.minSelections) : invalid.minSelections} option(s) for ${invalid.name}`); return; }
                addToCart(modifierTarget, Object.values(pickedModifiers).flat());
                setModifierTarget(null);
              }}
              className="w-full py-2.5 rounded-lg bg-[#B02F00] text-white font-bold"
            >
              Add to KOT
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CounterPosPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs font-bold">Loading POS...</div>}>
      <CounterPosContent />
    </Suspense>
  );
}
