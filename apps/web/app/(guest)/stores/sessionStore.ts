import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from '@foodmart/shared';

// ─── Types ────────────────────────────────────
export interface TableSession {
  id: string;
  tableId: string;
  tableNumber: number;
  qrCode?: string;
  shortCode?: string;
  restaurantId: string;
  restaurantName: string;
  verificationCodes: number[];
  status: string;
  guestToken?: string;
  securityMode?: string;
  billToken?: string;
}

interface SessionState {
  activeSession: TableSession | null;
  loading: boolean;
}

interface SessionActions {
  hydrate: () => Promise<void>;
  initiateSession: (qrCode: string) => Promise<TableSession>;
  verifySession: (sessionId: string, code: number) => Promise<void>;
  regenerateCode: (sessionId: string) => Promise<number[]>;
  requestBill: () => Promise<any>;
  requestService: (type: 'CALL_WAITER' | 'WATER' | 'BRING_BILL' | 'CLEAN_TABLE', note?: string) => Promise<any>;
  claimPayment: (method: 'CASH' | 'UPI' | 'CARD') => Promise<any>;
  clearSession: () => void;
  refreshSession: () => Promise<void>;
}

// ─── Store ────────────────────────────────────
export const useSessionStore = create<SessionState & SessionActions>()(
  persist(
    (set, get) => ({
      activeSession: null,
      loading: true,

      hydrate: async () => {
        const { activeSession } = get();
        if (activeSession) {
          try {
            const res: any = await api.get(`/sessions/${activeSession.id}`);
            if (res.success && res.data) {
              if (res.data.guestToken && typeof window !== 'undefined') {
                localStorage.setItem('foodmood_guest_token', res.data.guestToken);
              }
              set({
                activeSession: {
                  id: res.data.session?.id ?? res.data.id,
                  tableId: res.data.tableId,
                  tableNumber: res.data.table?.number ?? activeSession.tableNumber,
                  restaurantId: res.data.table?.floor?.branch?.restaurantId ?? activeSession.restaurantId,
                  restaurantName: res.data.table?.floor?.branch?.restaurant?.name ?? activeSession.restaurantName,
                  verificationCodes: activeSession.verificationCodes,
                  status: res.data.status,
                  guestToken: res.data.guestToken || activeSession.guestToken,
                  billToken: res.data.billToken || activeSession.billToken,
                },
                loading: false,
              });
              return;
            }
          } catch {
            // Session gone or error — clear
          }
          set({ activeSession: null, loading: false });
        } else {
          set({ loading: false });
        }
      },

      initiateSession: async (qrCode) => {
        const res: any = await api.post('/sessions/initiate', { qrCode });
        if (res.success && res.data) {
          const guestToken = res.data.guestToken || res.data.session?.guestToken;
          if (typeof window !== 'undefined') {
            if (guestToken) localStorage.setItem('foodmood_guest_token', guestToken);
            else localStorage.removeItem('foodmood_guest_token');
          }
          const session: TableSession = {
            id: res.data.session.id,
            tableId: res.data.session.tableId,
            tableNumber: res.data.tableNumber,
            qrCode: res.data.tableQrCode || qrCode,
            shortCode: res.data.tableShortCode,
            restaurantId: res.data.restaurantId,
            restaurantName: res.data.restaurantName,
            verificationCodes: (res.data.verificationCodes || []).map((c: any) => Number(c)),
            status: res.data.session.status,
            guestToken,
            securityMode: res.data.securityMode,
          };
          set({ activeSession: session });
          return session;
        }
        throw new Error(res.message || 'Failed to initiate table session');
      },

      verifySession: async (sessionId, code) => {
        const res: any = await api.post('/sessions/verify', { sessionId, verifyCode: String(code) });
        if (res.success) {
          const newGuestToken = res.data?.guestToken;
          if (newGuestToken && typeof window !== 'undefined') {
            localStorage.setItem('foodmood_guest_token', newGuestToken);
          }
          const { activeSession } = get();
          if (activeSession) {
            set({
              activeSession: {
                ...activeSession,
                status: 'ACTIVE',
                ...(newGuestToken ? { guestToken: newGuestToken } : {}),
              },
            });
          }
        } else {
          throw new Error(res.message || 'Verification failed');
        }
      },

      regenerateCode: async (sessionId) => {
        const res: any = await api.post(`/sessions/${sessionId}/regenerate-code`);
        if (res.success && res.data?.verificationCodes) {
          const numericCodes = res.data.verificationCodes.map((c: any) => Number(c));
          const { activeSession } = get();
          if (activeSession) {
            set({ activeSession: { ...activeSession, verificationCodes: numericCodes } });
          }
          return numericCodes;
        }
        throw new Error(res.message || 'Failed to generate new verification code');
      },

      requestBill: async () => {
        const { activeSession } = get();
        if (!activeSession) throw new Error('No active dine-in session');
        const res: any = await api.post(`/sessions/${activeSession.id}/request-bill`);
        if (res.success) {
          set({ activeSession: { ...activeSession, status: 'BILL_REQUESTED' } });
          return res.data;
        }
        throw new Error(res.message || 'Failed to request bill');
      },

      requestService: async (type, note) => {
        const { activeSession } = get();
        if (!activeSession) throw new Error('No active dine-in session');
        const res: any = await api.post(`/sessions/${activeSession.id}/service-request`, { type, note });
        if (res.success) {
          return res.data;
        }
        throw new Error(res.message || 'Failed to send service request');
      },

      claimPayment: async (method) => {
        const { activeSession } = get();
        if (!activeSession) throw new Error('No active dine-in session');
        const res: any = await api.post(`/sessions/${activeSession.id}/customer-paid`, { method });
        if (res.success) {
          set({ activeSession: { ...activeSession, status: 'PAYMENT_PENDING' } });
          return res.data;
        }
        throw new Error(res.message || 'Failed to claim payment');
      },

      clearSession: () => {
        if (typeof window !== 'undefined') {
          localStorage.removeItem('foodmood_guest_token');
        }
        set({ activeSession: null });
      },

      refreshSession: async () => {
        const { activeSession } = get();
        if (!activeSession) return;
        try {
          const res: any = await api.get(`/sessions/${activeSession.id}`);
          if (res.success && res.data) {
            set({
              activeSession: {
                ...activeSession,
                status: res.data.status,
                billToken: res.data.billToken || activeSession.billToken,
              },
            });
          }
        } catch (err) {
          console.error('Failed to refresh session status', err);
        }
      },
    }),
    {
      name: 'foodmood_dinein_session',
      partialize: (state) => ({
        activeSession: state.activeSession,
      }),
    }
  )
);
