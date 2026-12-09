'use client';

import React, { useState, useTransition } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

export default function SearchInput({ initialValue = '' }: { initialValue?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState(initialValue);
  const [isPending, startTransition] = useTransition();

  const handleSearchSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const params = new URLSearchParams(searchParams.toString());
    if (search) {
      params.set('search', search);
    } else {
      params.delete('search');
    }

    startTransition(() => {
      router.push(`/?${params.toString()}`);
    });
  };

  return (
    <form onSubmit={handleSearchSubmit} className="relative">
      <div className="flex items-center w-full h-11 bg-white border border-[#DDD2C3] rounded-lg px-3.5 gap-2.5 focus-within:border-[#B02F00]">
        <span className="material-symbols-outlined text-[#7C665B] text-[18px]">
          {isPending ? 'sync' : 'search'}
        </span>
        <input
          className="flex-1 bg-transparent border-none focus:ring-0 text-sm text-[#1F1B10] placeholder:text-[#8C766D] focus:outline-none"
          placeholder="Search restaurants or dishes..."
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button
          type="submit"
          className="px-3 py-1 bg-[#B02F00] text-white rounded-md text-xs font-semibold hover:bg-[#962800] transition-colors"
        >
          Search
        </button>
      </div>
    </form>
  );
}
