'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { api } from '@foodmart/shared';
import { useCartStore, selectCartTotal } from '../../../stores/cartStore';
import { useRestaurant } from '../../../hooks/useRestaurants';
import { useMenu } from '../../../hooks/useMenu';
import { Button, EmptyState } from '@/components/ui';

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
  price: number;
  isVeg: boolean;
  isAvailable: boolean;
  avgRating?: number;
  ratingCount?: number;
  description: string;
  imageUrl?: string;
  modifiers?: string;
}

interface MenuCategory {
  id: string;
  name: string;
  sortOrder: number;
  items: MenuItem[];
}

export default function TakeawayMenuPage() {
  const { restaurantId } = useParams();
  const cartItems = useCartStore((s) => s.items);
  const addItem = useCartStore((s) => s.addItem);
  const cartTotal = useCartStore(selectCartTotal);

  const restaurantIdStr = typeof restaurantId === 'string' ? restaurantId : '';
  const [cartQuery, setCartQuery] = useState('');
  const [publicRewards, setPublicRewards] = useState<any>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.search) setCartQuery(window.location.search);
    if (!restaurantIdStr) return;
    const loyTok = localStorage.getItem(`foodmart_loyalty_${restaurantIdStr}`);
    if (loyTok) {
      api
        .get<any>(
          `/loyalty/public-rewards?restaurantId=${restaurantIdStr}&loyaltyToken=${encodeURIComponent(
            loyTok
          )}`
        )
        .then((res) => {
          if (res.success && res.data?.recognized) setPublicRewards(res.data);
        })
        .catch(() => {});
    }
  }, [restaurantIdStr]);
  const { data: restaurant, isLoading: detailsLoading } = useRestaurant(restaurantIdStr);
  const { data: menuData, isLoading: menuLoading } = useMenu(restaurantIdStr);

  const [selectedCategory, setSelectedCategory] = useState('');
  const [vegOnly, setVegOnly] = useState(false);

  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [itemQuantity, setItemQuantity] = useState(1);
  const [selectedModifiers, setSelectedModifiers] = useState<Record<string, string[]>>({});
  const [itemNotes, setItemNotes] = useState('');

  const restaurantName = restaurant?.name || '';
  const loading = detailsLoading || menuLoading;

  const categories = useMemo<MenuCategory[]>(() => {
    if (!menuData) return [];
    return (menuData.categories || menuData || []) as MenuCategory[];
  }, [menuData]);

  useEffect(() => {
    if (categories.length > 0 && !selectedCategory) {
      setSelectedCategory(categories[0].name);
    }
  }, [categories, selectedCategory]);

  const parseModifierGroups = (raw: string | undefined): ModifierGroup[] => {
    if (!raw) return [];
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed) || parsed.some((g: any) => !g || typeof g.name !== 'string' || !g.name.trim() || g.name === '__legacy_options__' ||
      (g.options !== undefined && (!Array.isArray(g.options) || g.options.some((o: any) => !o || typeof o.name !== 'string' || !o.name.trim()))))) throw new Error('Invalid modifiers');
    const groups = parsed.filter((g: any) => Array.isArray(g.options)).map((g: any) => ({ ...g, maxSelections: g.maxSelections ?? g.options.length }));
    const flat = parsed.filter((g: any) => g.options === undefined);
    if (flat.length) groups.push({ name: '__legacy_options__', required: false, minSelections: 0, maxSelections: flat.length, options: flat });
    return groups;
  };

  const handleOpenItem = (item: MenuItem) => {
    try { parseModifierGroups(item.modifiers); } catch {
      alert('Modifier configuration is invalid. Please ask the restaurant to update its menu.'); return;
    }
    setSelectedItem(item);
    setItemQuantity(1);
    setItemNotes('');
    const initialMods: Record<string, string[]> = {};
    if (item.modifiers) {
      try {
        const groups = parseModifierGroups(item.modifiers);
        groups.forEach((g) => {
          initialMods[g.name] =
            g.required && g.maxSelections === 1 && g.options.length > 0 ? [g.options[0].name] : [];
        });
      } catch {}
    }
    setSelectedModifiers(initialMods);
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

  const selectedExtraCost = selectedItem ? parseModifierGroups(selectedItem.modifiers).reduce((sum, group) =>
    sum + (selectedModifiers[group.name] || []).reduce((total, name) =>
      total + Number(group.options.find((option) => option.name === name)?.price || 0), 0), 0) : 0;

  const handleAddToCartClick = () => {
    if (!selectedItem || !restaurantId) return;
    try {
      if (selectedItem.modifiers && !Array.isArray(JSON.parse(selectedItem.modifiers))) throw new Error();
    } catch {
      alert('Modifier configuration is invalid. Please ask the restaurant to update its menu.');
      return;
    }
    let extraCost = 0;
    if (selectedItem.modifiers) {
      try {
        const groups = parseModifierGroups(selectedItem.modifiers);
        for (const g of groups) {
          const selected = selectedModifiers[g.name] || [];
          const minimum = Math.max(g.required ? 1 : 0, Number.isInteger(g.minSelections) ? g.minSelections : 0);
          if (selected.length < minimum) {
            alert(`Please select at least ${minimum} option(s) for ${g.name}`);
            return;
          }
          selected.forEach((optName) => {
            const optObj = g.options.find((o) => o.name === optName);
            if (optObj) extraCost += Number(optObj.price);
          });
        }
      } catch {}
    }

    addItem(
      {
        menuItemId: selectedItem.id,
        name: selectedItem.name,
        price: Number(selectedItem.price) + extraCost,
        quantity: itemQuantity,
        imageUrl: selectedItem.imageUrl,
        notes: itemNotes,
        selectedModifiers: Object.entries(selectedModifiers)
          .flatMap(([groupName, names]) => names.map((name) => ({ ...(groupName === '__legacy_options__' ? {} : { groupName }), name, price: 0 }))),
      },
      String(restaurantId)
    );
    setSelectedItem(null);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center">
        <div className="w-7 h-7 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  const currentCat = categories.find((c) => c.name === selectedCategory) || categories[0];
  const visibleItems = (currentCat?.items || []).filter((i) => (!vegOnly || i.isVeg) && i.isAvailable);

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-24">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link href={`/restaurant/${restaurantId}`} className="text-[#5B4B41] hover:text-[#1F1B10]">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <div className="min-w-0">
              <p className="font-bold text-sm text-[#1F1B10] truncate">{restaurantName || 'Takeaway Menu'}</p>
              <p className="text-[11px] text-[#7C665B]">Self-pickup ordering</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setVegOnly(!vegOnly)}
              className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                vegOnly
                  ? 'bg-emerald-50 border-emerald-600 text-emerald-700'
                  : 'bg-[#FCF9F3] border-[#E7DDD0] text-[#5B4B41]'
              }`}
            >
              Veg Only
            </button>
            <Button href={`/takeaway/${restaurantId}/cart${cartQuery}`} size="sm">
              Cart ({cartItems.reduce((s, c) => s + c.quantity, 0)})
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 pt-6 space-y-5">
        {publicRewards?.recognized && (
          <div className="p-3 rounded-xl bg-[#FFF8F3] border border-[#F2C6B0] text-xs space-y-1.5">
            <p className="font-bold text-[#1F1B10]">
              🎁 Welcome back, {publicRewards.customerName} · {publicRewards.pointsBalance} pts
              {publicRewards.rewardCodes?.length > 0
                ? ` · ${publicRewards.rewardCodes.length} Reward Code(s) ready at cart`
                : ''}
            </p>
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

        <div className="flex gap-2 overflow-x-auto pb-1 hide-scrollbar">
          {categories.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.name)}
              className={`fm-btn px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                selectedCategory === cat.name
                  ? 'bg-[#B02F00] text-white'
                  : 'bg-white border border-[#E7DDD0] text-[#5B4B41]'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>

        {visibleItems.length === 0 ? (
          <EmptyState
            icon="restaurant_menu"
            title="No dishes found"
            description="Try toggling Veg Only or selecting another menu category."
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleItems.map((item) => (
              <div
                key={item.id}
                onClick={() => handleOpenItem(item)}
                className="fm-card-interactive p-4 flex flex-col justify-between gap-3 cursor-pointer"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          item.isVeg ? 'bg-[#15803D]' : 'bg-[#B91C1C]'
                        }`}
                      />
                      <h3 className="font-semibold text-sm text-[#1F1B10] truncate">{item.name}</h3>
                    </div>
                    <span className="font-bold text-sm text-[#B02F00] tabular-nums shrink-0">
                      ₹{Number(item.price)}
                    </span>
                  </div>
                  {item.description && (
                    <p className="text-xs text-[#7C665B] line-clamp-2">{item.description}</p>
                  )}
                  {(item.ratingCount ?? 0) >= 3 && (
                    <div className="flex gap-1.5 items-center">
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 tabular-nums">
                        ★ {Number(item.avgRating || 0).toFixed(1)} ({item.ratingCount})
                      </span>
                      {(item.ratingCount ?? 0) >= 5 && Number(item.avgRating || 0) >= 4.5 && (
                        <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800">
                          Top Rated
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <Button size="sm" variant="outline" className="w-full">
                  Customize & Add
                </Button>
              </div>
            ))}
          </div>
        )}
      </main>

      {cartItems.length > 0 && (
        <div className="fixed bottom-4 left-4 right-4 max-w-md mx-auto z-40">
          <Link
            href={`/takeaway/${restaurantId}/cart${cartQuery}`}
            className="bg-[#B02F00] hover:bg-[#962800] text-white px-5 py-3.5 rounded-xl shadow-lg flex items-center justify-between text-xs font-semibold transition-colors"
          >
            <span className="tabular-nums">
              {cartItems.reduce((s, c) => s + c.quantity, 0)} items · ₹{cartTotal}
            </span>
            <span>Review Basket →</span>
          </Link>
        </div>
      )}

      {selectedItem && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full max-w-lg rounded-t-2xl sm:rounded-xl border border-[#E7DDD0] p-5 space-y-4 max-h-[85vh] overflow-y-auto shadow-lg text-xs">
            <div className="flex justify-between items-start border-b border-[#EFE7DA] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#1F1B10]">{selectedItem.name}</h3>
                <p className="text-[#7C665B] mt-0.5">{selectedItem.description}</p>
              </div>
              <button onClick={() => setSelectedItem(null)} className="text-[#5B4B41]">
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </div>

            {selectedItem.modifiers && (() => {
              try {
                const groups = parseModifierGroups(selectedItem.modifiers);
                return groups.map((g) => (
                  <div key={g.name} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#1F1B10]">{g.name === '__legacy_options__' ? 'Additional options' : g.name}</span>
                      {g.required && <span className="text-[10px] font-semibold text-[#B02F00]">Required</span>}
                    </div>
                    <div className="space-y-1.5">
                      {g.options.map((opt) => {
                        const checked = (selectedModifiers[g.name] || []).includes(opt.name);
                        return (
                          <label
                            key={opt.name}
                            className={`flex items-center justify-between p-2.5 rounded-lg border cursor-pointer ${
                              checked ? 'bg-[#FFF1EB] border-[#B02F00]' : 'bg-[#FCF9F3] border-[#E7DDD0]'
                            }`}
                          >
                            <span className="flex items-center gap-2 font-medium">
                              <input
                                type={g.maxSelections === 1 ? 'radio' : 'checkbox'}
                                name={g.name}
                                checked={checked}
                                onChange={() => handleModifierToggle(g.name, opt.name, g.maxSelections)}
                              />
                              {opt.name}
                            </span>
                            {Number(opt.price) > 0 && (
                              <span className="font-semibold text-[#B02F00] tabular-nums">
                                +₹{Number(opt.price)}
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ));
              } catch {
                return null;
              }
            })()}

            <div>
              <label className="font-semibold text-[#5B4B41] block mb-1">Special Instructions</label>
              <input
                value={itemNotes}
                onChange={(e) => setItemNotes(e.target.value)}
                placeholder="No onion, less spicy..."
                className="w-full h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg"
              />
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-[#EFE7DA]">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setItemQuantity((p) => Math.max(1, p - 1))}
                  className="w-8 h-8 rounded-lg border border-[#DDD2C3] font-bold"
                >
                  −
                </button>
                <span className="font-bold text-sm w-6 text-center tabular-nums">{itemQuantity}</span>
                <button
                  type="button"
                  onClick={() => setItemQuantity((p) => p + 1)}
                  className="w-8 h-8 rounded-lg border border-[#DDD2C3] font-bold"
                >
                  +
                </button>
              </div>
              <Button onClick={handleAddToCartClick} size="lg">
                Add to basket · ₹{(Number(selectedItem.price) + selectedExtraCost) * itemQuantity}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
