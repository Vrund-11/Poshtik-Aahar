import { create } from 'zustand';
import { api, removeCookie } from '@foodmart/shared';

// ─── Types ────────────────────────────────────
export interface CustomerUser {
  userId: string;
  email: string;
  name: string;
  phone?: string;
}

interface AuthState {
  user: CustomerUser | null;
  token: string | null;
  loading: boolean;
}

interface AuthActions {
  hydrate: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, phone: string, password: string) => Promise<void>;
  logout: () => void;
}

// ─── Store ────────────────────────────────────
export const useAuthStore = create<AuthState & AuthActions>((set) => ({
  user: null,
  token: null,
  loading: true,

  hydrate: () => {
    api
      .get<any>('/auth/customer/me', { skipAuthRedirect: true })
      .then((res) => {
        if (res?.success && res?.data) {
          set({
            token: null,
            user: {
              userId: res.data.userId || res.data.id,
              email: res.data.email || '',
              name: res.data.name || 'Customer',
              phone: res.data.phone,
            },
            loading: false,
          });
        } else {
          set({ user: null, token: null, loading: false });
        }
      })
      .catch(() => {
        set({ user: null, token: null, loading: false });
      });
  },

  login: async (email, password) => {
    const res: any = await api.post('/auth/customer/login', { email, password });
    if (res.success && res.customer) {
      removeCookie('foodmood_token');
      set({
        token: null,
        user: {
          userId: res.customer.id,
          email: res.customer.email || email,
          name: res.customer.name || 'Customer',
          phone: res.customer.phone,
        },
        loading: false,
      });
    } else {
      throw new Error(res.message || 'Login failed');
    }
  },

  register: async (name, email, phone, password) => {
    const res: any = await api.post('/auth/customer/register', { name, email, phone, password });
    if (res.success && res.customer) {
      removeCookie('foodmood_token');
      set({
        token: null,
        user: {
          userId: res.customer.id,
          email: res.customer.email || email,
          name: res.customer.name || name,
          phone: res.customer.phone || phone,
        },
        loading: false,
      });
    } else {
      throw new Error(res.message || 'Registration failed');
    }
  },

  logout: () => {
    removeCookie('foodmood_token');
    set({ user: null, token: null });
    api.post('/auth/customer/logout', undefined, { skipAuthRedirect: true }).catch(() => {});
  },
}));
