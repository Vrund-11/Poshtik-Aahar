'use client';

import React, { useState, useEffect } from 'react';
import { useAuthStore } from './stores/authStore';
import { useRestaurantStream } from './hooks/useRestaurantStream';
import Providers from './providers';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { api, hasStaffPermission, refreshAuthSession, StaffPermissionKey } from '@foodmart/shared';
import { HelpTour } from './_components/HelpTour';
import {
  dismissFailedSyncItem,
  FailedSyncItem,
  getFailedSyncCount,
  getFailedSyncItems,
  getPendingOfflineCount,
  retryFailedSyncItem,
  syncPendingOrders,
  settlementBlockMessage,
} from './lib/offlineQueue';

function DashboardShell({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const refreshMe = useAuthStore((s) => s.refreshMe);
  const offlineShiftMode = useAuthStore((s) => s.offlineShiftMode);
  const sessionExpired = useAuthStore((s) => s.sessionExpired);
  const setSessionExpired = useAuthStore((s) => s.setSessionExpired);
  const clearMustChangePassword = useAuthStore((s) => s.clearMustChangePassword);
  const loading = useAuthStore((s) => s.loading);
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [syncNotice, setSyncNotice] = useState('');
  const [failedModalOpen, setFailedModalOpen] = useState(false);
  const [failedItems, setFailedItems] = useState<FailedSyncItem[]>([]);
  const [tourForceOpen, setTourForceOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState('');

  const handleFirstPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      setPwError('Password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('Passwords do not match.');
      return;
    }
    setPwSaving(true);
    setPwError('');
    try {
      const res: any = await api.post('/auth/staff/change-first-password', { newPassword });
      if (!res?.success) throw new Error(res?.message || 'Password update failed');
      clearMustChangePassword();
      setNewPassword('');
      setConfirmPassword('');
      if (user?.role === 'OWNER' && user?.setupCompleted === false) {
        router.push('/owner/onboarding');
      }
    } catch (err: any) {
      setPwError(err.message || 'Could not update password');
    } finally {
      setPwSaving(false);
    }
  };

  useRestaurantStream(user?.restaurantId || null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOnline(navigator.onLine);
    getPendingOfflineCount().then(setPendingCount).catch(() => {});
    getFailedSyncCount().then(setFailedCount).catch(() => {});

    const runReconnectSync = async (refreshSessionFirst: boolean) => {
      if (refreshSessionFirst) {
        const refreshed = await refreshAuthSession('staff').catch(() => false);
        if (refreshed) {
          await refreshMe().catch(() => {});
        }
      }
      try {
        const res = await syncPendingOrders();
        setPendingCount(res.remaining);
        setFailedCount(res.failedCount);
        setSessionExpired(res.authExpired);
        setSyncNotice(settlementBlockMessage(res) || '');
      } catch {
        setSyncNotice('Offline work could not be checked. Keep the records on this device and retry.');
      }
    };

    const onOnline = async () => {
      setIsOnline(true);
      await runReconnectSync(true);
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const interval = setInterval(async () => {
      if (navigator.onLine) {
        await runReconnectSync(false);
      } else {
        getPendingOfflineCount().then(setPendingCount).catch(() => {});
        getFailedSyncCount().then(setFailedCount).catch(() => {});
      }
    }, 10000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      clearInterval(interval);
    };
  }, [refreshMe, setSessionExpired]);

  // Warm SW cache for core POS shells once staff is authenticated online
  useEffect(() => {
    if (typeof window === 'undefined' || !user || !navigator.onLine) return;
    if (!('caches' in window)) return;
    const warmUrls = ['/pos', '/manager', '/kitchen', '/offline'];
    void Promise.allSettled(warmUrls.map((u) => fetch(u, { credentials: 'include' })));
  }, [user?.id]);

  const openFailedSyncModal = async () => {
    const items = await getFailedSyncItems().catch(() => []);
    setFailedItems(items);
    setFailedCount(items.length);
    setFailedModalOpen(true);
  };

  const noShellPaths = ['/login', '/forgot-password', '/reset-password'];
  if (noShellPaths.includes(pathname)) {
    return <div className="min-h-screen bg-[#FCF9F3]">{children}</div>;
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FCF9F3] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-[#5B4B41]">Loading PostiKK Aaharr...</p>
        </div>
      </div>
    );
  }

  const isNoShell = !user;
  const isKDS = pathname === '/kitchen';

  if (isNoShell || isKDS) {
    return <div className="min-h-screen bg-[#FCF9F3]">{children}</div>;
  }

  const ownerNavSections = [
    {
      label: 'Operations',
      items: [
        { name: 'Overview', path: '/owner', icon: 'dashboard' },
        { name: 'Counter POS', path: '/pos', icon: 'point_of_sale' },
        { name: 'Floor Plan', path: '/manager', icon: 'table_restaurant' },
        { name: 'Kitchen KDS', path: '/kitchen', icon: 'skillet' },
        { name: 'Orders & Stream', path: '/manager/orders', icon: 'receipt' },
      ],
    },
    {
      label: 'Menu & Growth',
      items: [
        { name: 'Menu', path: '/owner/menu', icon: 'restaurant_menu' },
        { name: 'Offers & Combos', path: '/owner/offers', icon: 'local_offer' },
        { name: 'CRM & Loyalty', path: '/owner/customers', icon: 'loyalty' },
        { name: 'Feedback', path: '/owner/complaints', icon: 'chat_bubble' },
      ],
    },
    {
      label: 'Team & ERP',
      items: [
        { name: 'Inventory & Prep', path: '/owner/inventory', icon: 'inventory_2' },
        { name: 'Staff & Payroll', path: '/owner/hr', icon: 'payments' },
        { name: 'Staff Directory', path: '/owner/staff', icon: 'badge' },
        { name: 'Analytics', path: '/owner/analytics', icon: 'analytics' },
        { name: 'Z-Report', path: '/owner/z-report', icon: 'receipt_long' },
      ],
    },
    {
      label: 'Outlet',
      items: [
        { name: 'QR Cards', path: '/owner/qr-cards', icon: 'qr_code_2' },
        { name: 'Branches & Floor', path: '/owner/setup', icon: 'storefront' },
        { name: 'Billing & Plan', path: '/owner/billing', icon: 'credit_card' },
        { name: 'Payment Review', path: '/owner/payment-review', icon: 'policy' },
        { name: 'Settings', path: '/owner/settings', icon: 'settings' },
      ],
    },
  ];

  const ownerSidebarItems = ownerNavSections.flatMap((s) => s.items);

  const managerSidebarItems = [
    { name: 'Floor Plan', path: '/manager', icon: 'table_restaurant' },
    { name: 'Counter POS', path: '/pos', icon: 'point_of_sale' },
    { name: 'Kitchen KDS', path: '/kitchen', icon: 'skillet' },
    { name: 'Orders', path: '/manager/orders', icon: 'receipt' },
    { name: 'Queue', path: '/manager/queue', icon: 'queue' },
    { name: 'Reservations', path: '/manager/reservations', icon: 'book_online' },
    { name: 'Takeaway', path: '/manager/takeaway', icon: 'local_mall' },
    { name: 'Payment Review', path: '/owner/payment-review', icon: 'policy' },
    { name: 'Z-Report', path: '/owner/z-report', icon: 'receipt_long' },
  ];

  const cashierSidebarItems = [
    { name: 'Counter POS', path: '/pos', icon: 'point_of_sale' },
    { name: 'Floor Plan', path: '/manager', icon: 'table_restaurant' },
    { name: 'Orders', path: '/manager/orders', icon: 'receipt' },
    { name: 'Takeaway', path: '/manager/takeaway', icon: 'local_mall' },
    { name: 'Z-Report', path: '/owner/z-report', icon: 'receipt_long' },
  ];

  const waiterSidebarItems = [
    { name: 'Counter POS', path: '/pos', icon: 'point_of_sale' },
    { name: 'Floor Plan', path: '/manager', icon: 'table_restaurant' },
    { name: 'Orders', path: '/manager/orders', icon: 'receipt' },
  ];

  const chefSidebarItems = [
    { name: 'Kitchen KDS', path: '/kitchen', icon: 'skillet' },
    { name: 'Orders', path: '/manager/orders', icon: 'receipt' },
  ];

  const ownerMobileNav = [
    { name: 'Home', path: '/owner', icon: 'dashboard' },
    { name: 'POS', path: '/pos', icon: 'point_of_sale' },
    { name: 'Floor', path: '/manager', icon: 'table_restaurant' },
    { name: 'KDS', path: '/kitchen', icon: 'skillet' },
    { name: 'Z-Rpt', path: '/owner/z-report', icon: 'receipt_long' },
  ];

  const managerMobileNav = [
    { name: 'Floor', path: '/manager', icon: 'table_restaurant' },
    { name: 'POS', path: '/pos', icon: 'point_of_sale' },
    { name: 'KDS', path: '/kitchen', icon: 'skillet' },
    { name: 'Orders', path: '/manager/orders', icon: 'receipt' },
    { name: 'Takeaway', path: '/manager/takeaway', icon: 'local_mall' },
  ];

  const roleNavMap: Record<string, typeof ownerSidebarItems> = {
    OWNER: ownerSidebarItems,
    MANAGER: managerSidebarItems,
    CASHIER: cashierSidebarItems,
    WAITER: waiterSidebarItems,
    CHEF: chefSidebarItems,
  };

  const operationalNavConfig: Array<{
    name: string;
    path: string;
    icon: string;
    perms: StaffPermissionKey[];
    mod?: string;
  }> = [
    { name: 'Floor Plan', path: '/manager', icon: 'table_restaurant', perms: ['FLOOR'] },
    { name: 'Counter POS', path: '/pos', icon: 'point_of_sale', perms: ['POS'] },
    { name: 'Kitchen KDS', path: '/kitchen', icon: 'skillet', perms: ['KDS'] },
    { name: 'Orders', path: '/manager/orders', icon: 'receipt', perms: ['POS', 'FLOOR', 'KDS'] },
    { name: 'Queue', path: '/manager/queue', icon: 'queue', perms: ['QUEUE_RES'], mod: 'QUEUE' },
    { name: 'Reservations', path: '/manager/reservations', icon: 'book_online', perms: ['QUEUE_RES'], mod: 'RESERVATIONS' },
    { name: 'Takeaway', path: '/manager/takeaway', icon: 'local_mall', perms: ['TAKEAWAY'], mod: 'TAKEAWAY' },
    { name: 'Menu Toggle', path: '/owner/menu', icon: 'restaurant_menu', perms: ['MENU_TOGGLE'] },
    { name: 'Z-Report', path: '/owner/z-report', icon: 'receipt_long', perms: ['REPORTS'] },
  ];

  const dynamicStaffSidebar = operationalNavConfig.filter((item) => {
    const okPerm = item.perms.some((p) =>
      hasStaffPermission(user.role, p, user.rolePermissions, user.permissionsOverride)
    );
    if (!okPerm) return false;
    if (item.mod && Array.isArray(user.enabledModules) && user.enabledModules.length > 0) {
      return user.enabledModules.includes(item.mod);
    }
    return true;
  });

  const sidebarItems =
    user.role === 'OWNER'
      ? ownerSidebarItems
      : dynamicStaffSidebar.length > 0
        ? dynamicStaffSidebar
        : roleNavMap[user.role] || managerSidebarItems;

  const mobileNavItems =
    user.role === 'OWNER'
      ? ownerMobileNav
      : sidebarItems.slice(0, 5);

  const isActive = (path: string) => {
    if (path === '/owner' || path === '/manager') return pathname === path;
    return pathname.startsWith(path);
  };

  const SidebarNav = ({ onNavigate }: { onNavigate?: () => void }) => (
    <>
      <div className="px-4 h-14 flex items-center justify-between border-b border-[#E7DDD0] shrink-0">
        <div className="flex items-center gap-2">
          <span className="text-base font-bold tracking-tight text-[#B02F00]">PostiKK Aaharr</span>
          <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#EFE7D8] text-[#5B4B41]">
            {user.role}
          </span>
        </div>
        {onNavigate && (
          <button
            onClick={onNavigate}
            className="md:hidden p-1 text-[#5B4B41] hover:text-[#1F1B10]"
            aria-label="Close menu"
          >
            <span className="material-symbols-outlined text-xl">close</span>
          </button>
        )}
      </div>

      <nav className="flex-1 min-h-0 overflow-y-auto px-2.5 py-2 pb-4 space-y-0.5 custom-scrollbar">
        {user.role === 'OWNER'
          ? ownerNavSections.map((group) => (
              <div key={group.label} className="pt-2 first:pt-0.5">
                <p className="px-3 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#8C766D]">
                  {group.label}
                </p>
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = isActive(item.path);
                    return (
                      <Link
                        key={item.path}
                        href={item.path}
                        onClick={onNavigate}
                        className={`flex items-center gap-2.5 px-3 py-1 rounded-lg text-[13px] transition-colors ${
                          active
                            ? 'bg-[#FFF1EB] text-[#B02F00] font-semibold'
                            : 'text-[#5B4B41] font-medium hover:bg-[#EFE7D8]/70 hover:text-[#1F1B10]'
                        }`}
                      >
                        <span className={`material-symbols-outlined text-[17px] ${active ? 'fill-icon' : ''}`}>
                          {item.icon}
                        </span>
                        <span className="truncate">{item.name}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))
          : sidebarItems.map((item) => {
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

      <div className="p-3 border-t border-[#E7DDD0] shrink-0 flex items-center justify-between gap-2 bg-[#FBF7EF]">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#1F1B10] truncate">{user.name}</p>
          <p className="text-[11px] text-[#7C665B] truncate">{user.email}</p>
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
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-56 shrink-0 sticky top-0 h-screen flex-col bg-[#FBF7EF] border-r border-[#E7DDD0] z-30">
        <SidebarNav />
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen pb-16 md:pb-0">
        <header className="h-14 bg-[#FCF9F3]/95 backdrop-blur-sm border-b border-[#E7DDD0] sticky top-0 z-20 px-4 md:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setSidebarOpen(true)}
              className="md:hidden p-1.5 rounded-lg border border-[#E7DDD0] bg-white text-[#1F1B10]"
              aria-label="Open navigation"
            >
              <span className="material-symbols-outlined text-[20px]">menu</span>
            </button>
            <span className="md:hidden text-sm font-bold text-[#B02F00]">PostiKK Aaharr</span>
            {(!isOnline || pendingCount > 0) && (
              <span className="px-2.5 py-1 rounded-md bg-amber-50 border border-amber-300 text-amber-800 text-xs font-semibold tabular-nums">
                {!isOnline ? 'Offline Mode' : 'Syncing'} · {pendingCount} queued
              </span>
            )}
            {failedCount > 0 && (
              <button
                type="button"
                onClick={openFailedSyncModal}
                className="px-2.5 py-1 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-bold tabular-nums"
              >
                Resolve Failed Syncs ({failedCount})
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setTourForceOpen(true)}
              className="px-2.5 py-1.5 rounded-lg border border-[#DDD2C3] bg-white hover:bg-[#FBF7EF] text-xs font-semibold text-[#5B4B41]"
            >
              ? Help Tour
            </button>
            {pathname !== '/pos' && (
              <Link
                href="/pos"
                className="px-3.5 py-1.5 rounded-lg bg-[#B02F00] hover:bg-[#962800] text-white text-xs font-semibold transition-colors"
              >
                + New POS Order
              </Link>
            )}
            <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-[#E7DDD0]">
              <span className="w-7 h-7 rounded-full bg-[#FFF1EB] border border-[#E7DDD0] flex items-center justify-center text-[11px] font-bold text-[#B02F00]">
                {user.name?.slice(0, 2).toUpperCase() || 'FM'}
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6 max-w-[1380px] w-full mx-auto">
          {offlineShiftMode && (
            <div className="mb-4 rounded-xl bg-amber-50 border border-amber-300 px-4 py-2.5 text-xs font-semibold text-amber-900">
              Offline Shift Mode — login will refresh automatically on reconnect. Queued orders &amp; bills are safely stored on this device.
            </div>
          )}

          {syncNotice && <div role="alert" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">{syncNotice}</div>}

          {sessionExpired && (
            <div className="mb-4 rounded-xl bg-red-50 border border-red-300 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-red-900">
                Session expired — sign in to upload {pendingCount} offline order(s) without losing any data.
              </span>
              <Link
                href="/login"
                className="px-3 py-1 rounded-lg bg-red-700 text-white font-semibold shrink-0"
              >
                Sign In to Resume Sync
              </Link>
            </div>
          )}

          {user.impersonatedBy && (
            <div className="mb-4 rounded-xl bg-amber-50 border border-amber-300 px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
              <span className="font-semibold text-amber-900">
                Admin Support Impersonation (20 min scoped Owner session) — Secret & password mutations disabled.
              </span>
              <button
                type="button"
                onClick={() => {
                  logout();
                  window.location.href = '/admin/login';
                }}
                className="px-3 py-1 rounded-lg bg-amber-900 text-white font-semibold shrink-0"
              >
                Exit Impersonation
              </button>
            </div>
          )}

          {user.role === 'OWNER' &&
            user.setupCompleted === false &&
            !user.mustChangePassword &&
            !pathname.startsWith('/owner/onboarding') && (
              <div className="mb-4 rounded-xl bg-[#FFF4EE] border border-[#F2C6B0] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-bold text-[#B02F00]">Finish 30-second Setup Quiz:</span>{' '}
                  <span className="text-[#5B4B41]">
                    Pick your team template, GST & QR security defaults so staff screens are configured cleanly.
                  </span>
                </div>
                <Link
                  href="/owner/onboarding"
                  className="px-3.5 py-1.5 rounded-lg bg-[#B02F00] text-white font-semibold hover:bg-[#962800]"
                >
                  Start Setup Quiz →
                </Link>
              </div>
            )}

          <HelpTour forceOpen={tourForceOpen} onCloseForce={() => setTourForceOpen(false)} />

          {user.mustChangePassword && !user.impersonatedBy && (
            <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
              <form
                onSubmit={handleFirstPasswordSubmit}
                className="bg-[#FCF9F3] border border-[#DDD2C3] rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl"
              >
                <div>
                  <span className="px-2 py-0.5 rounded bg-[#B02F00] text-white text-[10px] font-bold uppercase">
                    First-Login Security
                  </span>
                  <h2 className="text-lg font-bold text-[#1F1B10] mt-2">Set Your Personal Password</h2>
                  <p className="text-xs text-[#7C665B]">
                    Please replace your temporary password before opening restaurant operations.
                  </p>
                </div>
                {pwError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                    {pwError}
                  </div>
                )}
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block font-semibold text-[#5B4B41] mb-1">New Password</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
                      placeholder="Minimum 6 characters"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#5B4B41] mb-1">Confirm Password</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
                      placeholder="Re-enter password"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={pwSaving}
                  className="w-full py-2.5 rounded-lg bg-[#B02F00] hover:bg-[#962800] text-white text-xs font-bold"
                >
                  {pwSaving ? 'Saving Password...' : 'Save Password & Continue →'}
                </button>
              </form>
            </div>
          )}

          {failedModalOpen && (
            <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
              <div className="bg-white border border-[#E7DDD0] rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto">
                <div className="flex items-center justify-between border-b border-[#EFE7DA] pb-3">
                  <div>
                    <h3 className="text-base font-bold text-[#B91C1C]">
                      Failed Offline Sync Items ({failedItems.length})
                    </h3>
                    <p className="text-xs text-[#5B4B41]">
                      Items rejected by the server are preserved here so no order or bill is silently lost.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFailedModalOpen(false)}
                    className="p-1 text-[#5B4B41] hover:text-[#1F1B10]"
                  >
                    <span className="material-symbols-outlined">close</span>
                  </button>
                </div>

                {failedItems.length === 0 ? (
                  <p className="text-xs text-[#7C665B] py-4 text-center">All failed sync items resolved.</p>
                ) : (
                  <div className="space-y-3">
                    {failedItems.map((item) => (
                      <div
                        key={item.id}
                        className="p-3 rounded-xl bg-[#FCF9F3] border border-red-200 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#1F1B10]">
                            {item.kind === 'COUNTER_ORDER' ? 'Counter Order' : 'Bill Settlement'} · HTTP{' '}
                            {item.statusCode}
                          </span>
                          <span className="text-[11px] text-[#7C665B]">
                            {new Date(item.createdAt).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="text-red-700 font-medium">{item.errorMessage}</p>
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            onClick={async () => {
                              if (item.id === undefined) return;
                              const res = await retryFailedSyncItem(item.id);
                              setPendingCount(res.remaining);
                              setFailedCount(res.failedCount);
                              setSyncNotice(settlementBlockMessage(res) || '');
                              setFailedItems(await getFailedSyncItems());
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#B02F00] text-white font-semibold"
                          >
                            Retry Sync
                          </button>
                          <button
                            type="button"
                            disabled={item.kind === 'COUNTER_ORDER' && item.payload?.orderType !== 'TAKEAWAY'}
                            title={item.kind === 'COUNTER_ORDER' && item.payload?.orderType !== 'TAKEAWAY' ? 'Table orders must be retried or reconciled before settlement.' : undefined}
                            onClick={async () => {
                              if (item.id === undefined) return;
                              await dismissFailedSyncItem(item.id);
                              const next = await getFailedSyncItems();
                              setFailedItems(next);
                              setFailedCount(next.length);
                            }}
                            className="px-3 py-1.5 rounded-lg border border-[#DDD2C3] bg-white text-[#5B4B41] font-semibold"
                          >
                            Dismiss (Handled Manually)
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {children}
        </main>
      </div>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 h-14 bg-white border-t border-[#E7DDD0] flex justify-around items-center px-2 z-30">
        {mobileNavItems.map((item) => {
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
              <span className="text-[10px]">{item.name}</span>
            </Link>
          );
        })}
      </nav>

      {/* Mobile Drawer */}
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

export default function PosLayout({ children }: { children: React.ReactNode }) {
  const hydrate = useAuthStore((s) => s.hydrate);

  useEffect(() => {
    hydrate();
    if (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      process.env.NODE_ENV === 'production'
    ) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, [hydrate]);

  return (
    <Providers>
      <DashboardShell>{children}</DashboardShell>
    </Providers>
  );
}
