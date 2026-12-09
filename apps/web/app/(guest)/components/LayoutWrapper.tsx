'use client';

import React from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import Navigation from './Navigation';

export default function LayoutWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  const isCustomRoute =
    pathname === '/discover' ||
    pathname === '/guest-login' ||
    pathname === '/guest-register' ||
    pathname.startsWith('/restaurant') ||
    pathname.startsWith('/reserve') ||
    pathname.startsWith('/takeaway') ||
    pathname.startsWith('/scan') ||
    pathname.startsWith('/dine-in') ||
    pathname.startsWith('/orders') ||
    pathname.startsWith('/bill') ||
    pathname === '/loyalty' ||
    pathname === '/profile';

  if (isCustomRoute) {
    return <>{children}</>;
  }

  return (
    <>
      <header className="sticky top-0 z-50 bg-[#FCF9F3]/95 backdrop-blur-sm border-b border-[#E7DDD0] py-3 px-5">
        <div className="max-w-5xl mx-auto flex justify-between items-center">
          <Link href="/discover" className="text-lg font-bold text-[#B02F00] tracking-tight">
            PostiKK Aaharr
          </Link>
          <nav className="hidden md:flex items-center gap-6 text-xs font-semibold text-[#5B4B41]">
            <Link href="/discover" className="hover:text-[#B02F00] transition-colors">Explore</Link>
            <Link href="/orders" className="hover:text-[#B02F00] transition-colors">Orders</Link>
            <Link href="/loyalty" className="hover:text-[#B02F00] transition-colors">Loyalty</Link>
            <Link href="/profile" className="hover:text-[#B02F00] transition-colors">Profile</Link>
          </nav>
        </div>
      </header>

      <main className="flex-grow max-w-5xl w-full mx-auto p-4 md:p-6 pb-24 md:pb-10">
        {children}
      </main>

      <Navigation />
    </>
  );
}
