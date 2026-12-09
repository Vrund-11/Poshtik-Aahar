'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useAuthStore } from '../stores/authStore';
import { useRestaurants } from '../hooks/useRestaurants';
import Navigation from '../components/Navigation';
import { EmptyState, Badge, Button } from '@/components/ui';

interface Branch {
  id: string;
  name: string;
  address: string;
}

interface Photo {
  id: string;
  url: string;
}

interface Restaurant {
  id: string;
  name: string;
  cuisineType: string;
  description: string;
  status: string;
  logoUrl?: string;
  branches?: Branch[];
  photos?: Photo[];
  rating?: string | null;
  reviewCount?: number;
  orderCount?: number;
}

export default function DiscoverPage() {
  const user = useAuthStore((s) => s.user);
  const { data: restaurants = [], isLoading: loading } = useRestaurants();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');

  const itemsToFilter = (Array.isArray(restaurants) ? restaurants : []) as Restaurant[];

  const filteredRestaurants = itemsToFilter.filter((res) => {
    const cuisine = res.cuisineType || '';
    const matchesSearch =
      res.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      cuisine.toLowerCase().includes(searchQuery.toLowerCase());
    if (selectedCategory === 'All') return matchesSearch;
    return matchesSearch && cuisine.toLowerCase().includes(selectedCategory.toLowerCase());
  });

  const getBranchLabel = (res: Restaurant) => {
    if (res.branches && res.branches.length > 0) return res.branches[0].name;
    return 'Multiple Outlets';
  };

  const getPhotoUrl = (res: Restaurant) => {
    return res.photos?.[0]?.url || res.logoUrl || null;
  };

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] pb-20 md:pb-12">
      <header className="sticky top-0 z-40 bg-[#FCF9F3]/95 backdrop-blur-sm border-b border-[#E7DDD0]">
        <div className="max-w-6xl mx-auto px-5 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Link href="/discover" className="text-lg font-bold tracking-tight text-[#B02F00]">
              PostiKK Aaharr
            </Link>
            <nav className="hidden md:flex items-center gap-5 text-xs font-semibold text-[#5B4B41]">
              <Link href="/discover" className="text-[#B02F00]">
                Discover
              </Link>
              <Link href="/orders" className="hover:text-[#1F1B10] transition-colors">
                Orders
              </Link>
              <Link href="/loyalty" className="hover:text-[#1F1B10] transition-colors">
                Rewards
              </Link>
              <Link href="/scan" className="hover:text-[#1F1B10] transition-colors">
                Scan Table QR
              </Link>
            </nav>
          </div>

          <div className="flex items-center gap-2.5">
            <Button href="/scan" size="sm">
              Scan QR
            </Button>
            <Link
              href="/profile"
              className="w-8 h-8 rounded-full bg-white border border-[#E7DDD0] hover:border-[#B02F00] flex items-center justify-center text-xs font-bold text-[#1F1B10] transition-colors"
              aria-label="Profile"
            >
              {user?.name?.slice(0, 1).toUpperCase() || (
                <span className="material-symbols-outlined text-[18px]">person</span>
              )}
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-5 pt-6 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#7C665B]">
              {itemsToFilter.length} active partner{itemsToFilter.length === 1 ? '' : 's'}
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-[#1F1B10] mt-0.5">
              {user?.name ? `Hello, ${user.name.split(' ')[0]}` : 'Explore Restaurants'}
            </h1>
            <p className="text-xs text-[#5B4B41] mt-0.5">
              Book a table, inspect live menus, or order takeaway directly from partner outlets.
            </p>
          </div>

          <div className="relative w-full md:w-72">
            <span className="material-symbols-outlined text-[#7C665B] text-[18px] absolute left-3 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search restaurants or cuisine..."
              className="w-full h-10 pl-9 pr-3.5 bg-white border border-[#DDD2C3] rounded-lg text-xs focus:outline-none focus:border-[#B02F00]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-[#E7DDD0] pb-4">
          {['All', 'Indian', 'Italian', 'Asian', 'Continental'].map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`fm-btn px-3 py-1.5 rounded-lg text-xs font-semibold ${
                selectedCategory === cat
                  ? 'bg-[#B02F00] text-white'
                  : 'bg-white border border-[#E7DDD0] text-[#5B4B41] hover:text-[#1F1B10]'
              }`}
            >
              {cat === 'All' ? 'All Outlets' : cat}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 animate-pulse">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-64 bg-[#EFE7D8] rounded-xl" />
            ))}
          </div>
        ) : filteredRestaurants.length === 0 ? (
          <EmptyState
            icon="storefront"
            title="No restaurants found"
            description={
              searchQuery
                ? `No active partners matched "${searchQuery}".`
                : 'No active partner restaurants are registered yet.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredRestaurants.map((res) => {
              const isClosed = (res.status || '').toUpperCase() === 'CLOSED';
              const cover = getPhotoUrl(res);
              return (
                <Link
                  key={res.id}
                  href={`/restaurant/${res.id}`}
                  className="fm-card-interactive overflow-hidden flex flex-col group"
                >
                  <div className="aspect-[16/10] w-full relative overflow-hidden bg-[#F6F0E4] flex items-center justify-center">
                    {cover ? (
                      <img
                        src={cover}
                        alt={res.name}
                        className={`w-full h-full object-cover fm-img-zoom ${
                          isClosed ? 'grayscale opacity-60' : ''
                        }`}
                      />
                    ) : (
                      <span className="material-symbols-outlined text-4xl text-[#8C766D]">
                        restaurant
                      </span>
                    )}
                    {res.rating && (
                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-white/95 text-[#1F1B10] border border-[#E7DDD0] text-[11px] font-semibold tabular-nums">
                        ★ {res.rating}
                      </span>
                    )}
                  </div>

                  <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="font-semibold text-base text-[#1F1B10] group-hover:text-[#B02F00] transition-colors truncate">
                          {res.name}
                        </h2>
                        <Badge tone={isClosed ? 'neutral' : 'success'}>
                          {isClosed ? 'Closed' : 'Open'}
                        </Badge>
                      </div>
                      <p className="text-xs text-[#5B4B41] truncate mt-0.5">
                        {res.cuisineType || 'Dining'} · {getBranchLabel(res)}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-[#F0E7DA] flex items-center justify-between text-[11px] text-[#7C665B]">
                      <span>{res.branches?.length || 1} branch{(res.branches?.length || 1) > 1 ? 'es' : ''}</span>
                      {typeof res.orderCount === 'number' && res.orderCount > 0 && (
                        <span className="tabular-nums">{res.orderCount} orders fulfilled</span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </main>

      <Navigation />
    </div>
  );
}
