import { create } from 'zustand';
import {
  api,
  removeCookie,
  RolePermissionMatrix,
} from '@foodmart/shared';

const OFFLINE_STAFF_KEY = 'foodmart_offline_staff';
const OFFLINE_SHIFT_WINDOW_MS = 12 * 60 * 60 * 1000; // 12-hour shift window

export interface PartnerUser {
  id: string;
  name: string;
  email: string;
  role: 'OWNER' | 'MANAGER' | 'CASHIER' | 'WAITER' | 'CHEF' | 'ADMIN';
  restaurantId?: string;
  mustChangePassword?: boolean;
  permissionsOverride?: Record<string, boolean> | null;
  impersonatedBy?: string;
  setupCompleted?: boolean;
  rolePermissions?: RolePermissionMatrix;
  enabledModules?: string[];
}

interface OfflineStaffSnapshot {
  user: PartnerUser;
  cachedAt: number;
}

function saveOfflineStaffSnapshot(user: PartnerUser) {
  if (typeof window === 'undefined') return;
  try {
    const snapshot: OfflineStaffSnapshot = { user, cachedAt: Date.now() };
    localStorage.setItem(OFFLINE_STAFF_KEY, JSON.stringify(snapshot));
  } catch {}
}

function loadOfflineStaffSnapshot(): PartnerUser | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(OFFLINE_STAFF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OfflineStaffSnapshot;
    if (!parsed?.user || !parsed?.cachedAt) return null;
    if (Date.now() - parsed.cachedAt > OFFLINE_SHIFT_WINDOW_MS) return null;
    return parsed.user;
  } catch {
    return null;
  }
}

function clearOfflineStaffSnapshot() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(OFFLINE_STAFF_KEY);
  } catch {}
}

function isNetworkFailure(err: any): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (err?.status) return false;
  const msg = (err?.message || '').toLowerCase();
  return msg.includes('fetch') || msg.includes('network') || msg.includes('failed');
}

interface AuthState {
  user: PartnerUser | null;
  token: string | null;
  loading: boolean;
  offlineShiftMode: boolean;
  sessionExpired: boolean;
}

interface AuthActions {
  hydrate: () => void;
  refreshMe: () => Promise<void>;
  clearMustChangePassword: () => void;
  setSessionExpired: (expired: boolean) => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

export const useAuthStore = create<AuthState & AuthActions>((set) => ({
  user: null,
  token: null,
  loading: true,
  offlineShiftMode: false,
  sessionExpired: false,

  setSessionExpired: (sessionExpired) => set({ sessionExpired }),

  refreshMe: async () => {
    try {
      const res: any = await api.get('/auth/staff/me', { skipAuthRedirect: true });
      if (res?.success && res?.data) {
        const d = res.data;
        const nextUser: PartnerUser = {
          id: d.id,
          name: d.name || 'Staff User',
          email: d.email,
          role: d.role,
          restaurantId: d.restaurantId,
          mustChangePassword: Boolean(d.mustChangePassword),
          permissionsOverride: d.permissionsOverride ?? null,
          impersonatedBy: d.impersonatedBy,
          setupCompleted: d.setupCompleted ?? true,
          rolePermissions: d.rolePermissions ?? {},
          enabledModules: d.enabledModules ?? [],
        };
        saveOfflineStaffSnapshot(nextUser);
        set({
          user: nextUser,
          loading: false,
          offlineShiftMode: false,
          sessionExpired: false,
        });
      }
    } catch (err: any) {
      if (isNetworkFailure(err)) {
        const cached = loadOfflineStaffSnapshot();
        if (cached) {
          set({
            user: cached,
            loading: false,
            offlineShiftMode: true,
          });
          return;
        }
      }
      if (err?.status === 401) {
        clearOfflineStaffSnapshot();
        removeCookie('staff_token');
        set({ user: null, token: null, loading: false, offlineShiftMode: false });
      } else {
        set({ loading: false });
      }
    }
  },

  clearMustChangePassword: () => {
    set((state) => {
      const next = state.user ? { ...state.user, mustChangePassword: false } : null;
      if (next) saveOfflineStaffSnapshot(next);
      return { user: next };
    });
  },

  hydrate: () => {
    const cached = loadOfflineStaffSnapshot();
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

    if (cached) {
      set({
        user: cached,
        loading: false,
        offlineShiftMode: isOffline,
      });
    }

    if (isOffline) {
      if (!cached) set({ loading: false });
      return;
    }

    // Hydrate authoritative HttpOnly cookie session from backend
    void useAuthStore.getState().refreshMe();
  },

  login: async (email, password) => {
    const res: any = await api.post('/auth/staff/login', { email, password });
    if (res.success && res.user) {
      // Remove any legacy non-HttpOnly cookie; backend sets HttpOnly staff_token + staffRefreshToken
      removeCookie('staff_token');
      const nextUser: PartnerUser = {
        id: res.user.id,
        name: res.user.name,
        email: res.user.email,
        role: res.user.role,
        restaurantId: res.user.restaurantId,
        mustChangePassword: Boolean(res.user.mustChangePassword),
        permissionsOverride: res.user.permissionsOverride ?? null,
        setupCompleted: res.user.setupCompleted ?? true,
        rolePermissions: res.user.rolePermissions ?? {},
        enabledModules: res.user.enabledModules ?? [],
      };
      saveOfflineStaffSnapshot(nextUser);
      set({
        token: null,
        user: nextUser,
        loading: false,
        offlineShiftMode: false,
        sessionExpired: false,
      });
    } else {
      throw new Error(res.message || 'Authentication failed');
    }
  },

  logout: () => {
    clearOfflineStaffSnapshot();
    removeCookie('staff_token');
    set({ user: null, token: null, offlineShiftMode: false, sessionExpired: false });
    api.post('/auth/staff/logout', undefined, { skipAuthRedirect: true }).catch(() => {});
  },
}));
