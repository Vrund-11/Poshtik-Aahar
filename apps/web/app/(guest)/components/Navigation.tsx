'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function Navigation() {
  const pathname = usePathname();

  if (pathname === '/guest-login' || pathname === '/guest-register') {
    return null;
  }

  const navItems = [
    { label: 'Explore', path: '/discover', icon: 'explore' },
    { label: 'Orders', path: '/orders', icon: 'receipt_long' },
    { label: 'Loyalty', path: '/loyalty', icon: 'card_giftcard' },
    { label: 'Profile', path: '/profile', icon: 'person' },
  ];

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 h-14 z-50 flex justify-around items-center px-2 bg-white border-t border-[#E7DDD0]">
      {navItems.map((item) => {
        const isActive = pathname === item.path || (item.path !== '/discover' && pathname.startsWith(item.path));
        return (
          <Link
            key={item.path}
            href={item.path}
            className={`flex flex-col items-center justify-center px-3 py-1 rounded-md transition-colors ${
              isActive ? 'text-[#B02F00] font-semibold' : 'text-[#7C665B]'
            }`}
          >
            <span className={`material-symbols-outlined text-[20px] ${isActive ? 'fill-icon' : ''}`}>
              {item.icon}
            </span>
            <span className="text-[10px] mt-0.5">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
