'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useSessionStore } from '../../../stores/sessionStore';
import { useCartStore, selectCartTotal } from '../../../stores/cartStore';
import { useMenu } from '../../../hooks/useMenu';
import { useSessionOrders } from '../../../hooks/useSessionOrders';
import { api } from '@foodmart/shared';
import Link from 'next/link';
import { DishPhoto } from '@/components/DishPhoto';

interface ModifierOption {
  name: string;
  price: number;
}

interface ModifierGroup {
  name: string;
  required: boolean;
  minSelections: number;
  maxSelections: number;
  options: ModifierOption[];
}

interface MenuItem {
  id: string;
  name: string;
  nameHi?: string | null;
  price: number;
  isVeg: boolean;
  isAvailable: boolean;
  spiceLevel?: number;
  isChefSpecial?: boolean;
  isBestseller?: boolean;
  avgRating?: number;
  ratingCount?: number;
  description: string;
  imageUrl?: string;
  modifiers?: string | ModifierGroup[];
}

interface MenuCategory {
  id: string;
  name: string;
  sortOrder: number;
  items: MenuItem[];
}

export default function DineInMenuPage() {
  const { sessionId } = useParams();
  const router = useRouter();
  const { activeSession, refreshSession, requestService } = useSessionStore();

  const cartItems = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const cartTotal = useCartStore(selectCartTotal);

  const { data: menuData, isLoading: loading, error: queryError } = useMenu(activeSession?.restaurantId || null);
  const { data: sessionOrders = [] } = useSessionOrders((activeSession?.id || sessionId || null) as string | null);

  const orderedAlreadyMap = useMemo(() => {
    const map = new Map<string, { qty: number; by: string }>();
    for (const o of (sessionOrders as any[])) {
      if (o.status === 'CANCELLED') continue;
      for (const it of o.items || []) {
        const cur = map.get(it.menuItemId) || { qty: 0, by: o.orderedByName || 'Table' };
        map.set(it.menuItemId, { qty: cur.qty + Number(it.quantity || 1), by: o.orderedByName || cur.by });
      }
    }
    return map;
  }, [sessionOrders]);
  const tableRunningCount = useMemo(
    () => (sessionOrders as any[]).filter((o) => o.status !== 'CANCELLED').reduce((s, o) => s + (o.items?.reduce((a: number, b: any) => a + Number(b.quantity || 1), 0) || 0), 0),
    [sessionOrders]
  );
  const tableRunningTotal = useMemo(
    () => (sessionOrders as any[]).filter((o) => o.status !== 'CANCELLED').reduce((s, o) => s + Number(o.totalAmount || 0), 0),
    [sessionOrders]
  );
  const [selectedCategory, setSelectedCategory] = useState('');
  const [vegOnly, setVegOnly] = useState(false);
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [serviceToast, setServiceToast] = useState('');
  const [offersData, setOffersData] = useState<{ itemBadges: Record<string, string>; globalBanners: string[]; combos: any[] }>({
    itemBadges: {},
    globalBanners: [],
    combos: [],
  });
  const [guestProfile, setGuestProfile] = useState<any>(null);
  const [publicRewards, setPublicRewards] = useState<any>(null);
  const [restLinks, setRestLinks] = useState<{ googleReviewUrl?: string; instagramUrl?: string; whatsappPhone?: string } | null>(null);

  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [itemQuantity, setItemQuantity] = useState(1);
  const [selectedModifiers, setSelectedModifiers] = useState<Record<string, string[]>>({});
  const [itemNotes, setItemNotes] = useState('');

  useEffect(() => {
    if (!activeSession?.restaurantId) return;
    api.get<any>(`/offers/restaurant/${activeSession.restaurantId}/public`).then((res) => {
      if (res.success && res.data) {
        setOffersData({
          itemBadges: res.data.itemBadges || {},
          globalBanners: res.data.globalBanners || [],
          combos: res.data.combos || [],
        });
      }
    }).catch(() => {});

    api.get<any>(`/restaurants/${activeSession.restaurantId}`).then((res) => {
      if (res.success && res.data) {
        setRestLinks({
          googleReviewUrl: res.data.googleReviewUrl,
          instagramUrl: res.data.instagramUrl,
          whatsappPhone: res.data.whatsappPhone,
        });
      }
    }).catch(() => {});

    try {
      const saved = localStorage.getItem('foodmood_guest_profile');
      const phone = saved ? JSON.parse(saved).guestPhone : '';
      if (phone) {
        api.get<any>(`/crm/guest-profile?restaurantId=${activeSession.restaurantId}&phone=${encodeURIComponent(phone)}`).then((res) => {
          if (res.success && res.data) setGuestProfile(res.data);
        }).catch(() => {});
      }
      const loyTok = localStorage.getItem(`foodmart_loyalty_${activeSession.restaurantId}`);
      if (loyTok) {
        api
          .get<any>(
            `/loyalty/public-rewards?restaurantId=${activeSession.restaurantId}&loyaltyToken=${encodeURIComponent(
              loyTok
            )}`
          )
          .then((rRes) => {
            if (rRes.success && rRes.data?.recognized) setPublicRewards(rRes.data);
          })
          .catch(() => {});
      }
    } catch {}
  }, [activeSession?.restaurantId]);

  const categories = useMemo<MenuCategory[]>(() => {
    if (!menuData) return [];
    return (menuData.categories || menuData || []) as MenuCategory[];
  }, [menuData]);

  useEffect(() => {
    if (!activeSession) {
      refreshSession().then(() => {
        const fresh = useSessionStore.getState().activeSession;
        if (!fresh) router.push('/scan');
      });
    }
  }, [activeSession]);

  useEffect(() => {
    if (categories.length > 0 && !selectedCategory) {
      setSelectedCategory(categories[0].name);
    }
  }, [categories, selectedCategory]);

  const parseModifierGroups = (raw: string | ModifierGroup[] | undefined): ModifierGroup[] => {
    if (!raw) return [];
    try {
      const parsed = Array.isArray(raw) ? raw : JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const groups = parsed.filter((entry: any) => Array.isArray(entry?.options)).map((entry: any) => ({ ...entry, maxSelections: entry.maxSelections ?? entry.options.length }));
      const flat = parsed.filter((entry: any) => entry && !('options' in entry));
      if (flat.length) groups.push({ name: '__legacy_options__', required: false, minSelections: 0, maxSelections: flat.length, options: flat });
      return groups;
    } catch {
      return [];
    }
  };

  const quickAddKnownItems = (ids: string[]) => {
    if (!activeSession || !ids.length) return;
    const items = ids.map((id) => categories.flatMap((category) => category.items).find((item) => item.id === id));
    const canAdd = items.every((item) => {
      if (!item || !item.isAvailable || item.modifiers == null) return false;
      try {
        const modifiers = typeof item.modifiers === 'string' ? JSON.parse(item.modifiers) : item.modifiers;
        return Array.isArray(modifiers) && modifiers.length === 0;
      } catch { return false; }
    });
    if (!canAdd) {
      setServiceToast('Choose these items from the menu to select their options.');
      setTimeout(() => setServiceToast(''), 4000);
      return;
    }
    for (const item of items) {
      if (item) addItem({ menuItemId: item.id, name: item.name, price: Number(item.price), quantity: 1, selectedModifiers: [] }, activeSession.restaurantId);
    }
    setServiceToast('Added to cart.');
    setTimeout(() => setServiceToast(''), 2000);
  };

  const handleOpenItem = (item: MenuItem) => {
    try {
      const raw = item.modifiers;
      const entries = raw == null || raw === '' ? [] : typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!Array.isArray(entries) || entries.some((g: any) => !g || typeof g.name !== 'string' || !g.name.trim() || g.name === '__legacy_options__' ||
        (g.options !== undefined && (!Array.isArray(g.options) || g.options.some((o: any) => !o || typeof o.name !== 'string' || !o.name.trim()))))) throw new Error();
    } catch {
      alert('Modifier configuration is invalid. Please ask the restaurant to update its menu.');
      return;
    }
    setSelectedItem(item);
    setItemQuantity(1);
    setItemNotes('');

    const initialMods: Record<string, string[]> = {};
    const groups = parseModifierGroups(item.modifiers);
    groups.forEach((g) => {
      if (g.required && g.maxSelections === 1 && g.options.length > 0) {
        initialMods[g.name] = [g.options[0].name];
      } else {
        initialMods[g.name] = [];
      }
    });
    setSelectedModifiers(initialMods);
  };

  const handleQuickService = async (type: 'CALL_WAITER' | 'WATER' | 'BRING_BILL') => {
    try {
      await requestService(type);
      const label = type === 'CALL_WAITER' ? 'Waiter notified' : type === 'WATER' ? 'Water requested' : 'Bill requested';
      setServiceToast(`${label} — staff is on the way.`);
      setTimeout(() => setServiceToast(''), 3000);
    } catch (err: any) {
      setServiceToast(err.message || 'Could not reach staff');
      setTimeout(() => setServiceToast(''), 3000);
    }
  };

  const toggleDietaryTag = (tag: string) => {
    setItemNotes((prev) => {
      const parts = prev.split(',').map((s) => s.trim()).filter(Boolean);
      return parts.includes(tag) ? parts.filter((p) => p !== tag).join(', ') : [...parts, tag].join(', ');
    });
  };

  const handleModifierToggle = (groupName: string, optionName: string, maxSelections: number) => {
    const current = [...(selectedModifiers[groupName] || [])];
    const idx = current.indexOf(optionName);
    if (maxSelections === 1) {
      setSelectedModifiers({ ...selectedModifiers, [groupName]: idx > -1 ? [] : [optionName] });
    } else {
      if (idx > -1) current.splice(idx, 1);
      else if (current.length < maxSelections) current.push(optionName);
      setSelectedModifiers({ ...selectedModifiers, [groupName]: current });
    }
  };

  const computeModifiersTotal = () => {
    if (!selectedItem) return 0;
    const groups = parseModifierGroups(selectedItem.modifiers);
    let modSum = 0;
    groups.forEach((g) => {
      const chosen = selectedModifiers[g.name] || [];
      chosen.forEach((optName) => {
        const opt = g.options.find((o) => o.name === optName);
        if (opt) modSum += Number(opt.price || 0);
      });
    });
    return modSum;
  };

  const handleAddToCartClick = () => {
    if (!selectedItem || !activeSession) return;
    try {
      const raw = selectedItem.modifiers;
      if (raw != null && raw !== '' && !Array.isArray(typeof raw === 'string' ? JSON.parse(raw) : raw)) throw new Error();
    } catch {
      alert('Modifier configuration is invalid. Please ask the restaurant to update its menu.');
      return;
    }
    for (const group of parseModifierGroups(selectedItem.modifiers)) {
      const minimum = Math.max(group.required ? 1 : 0, Number.isInteger(group.minSelections) ? group.minSelections : 0);
      if ((selectedModifiers[group.name] || []).length < minimum) {
        alert(`Please select at least ${minimum} option(s) for ${group.name}`);
        return;
      }
    }
    const finalPrice = Number(selectedItem.price) + computeModifiersTotal();
    addItem(
      {
        menuItemId: selectedItem.id,
        name: selectedItem.name,
        price: finalPrice,
        quantity: itemQuantity,
        imageUrl: selectedItem.imageUrl,
        notes: itemNotes,
        selectedModifiers: Object.entries(selectedModifiers)
          .flatMap(([groupName, names]) => names.map((name) => ({ ...(groupName === '__legacy_options__' ? {} : { groupName }), name, price: 0 }))),
      },
      activeSession.restaurantId
    );
    setSelectedItem(null);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center p-6">
        <div className="w-7 h-7 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const activeCategoryData = categories.find((c) => c.name === selectedCategory) || categories[0];
  const itemsToDisplay = activeCategoryData
    ? activeCategoryData.items.filter((item) => !vegOnly || item.isVeg)
    : [];

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-28">
      {serviceToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[120] bg-[#1F1B10] text-white px-4 py-2 rounded-lg text-xs font-semibold shadow-md">
          {serviceToast}
        </div>
      )}

      {/* Top Navigation */}
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-5xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link href="/discover" className="text-[#5B4B41] hover:text-[#1F1B10]" aria-label="Back">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <h1 className="text-base font-bold text-[#1F1B10] truncate">
              {activeSession?.restaurantName || 'Menu'}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setLang(lang === 'en' ? 'hi' : 'en')}
              className="px-2.5 py-1 rounded-md border border-[#DDD2C3] bg-[#FCF9F3] text-xs font-semibold text-[#1F1B10]"
            >
              {lang === 'en' ? 'हिंदी' : 'English'}
            </button>
            <Link
              href={`/dine-in/${sessionId}/tracking`}
              className="hidden sm:inline-block px-2.5 py-1 rounded-md border border-[#E7DDD0] text-xs font-semibold text-[#5B4B41] hover:text-[#1F1B10]"
            >
              Track Orders
            </Link>
            <Link
              href={`/dine-in/${sessionId}/bill`}
              className="hidden sm:inline-block px-2.5 py-1 rounded-md border border-[#E7DDD0] text-xs font-semibold text-[#5B4B41] hover:text-[#1F1B10]"
            >
              Pay Bill
            </Link>
            <span className="px-2.5 py-1 rounded-md bg-[#B02F00] text-white text-xs font-semibold tabular-nums">
              T-{activeSession?.tableNumber}
            </span>
          </div>
        </div>
      </header>

      {/* Quick Service Strip */}
      <div className="bg-[#FBF7EF] border-b border-[#E7DDD0]">
        <div className="max-w-5xl mx-auto px-4 md:px-6 py-2 flex gap-2 overflow-x-auto hide-scrollbar text-xs">
          <button
            onClick={() => handleQuickService('CALL_WAITER')}
            className="px-3 py-1 rounded-md bg-white border border-[#E7DDD0] font-medium whitespace-nowrap hover:border-[#B02F00]"
          >
            Call Waiter
          </button>
          <button
            onClick={() => handleQuickService('WATER')}
            className="px-3 py-1 rounded-md bg-white border border-[#E7DDD0] font-medium whitespace-nowrap hover:border-[#B02F00]"
          >
            Water
          </button>
          <button
            onClick={() => handleQuickService('BRING_BILL')}
            className="px-3 py-1 rounded-md bg-white border border-[#E7DDD0] font-medium whitespace-nowrap hover:border-[#B02F00]"
          >
            Bring Bill
          </button>
          <Link
            href={`/dine-in/${sessionId}/tracking`}
            className="sm:hidden px-3 py-1 rounded-md bg-[#FFF1EB] text-[#B02F00] font-semibold whitespace-nowrap"
          >
            Track Orders
          </Link>
        </div>
      </div>

      <main className="max-w-5xl mx-auto px-4 md:px-6 pt-5 space-y-5">
        {queryError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
            Could not load menu. Please refresh.
          </div>
        )}

        {/* Loyalty / Offers / Combos */}
        {(publicRewards || guestProfile || offersData.globalBanners.length > 0 || offersData.combos.length > 0) && (
          <div className="space-y-2.5">
            {publicRewards?.recognized && (
              <div className="p-3.5 rounded-xl bg-[#FFF8F3] border border-[#F2C6B0] text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold text-[#1F1B10]">
                    🎁 Welcome back, {publicRewards.customerName} · {publicRewards.pointsBalance} pts
                    {publicRewards.stampsRequired
                      ? ` · ${publicRewards.stampsCount}/${publicRewards.stampsRequired} stamps`
                      : ''}
                  </p>
                  {publicRewards.rewardCodes?.length > 0 && (
                    <span className="font-semibold text-[#B02F00]">
                      {publicRewards.rewardCodes.length} Reward(s) Ready at Bill
                    </span>
                  )}
                </div>
                {publicRewards.rewardCodes?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {publicRewards.rewardCodes.map((rc: any) => (
                      <span
                        key={rc.id}
                        className="px-2 py-0.5 rounded bg-white border border-[#B02F00]/40 font-mono font-semibold text-[11px] text-[#B02F00]"
                      >
                        {rc.code} · {rc.title}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
            {guestProfile && guestProfile.visitsCount > 0 && (
              <div className="p-3.5 rounded-xl bg-white border border-[#E7DDD0] text-xs flex flex-wrap justify-between items-center gap-2">
                <div>
                  <p className="font-semibold text-[#1F1B10]">
                    Welcome back, {guestProfile.customerName}
                    {guestProfile.tier ? ` · ${guestProfile.tier} (${guestProfile.tierDiscountPercent}% off)` : ''}
                    {guestProfile.stampsRequired ? ` · ${guestProfile.stampsCount}/${guestProfile.stampsRequired} stamps` : ''}
                  </p>
                  {guestProfile.usualItems?.length > 0 && (
                    <p className="text-[#7C665B]">
                      Usual: {guestProfile.usualItems.map((u: any) => u.name).join(' + ')}
                    </p>
                  )}
                </div>
                {guestProfile.usualItems?.length > 0 && (
                  <button
                    onClick={() => {
                      quickAddKnownItems(guestProfile.usualItems.map((item: any) => item.menuItemId));
                    }}
                    className="px-3 py-1 rounded-md bg-[#B02F00] text-white font-semibold"
                  >
                    Choose from menu
                  </button>
                )}
              </div>
            )}

            {offersData.globalBanners.length > 0 && (
              <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium">
                {offersData.globalBanners.join(' · ')}
              </div>
            )}

            {offersData.combos.length > 0 && (
              <div className="flex gap-2 overflow-x-auto pb-1 hide-scrollbar">
                {offersData.combos.map((cb) => (
                  <button
                    key={cb.id}
                    onClick={() => {
                      quickAddKnownItems((cb.items || []).map((item: any) => item.id));
                    }}
                    className="px-3 py-2 rounded-lg bg-white border border-[#E7DDD0] hover:border-[#B02F00] text-left text-xs whitespace-nowrap"
                  >
                    <span className="font-semibold block">{cb.name}</span>
                    <span className="text-[#B02F00] font-semibold tabular-nums">₹{cb.comboPrice}</span>{' '}
                    <span className="line-through text-[#8C766D] tabular-nums">₹{cb.originalPrice}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
          {/* Categories */}
          <aside className="md:col-span-3 space-y-3">
            <div className="flex md:flex-col gap-1.5 overflow-x-auto pb-1 hide-scrollbar">
              {categories.map((c) => (
                <button
                  key={c.name}
                  onClick={() => setSelectedCategory(c.name)}
                  className={`px-3 py-2 rounded-lg text-xs font-semibold text-left whitespace-nowrap transition-colors ${
                    selectedCategory === c.name
                      ? 'bg-[#FFF1EB] text-[#B02F00]'
                      : 'bg-white border border-[#E7DDD0] md:border-transparent text-[#5B4B41] hover:bg-white'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>

            <label className="flex items-center justify-between bg-white border border-[#E7DDD0] rounded-lg px-3 py-2 cursor-pointer text-xs font-semibold text-[#5B4B41]">
              <span>Veg Only</span>
              <input
                type="checkbox"
                checked={vegOnly}
                onChange={(e) => setVegOnly(e.target.checked)}
                className="accent-[#15803D] w-4 h-4"
              />
            </label>
          </aside>

          {/* Menu Items */}
          <section className="md:col-span-9 space-y-3">
            {tableRunningCount > 0 && (
              <div className="rounded-xl bg-[#FFF4EE] border border-[#F2C6B0] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1F1B10]">
                  Table Ordered So Far: <strong className="text-[#B02F00]">{tableRunningCount} items · ₹{tableRunningTotal}</strong>
                </span>
                <Link href={`/dine-in/${sessionId}/tracking`} className="font-bold text-[#B02F00] hover:underline">
                  View Live Orders →
                </Link>
              </div>
            )}
            <h2 className="text-lg font-bold text-[#1F1B10] border-b border-[#E7DDD0] pb-2">
              {selectedCategory || 'Menu'}
            </h2>

            {itemsToDisplay.length === 0 ? (
              <div className="bg-white border border-[#E7DDD0] rounded-xl p-8 text-center text-xs text-[#7C665B]">
                No dishes match your filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {itemsToDisplay.map((item) => {
                  const already = orderedAlreadyMap.get(item.id);
                  return (
                  <div
                    key={item.id}
                    onClick={() => handleOpenItem(item)}
                    className="bg-white border border-[#E7DDD0] hover:border-[#B02F00] rounded-xl p-3.5 flex gap-3.5 cursor-pointer transition-colors"
                  >
                    <div className="w-20 h-20 rounded-lg overflow-hidden bg-[#F6F0E4] shrink-0 relative border border-[#E7DDD0]">
                      <DishPhoto
                        imageUrl={item.imageUrl}
                        name={item.name}
                        isVeg={item.isVeg}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                      {already && (
                        <span className="inline-block px-2 py-0.5 rounded bg-amber-50 border border-amber-300 text-amber-800 text-[10px] font-semibold w-fit">
                          Already ordered on table ({already.qty}× by {already.by})
                        </span>
                      )}
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-3 h-3 border ${item.isVeg ? 'border-[#15803D]' : 'border-[#B91C1C]'} rounded-sm flex items-center justify-center shrink-0`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${item.isVeg ? 'bg-[#15803D]' : 'bg-[#B91C1C]'}`} />
                          </span>
                          <h3 className="font-semibold text-sm text-[#1F1B10] truncate">
                            {lang === 'hi' && item.nameHi ? item.nameHi : item.name}
                          </h3>
                        </div>
                        {(item.isChefSpecial || item.isBestseller || offersData.itemBadges[item.id] || (item.ratingCount && item.ratingCount >= 3)) && (
                          <div className="flex gap-1 mt-1 flex-wrap">
                            {(item.ratingCount ?? 0) >= 3 && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 tabular-nums">
                                ★ {Number(item.avgRating || 0).toFixed(1)} ({item.ratingCount})
                              </span>
                            )}
                            {(item.ratingCount ?? 0) >= 5 && Number(item.avgRating || 0) >= 4.5 && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800">
                                Top Rated
                              </span>
                            )}
                            {offersData.itemBadges[item.id] && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
                                {offersData.itemBadges[item.id]}
                              </span>
                            )}
                            {item.isBestseller && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#FFF1EB] text-[#B02F00]">
                                Bestseller
                              </span>
                            )}
                            {item.isChefSpecial && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#F6F0E4] text-[#5B4B41]">
                                Chef&apos;s Special
                              </span>
                            )}
                          </div>
                        )}
                        <p className="text-xs text-[#7C665B] line-clamp-2 mt-1">{item.description}</p>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <span className="font-bold text-sm text-[#1F1B10] tabular-nums">₹{Number(item.price)}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenItem(item);
                          }}
                          className="px-3 py-1 rounded-md bg-[#FFF1EB] hover:bg-[#B02F00] text-[#B02F00] hover:text-white text-xs font-semibold transition-colors"
                        >
                          Customize & Add
                        </button>
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            )}

            {(restLinks?.googleReviewUrl || restLinks?.instagramUrl || restLinks?.whatsappPhone) && (
              <div className="pt-2 flex flex-wrap gap-2 text-xs">
                {restLinks.googleReviewUrl && (
                  <a href={restLinks.googleReviewUrl} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg bg-white border border-[#E7DDD0] font-medium">
                    Rate on Google
                  </a>
                )}
                {restLinks.instagramUrl && (
                  <a href={restLinks.instagramUrl} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg bg-white border border-[#E7DDD0] font-medium">
                    Instagram
                  </a>
                )}
                {restLinks.whatsappPhone && (
                  <a href={`https://wa.me/91${restLinks.whatsappPhone.replace(/\D/g, '').slice(-10)}`} target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded-lg bg-[#15803D] text-white font-medium">
                    WhatsApp Us
                  </a>
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Bottom Sticky Cart Bar */}
      {cartItems.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-xl z-40 bg-[#1F1B10] text-white px-4 py-3 rounded-xl shadow-lg flex items-center justify-between gap-4">
          <div>
            <p className="text-[11px] text-white/75 tabular-nums">{cartItems.length} item(s) in basket</p>
            <p className="font-bold text-base tabular-nums">₹{cartTotal}</p>
          </div>
          <Link
            href={`/dine-in/${sessionId}/cart`}
            className="px-4 py-2 rounded-lg bg-[#B02F00] hover:bg-[#962800] text-white text-xs font-semibold flex items-center gap-1.5"
          >
            Go to Cart
            <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
          </Link>
        </div>
      )}

      {/* Customization Modal */}
      {selectedItem && (
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="absolute inset-0 bg-black/50" onClick={() => setSelectedItem(null)} />
          <div className="relative w-full max-w-lg bg-white rounded-t-xl sm:rounded-xl border border-[#E7DDD0] max-h-[88vh] overflow-y-auto z-10 p-5 space-y-5">
            <div className="flex justify-between items-start gap-3 border-b border-[#EFE7DA] pb-3">
              <div>
                <h2 className="font-bold text-lg text-[#1F1B10]">{selectedItem.name}</h2>
                <p className="text-xs text-[#5B4B41] mt-0.5">{selectedItem.description}</p>
              </div>
              <button
                onClick={() => setSelectedItem(null)}
                className="p-1 rounded-md border border-[#E7DDD0] text-[#5B4B41]"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {parseModifierGroups(selectedItem.modifiers).map((g) => (
              <section key={g.name} className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#5B4B41]">{g.name === '__legacy_options__' ? 'Additional options' : g.name}</h3>
                  {g.required && (
                    <span className="text-[10px] bg-[#FFF1EB] text-[#B02F00] px-2 py-0.5 rounded font-semibold">
                      Required
                    </span>
                  )}
                </div>
                <div className="space-y-1.5">
                  {g.options.map((opt) => {
                    const isSelected = (selectedModifiers[g.name] || []).includes(opt.name);
                    return (
                      <label
                        key={opt.name}
                        className={`flex items-center justify-between p-3 rounded-lg cursor-pointer border text-xs ${
                          isSelected ? 'bg-[#FFF1EB] border-[#B02F00]' : 'bg-[#FCF9F3] border-[#E7DDD0]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type={g.maxSelections === 1 ? 'radio' : 'checkbox'}
                            name={g.name}
                            checked={isSelected}
                            onChange={() => handleModifierToggle(g.name, opt.name, g.maxSelections)}
                            className="accent-[#B02F00]"
                          />
                          <span className="font-semibold text-[#1F1B10]">{opt.name}</span>
                        </div>
                        {Number(opt.price) > 0 && (
                          <span className="font-semibold text-[#B02F00] tabular-nums">+₹{Number(opt.price)}</span>
                        )}
                      </label>
                    );
                  })}
                </div>
              </section>
            ))}

            <section className="space-y-2">
              <p className="text-xs font-semibold text-[#5B4B41]">Dietary & Kitchen Notes</p>
              <div className="flex flex-wrap gap-1.5">
                {['Jain', 'No Onion', 'No Garlic', 'Less Spicy', 'Extra Spicy'].map((tag) => {
                  const active = itemNotes.split(',').map((s) => s.trim()).includes(tag);
                  return (
                    <button
                      type="button"
                      key={tag}
                      onClick={() => toggleDietaryTag(tag)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border ${
                        active ? 'bg-[#B02F00] text-white border-[#B02F00]' : 'bg-white border-[#DDD2C3] text-[#5B4B41]'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
              <textarea
                className="w-full bg-white border border-[#DDD2C3] p-2.5 rounded-lg text-xs outline-none focus:border-[#B02F00]"
                rows={2}
                placeholder="Optional note for kitchen..."
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
              />
            </section>

            <div className="pt-3 border-t border-[#EFE7DA] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 bg-[#F6F0E4] px-2.5 py-1 rounded-lg border border-[#E7DDD0]">
                <button
                  onClick={() => setItemQuantity((prev) => Math.max(1, prev - 1))}
                  className="w-7 h-7 rounded bg-white font-bold text-[#1F1B10]"
                >
                  −
                </button>
                <span className="font-semibold text-sm w-5 text-center tabular-nums">{itemQuantity}</span>
                <button
                  onClick={() => setItemQuantity((prev) => prev + 1)}
                  className="w-7 h-7 rounded bg-white font-bold text-[#1F1B10]"
                >
                  +
                </button>
              </div>

              <button
                onClick={handleAddToCartClick}
                className="flex-1 bg-[#B02F00] hover:bg-[#962800] text-white py-2.5 px-4 rounded-lg font-semibold text-xs flex justify-center items-center gap-2 transition-colors"
              >
                Add to basket · ₹{(Number(selectedItem.price) + computeModifiersTotal()) * itemQuantity}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
