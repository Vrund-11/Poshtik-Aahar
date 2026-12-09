import { create } from 'zustand';

export type StreamStatus = 'connecting' | 'connected' | 'degraded' | 'offline';

interface RealtimeState {
  streamStatus: StreamStatus;
  lastEventAt: number;
  lastOrderUpdate: number;
  lastTableUpdate: number;
  lastReservationUpdate: number;
  lastQueueUpdate: number;
  lastServiceRequestUpdate: number;
  lastVerifyPendingUpdate: number;
}

interface RealtimeActions {
  setStreamStatus: (status: StreamStatus) => void;
  touchEvent: () => void;
  notifyOrderUpdate: () => void;
  notifyTableUpdate: () => void;
  notifyReservationUpdate: () => void;
  notifyQueueUpdate: () => void;
  notifyServiceRequestUpdate: () => void;
  notifyVerifyPendingUpdate: () => void;
  reset: () => void;
}

export const useRealtimeStore = create<RealtimeState & RealtimeActions>((set) => ({
  streamStatus: 'connecting',
  lastEventAt: 0,
  lastOrderUpdate: 0,
  lastTableUpdate: 0,
  lastReservationUpdate: 0,
  lastQueueUpdate: 0,
  lastServiceRequestUpdate: 0,
  lastVerifyPendingUpdate: 0,

  setStreamStatus: (streamStatus) => set({ streamStatus }),
  touchEvent: () => set({ lastEventAt: Date.now() }),
  notifyOrderUpdate: () => set({ lastOrderUpdate: Date.now(), lastEventAt: Date.now() }),
  notifyTableUpdate: () => set({ lastTableUpdate: Date.now(), lastEventAt: Date.now() }),
  notifyReservationUpdate: () => set({ lastReservationUpdate: Date.now(), lastEventAt: Date.now() }),
  notifyQueueUpdate: () => set({ lastQueueUpdate: Date.now(), lastEventAt: Date.now() }),
  notifyServiceRequestUpdate: () => set({ lastServiceRequestUpdate: Date.now(), lastEventAt: Date.now() }),
  notifyVerifyPendingUpdate: () => set({ lastVerifyPendingUpdate: Date.now(), lastEventAt: Date.now() }),

  reset: () =>
    set({
      streamStatus: 'connecting',
      lastEventAt: 0,
      lastOrderUpdate: 0,
      lastTableUpdate: 0,
      lastReservationUpdate: 0,
      lastQueueUpdate: 0,
      lastServiceRequestUpdate: 0,
      lastVerifyPendingUpdate: 0,
    }),
}));
