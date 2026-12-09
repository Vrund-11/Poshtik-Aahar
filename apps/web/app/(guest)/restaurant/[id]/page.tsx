'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { api } from '@foodmart/shared';
import { useRestaurant } from '../../hooks/useRestaurants';
import { useMenu } from '../../hooks/useMenu';
import { Badge, Button, EmptyState } from '@/components/ui';

interface MenuItem {
  id: string;
  name: string;
  price: number;
  description: string;
  imageUrl?: string;
  isVeg?: boolean;
}

export default function RestaurantDetailPage() {
  const { id } = useParams();
  const router = useRouter();

  const restaurantIdStr = typeof id === 'string' ? id : '';
  const { data: restaurant, isLoading: detailsLoading } = useRestaurant(restaurantIdStr);
  const { data: menuData, isLoading: menuLoading } = useMenu(restaurantIdStr);

  const [selectedBranchId, setSelectedBranchId] = useState<string>('');

  const menuItems = useMemo(() => {
    if (!menuData) return [];
    const categories = menuData.categories || menuData || [];
    const items: MenuItem[] = [];
    categories.forEach((cat: any) => {
      if (cat.items) items.push(...cat.items);
    });
    return items.slice(0, 6);
  }, [menuData]);

  useEffect(() => {
    if (restaurant?.branches?.length > 0 && !selectedBranchId) {
      setSelectedBranchId(restaurant.branches[0].id);
    }
  }, [restaurant, selectedBranchId]);

  if (detailsLoading || menuLoading) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center">
        <div className="w-7 h-7 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!restaurant) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] p-6 flex items-center justify-center">
        <div className="max-w-md w-full">
          <EmptyState
            icon="storefront"
            title="Restaurant not found"
            description="This partner listing could not be loaded or is inactive."
            action={
              <Button href="/discover" variant="default">
                Back to Discover
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const [tablesList, setTablesList] = useState<any[]>([]);
  const [showTablePicker, setShowTablePicker] = useState(false);

  const coverUrl = restaurant.photos?.[0]?.url || restaurant.logoUrl || null;
  const branches = restaurant.branches || [];
  const activeBranch = branches.find((b: any) => b.id === selectedBranchId) || branches[0];

  useEffect(() => {
    if (!restaurant?.id) return;
    api
      .get<any>(`/restaurants/${restaurant.id}/tables`)
      .then((res: any) => {
        if (res?.success && Array.isArray(res.data)) setTablesList(res.data);
      })
      .catch(() => {});
  }, [restaurant?.id]);

  const handleReserve = () => {
    const branchToBook = selectedBranchId || activeBranch?.id;
    if (!branchToBook) return;
    router.push(`/reserve/${branchToBook}`);
  };

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-16">
      <header className="sticky top-0 z-40 bg-white border-b border-[#E7DDD0]">
        <div className="max-w-5xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/discover" className="text-[#5B4B41] hover:text-[#1F1B10]">
              <span className="material-symbols-outlined text-[20px]">arrow_back</span>
            </Link>
            <span className="text-base font-bold text-[#B02F00]">PostiKK Aaharr</span>
          </div>
          <Link href="/scan" className="text-xs font-semibold text-[#B02F00] hover:underline">
            Scan Table QR →
          </Link>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 md:px-6 pt-6 space-y-6">
        <div className="fm-card overflow-hidden grid grid-cols-1 md:grid-cols-12">
          <div className="md:col-span-5 h-56 md:h-auto bg-[#F6F0E4] flex items-center justify-center">
            {coverUrl ? (
              <img src={coverUrl} alt={restaurant.name} className="w-full h-full object-cover" />
            ) : (
              <span className="material-symbols-outlined text-4xl text-[#8C766D]">restaurant</span>
            )}
          </div>
          <div className="md:col-span-7 p-5 md:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-[#1F1B10] tracking-tight">{restaurant.name}</h1>
                <p className="text-xs text-[#5B4B41] mt-0.5">{restaurant.cuisineType || 'Dining'}</p>
              </div>
              {restaurant.rating && (
                <Badge tone="success" className="tabular-nums">
                  ★ {restaurant.rating}
                </Badge>
              )}
            </div>

            {restaurant.description && (
              <p className="text-sm text-[#5B4B41] leading-relaxed">{restaurant.description}</p>
            )}

            {branches.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-[#5B4B41]">Select Branch</p>
                <div className="flex flex-wrap gap-2">
                  {branches.map((b: any) => (
                    <button
                      key={b.id}
                      onClick={() => setSelectedBranchId(b.id)}
                      className={`fm-btn px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                        (selectedBranchId || activeBranch?.id) === b.id
                          ? 'bg-[#FFF1EB] border-[#B02F00] text-[#B02F00]'
                          : 'bg-[#FCF9F3] border-[#E7DDD0] text-[#5B4B41]'
                      }`}
                    >
                      {b.name}
                    </button>
                  ))}
                </div>
                {activeBranch?.address && <p className="text-xs text-[#7C665B]">{activeBranch.address}</p>}
              </div>
            )}

            <div className="flex flex-wrap gap-2.5 pt-2">
              {branches.length > 0 && (
                <Button onClick={handleReserve} size="default">
                  Reserve a Table
                </Button>
              )}
              <Button href={`/takeaway/${restaurant.id}/menu`} variant="outline" size="default">
                Order Takeaway
              </Button>
              <Button href="/scan" variant="secondary" size="default">
                Dine-In (Scan QR)
              </Button>
              {tablesList.length > 0 && restaurant.allowDineIn && (
                <Button variant="outline" size="default" onClick={() => setShowTablePicker((v) => !v)}>
                  Dining Here? Select Table
                </Button>
              )}
            </div>

            {showTablePicker && tablesList.length > 0 && (
              <div className="mt-3 p-4 rounded-xl bg-[#FCF9F3] border border-[#E7DDD0] space-y-2.5">
                <p className="text-xs font-bold text-[#1F1B10]">
                  Camera not scanning? Tap your physical Table Number to open its menu:
                </p>
                <div className="flex flex-wrap gap-2">
                  {tablesList.map((t) => (
                    <Link
                      key={t.id}
                      href={`/t/${t.qrCode}`}
                      className="px-3 py-2 rounded-lg border border-[#DDD2C3] bg-white hover:border-[#B02F00] text-xs font-semibold text-[#1F1B10]"
                    >
                      Table #{t.number} <span className="text-[10px] text-[#7C665B]">({t.floorName})</span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-[#1F1B10]">Featured Menu</h2>
            <Link
              href={`/takeaway/${restaurant.id}/menu`}
              className="text-xs font-semibold text-[#B02F00] hover:underline"
            >
              View Full Menu →
            </Link>
          </div>

          {menuItems.length === 0 ? (
            <EmptyState
              icon="restaurant_menu"
              title="No menu items published yet"
              description="The outlet has not added dishes to its live digital menu yet."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {menuItems.map((item) => (
                <div
                  key={item.id}
                  className="fm-card p-3.5 flex items-center gap-3.5"
                >
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-16 h-16 rounded-lg object-cover bg-[#F6F0E4] shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-lg bg-[#F6F0E4] border border-[#E7DDD0] flex items-center justify-center text-[#7C665B] shrink-0">
                      <span className="material-symbols-outlined text-[20px]">restaurant</span>
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5">
                      {typeof item.isVeg === 'boolean' && (
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            item.isVeg ? 'bg-[#15803D]' : 'bg-[#B91C1C]'
                          }`}
                        />
                      )}
                      <h3 className="text-sm font-semibold text-[#1F1B10] truncate">{item.name}</h3>
                    </div>
                    <p className="text-xs text-[#7C665B] line-clamp-1">{item.description}</p>
                    <p className="text-sm font-bold text-[#B02F00] tabular-nums">
                      ₹{Number(item.price)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
