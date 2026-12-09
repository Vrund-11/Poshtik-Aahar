'use client';

import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { usePathname } from 'next/navigation';
import Link from 'next/link';

function AdminShell({ children }: { children: React.ReactNode }) {
  const { user, logout, loading } = useAuth();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const handleToggle = () => setSidebarOpen((prev) => !prev);
    window.addEventListener('toggle-admin-sidebar', handleToggle);
    return () => window.removeEventListener('toggle-admin-sidebar', handleToggle);
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-[#5B4B41]">Loading Admin Console...</p>
        </div>
      </div>
    );
  }

  const noShellPaths = ['/admin/login', '/forgot-password', '/reset-password'];
  const isNoShell = noShellPaths.includes(pathname) || !user;

  if (isNoShell) {
    return <div className="min-h-screen bg-[#FCF9F3]">{children}</div>;
  }

  const navItems = [
    { name: 'Overview', path: '/admin', icon: 'dashboard' },
    { name: 'Restaurants', path: '/admin/restaurants', icon: 'storefront' },
    { name: 'Customers', path: '/admin/customers', icon: 'group' },
    { name: 'Complaints', path: '/admin/complaints', icon: 'chat_bubble' },
    { name: 'Analytics', path: '/admin/analytics', icon: 'monitoring' },
    { name: 'Plans & Settings', path: '/admin/settings', icon: 'settings' },
  ];

  const isActive = (path: string) =>
    path === '/admin' ? pathname === '/admin' : pathname.startsWith(path);

  const SidebarNav = ({ onNavigate }: { onNavigate?: () => void }) => (
    <>
      <div className="px-4 h-14 flex items-center justify-between border-b border-[#E7DDD0] shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-base font-bold tracking-tight text-[#B02F00]">PostiKK Aaharr</span>
          <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#EFE7D8] text-[#5B4B41]">
            Admin
          </span>
        </div>
        {onNavigate && (
          <button onClick={onNavigate} className="md:hidden p-1 text-[#5B4B41]" aria-label="Close">
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
        {navItems.map((item) => {
          const active = isActive(item.path);
          return (
            <Link
              key={item.path}
              href={item.path}
              onClick={onNavigate}
              className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] transition-colors ${
                active
                  ? 'bg-[#FFF1EB] text-[#B02F00] font-semibold'
                  : 'text-[#5B4B41] font-medium hover:bg-[#EFE7D8]/70 hover:text-[#1F1B10]'
              }`}
            >
              <span className={`material-symbols-outlined text-[18px] ${active ? 'fill-icon' : ''}`}>
                {item.icon}
              </span>
              <span className="truncate">{item.name}</span>
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-[#E7DDD0] flex items-center justify-between gap-2 bg-[#FBF7EF]">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#1F1B10] truncate">{user.name}</p>
          <p className="text-[11px] text-[#7C665B] truncate">Super Admin</p>
        </div>
        <button
          onClick={logout}
          title="Sign Out"
          className="p-1.5 rounded-lg text-[#5B4B41] hover:text-[#B91C1C] hover:bg-red-50 transition-colors shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">logout</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] font-sans flex">
      <aside className="hidden md:flex w-56 shrink-0 sticky top-0 h-screen flex-col bg-[#FBF7EF] border-r border-[#E7DDD0] z-30">
        <SidebarNav />
      </aside>

      <div className="flex-1 min-w-0 flex flex-col min-h-screen pb-16 md:pb-0">
        <header className="h-14 bg-[#FCF9F3]/95 backdrop-blur-sm border-b border-[#E7DDD0] sticky top-0 z-20 px-4 md:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setSidebarOpen(true)}
              className="md:hidden p-1.5 rounded-lg border border-[#E7DDD0] bg-white text-[#1F1B10]"
              aria-label="Open menu"
            >
              <span className="material-symbols-outlined text-[20px]">menu</span>
            </button>
            <span className="text-xs font-semibold text-[#5B4B41]">Platform Console</span>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <Link href="/admin/restaurants" className="text-[#5B4B41] hover:text-[#B02F00] font-medium hidden sm:inline">
              Partners
            </Link>
            <Link href="/admin/complaints" className="text-[#5B4B41] hover:text-[#B02F00] font-medium hidden sm:inline">
              Tickets
            </Link>
            <span className="w-7 h-7 rounded-full bg-[#FFF1EB] border border-[#E7DDD0] flex items-center justify-center text-[11px] font-bold text-[#B02F00]">
              {user.name?.slice(0, 2).toUpperCase() || 'SA'}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 max-w-[1380px] w-full mx-auto">{children}</main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 h-14 bg-white border-t border-[#E7DDD0] flex justify-around items-center px-2 z-30">
        {navItems.slice(0, 5).map((item) => {
          const active = isActive(item.path);
          return (
            <Link
              key={item.path}
              href={item.path}
              className={`flex flex-col items-center gap-0.5 py-1 px-2 rounded-md ${
                active ? 'text-[#B02F00] font-semibold' : 'text-[#7C665B]'
              }`}
            >
              <span className={`material-symbols-outlined text-[20px] ${active ? 'fill-icon' : ''}`}>
                {item.icon}
              </span>
              <span className="text-[10px]">{item.name.split(' ')[0]}</span>
            </Link>
          );
        })}
      </nav>

      {sidebarOpen && (
        <>
          <div onClick={() => setSidebarOpen(false)} className="md:hidden fixed inset-0 bg-black/40 z-40" />
          <aside className="md:hidden fixed inset-y-0 left-0 w-64 bg-[#FBF7EF] border-r border-[#E7DDD0] z-50 flex flex-col">
            <SidebarNav onNavigate={() => setSidebarOpen(false)} />
          </aside>
        </>
      )}
    </div>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#FCF9F3] font-sans">
      <AuthProvider>
        <AdminShell>{children}</AdminShell>
      </AuthProvider>
    </div>
  );
}
