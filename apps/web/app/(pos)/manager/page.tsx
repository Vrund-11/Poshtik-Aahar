'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { api } from '@foodmart/shared';
import { useAuthStore } from '../stores/authStore';
import { useRealtimeStore } from '../stores/realtimeStore';
import { useTables } from '../hooks/useTables';
import { printGstBill, printKotTicket } from '../lib/thermalPrinter';
import {
  cacheTablesOffline,
  getCachedTablesOffline,
  cacheTaxOffline,
  getCachedTaxOffline,
  computeOfflineGstTotals,
  getActiveLocalSessions,
  getLocalSessionForTable,
  queueSettlementOffline,
} from '../lib/offlineQueue';

interface Table {
  id: string;
  floorId: string;
  number: number;
  capacity: number;
  status:
    | 'AVAILABLE'
    | 'SEATED'
    | 'ORDER_PENDING'
    | 'PREPARING'
    | 'READY'
    | 'SERVED'
    | 'BILL_REQUESTED'
    | 'PAYMENT_PENDING'
    | 'COMPLETED';
  qrCode: string;
  shortCode?: string | null;
}

interface Floor {
  id: string;
  name: string;
}

interface Branch {
  id: string;
  name: string;
}

interface VerificationRequest {
  id: string;
  sessionId: string;
  tableNumber: number;
  verifyCode: string;
  createdAt: string;
}

interface ServiceReq {
  id: string;
  sessionId: string;
  tableNumber: number;
  type: 'CALL_WAITER' | 'WATER' | 'BRING_BILL' | 'CLEAN_TABLE';
  note?: string;
  createdAt: string;
}

export default function ManagerFloorPlan() {
  const user = useAuthStore((s) => s.user);
  const streamStatus = useRealtimeStore((s) => s.streamStatus);
  const lastTableUpdate = useRealtimeStore((s) => s.lastTableUpdate);
  const lastVerifyPendingUpdate = useRealtimeStore((s) => s.lastVerifyPendingUpdate);
  const lastServiceRequestUpdate = useRealtimeStore((s) => s.lastServiceRequestUpdate);

  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const [floors, setFloors] = useState<Floor[]>([]);
  const [selectedFloor, setSelectedFloor] = useState<Floor | null>(null);
  const [allFloorTables, setAllFloorTables] = useState<Table[]>([]);
  const [loading, setLoading] = useState(true);

  const { data: rawTables = [], refetch: fetchTablesLayout } = useTables(selectedFloor?.id || null);
  const [offlineOverlayTables, setOfflineOverlayTables] = useState<Table[]>([]);
  const tables = (rawTables && (rawTables as Table[]).length > 0 ? (rawTables as Table[]) : offlineOverlayTables);

  const [activeTable, setActiveTable] = useState<Table | null>(null);
  const [sessionDetails, setSessionDetails] = useState<any>(null);
  const [loadingSession, setLoadingSession] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [verifications, setVerifications] = useState<VerificationRequest[]>([]);
  const [serviceRequests, setServiceRequests] = useState<ServiceReq[]>([]);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [mergeTargetSessionId, setMergeTargetSessionId] = useState('');

  // Split Payment Modal State
  const [settleOpen, setSettleOpen] = useState(false);
  const [discountAmount, setDiscountAmount] = useState('0');
  const [paymentLegs, setPaymentLegs] = useState<Array<{ method: 'CASH' | 'UPI' | 'CARD'; amount: string }>>([
    { method: 'UPI', amount: '' },
  ]);
  const [settledResult, setSettledResult] = useState<any>(null);
  const [actionMsg, setActionMsg] = useState('');
  const [showQrBox, setShowQrBox] = useState(false);
  const [upiVerified, setUpiVerified] = useState(false);
  useEffect(() => { setUpiVerified(false); }, [activeTable?.id, discountAmount, paymentLegs]);
  const [lookupPhone, setLookupPhone] = useState('');
  const [lookupCustomer, setLookupCustomer] = useState<any>(null);
  const [settleRewardCode, setSettleRewardCode] = useState('');
  const [settleRewardMsg, setSettleRewardMsg] = useState('');

  const handleLookupCustomer = async () => {
    const clean = lookupPhone.replace(/\D/g, '').slice(-10);
    if (clean.length < 10) return;
    try {
      const res: any = await api.get(`/loyalty/staff-lookup?phone=${clean}`);
      if (res.success && res.data) {
        setLookupCustomer(res.data);
        if (!res.data.customer) setSettleRewardMsg('No past guest found for this phone.');
        else setSettleRewardMsg('');
      }
    } catch {
      setSettleRewardMsg('Lookup failed.');
    }
  };

  const handlePreviewCodeAtDesk = async (codeStr: string) => {
    if (!sessionDetails?.id || !restaurantId || sessionDetails.previewTotals?.paymentPending) return;
    setSettleRewardCode(codeStr);
    try {
      const res: any = await api.post('/loyalty/apply-to-session', {
        sessionId: sessionDetails.id,
        rewardCode: codeStr || undefined,
      });
      if (res.success && res.data) {
        const evaluation = res.data.evaluation;
        const preview = res.data.previewTotals;
        setSessionDetails((current: any) => current ? { ...current, previewTotals: preview } : current);
        setDiscountAmount(String(preview.unpaidDiscountAmount || 0));
        setSettleRewardMsg(
          evaluation?.appliedRewardCode
            ? `Applied ${evaluation.appliedRewardCode.code} (−₹${preview.unpaidDiscountAmount})`
            : codeStr ? 'Code invalid or inapplicable.' : ''
        );
        setPaymentLegs(preview.amountDue > 0
          ? [{ method: paymentLegs[0]?.method || 'UPI', amount: String(preview.amountDue) }]
          : []);
      }
    } catch (error: any) {
      setSettleRewardMsg(error?.message || 'Could not apply code');
    }
  };

  const restaurantId = user?.restaurantId;

  const fetchPendingLists = async () => {
    if (!restaurantId) return;
    try {
      const [verRes, reqRes] = await Promise.all([
        api.get<any>(`/sessions/restaurant/${restaurantId}/pending-verifications`),
        api.get<any>(`/sessions/restaurant/${restaurantId}/service-requests`),
      ]);
      if (verRes.success && verRes.data) setVerifications(verRes.data);
      if (reqRes.success && reqRes.data) setServiceRequests(reqRes.data);
    } catch (e) {
      console.error(e);
    }
  };

  const fetchBranches = async () => {
    try {
      const [res, taxRes] = await Promise.all([
        api.get<any>('/owner/branches'),
        api.get<any>('/owner/tax').catch(() => ({ success: false })),
      ]);
      if (restaurantId && taxRes?.success && taxRes.data) {
        cacheTaxOffline(restaurantId, taxRes.data).catch(() => {});
      }
      if (res.success && res.data && res.data.length > 0) {
        setBranches(res.data);
        for (const b of res.data) {
          const fRes: any = await api.get(`/owner/branches/${b.id}/floors`).catch(() => ({ data: [] }));
          if (fRes?.data && fRes.data.length > 0) {
            setSelectedBranch(b);
            return;
          }
        }
        setSelectedBranch(res.data[0]);
      }
    } catch (e) {
      if (restaurantId) {
        const [cached, localSess] = await Promise.all([
          getCachedTablesOffline(restaurantId).catch(() => null),
          getActiveLocalSessions().catch(() => []),
        ]);
        if (cached && cached.length > 0) {
          const activeLocalIds = new Set(localSess.map((s) => s.tableId));
          const merged = cached.map((t: any) =>
            activeLocalIds.has(t.id) ? { ...t, status: 'ORDER_PENDING' } : t
          );
          setAllFloorTables(merged);
          setOfflineOverlayTables(merged);
          setSelectedFloor({ id: 'offline-floor', name: 'Cached Floor (Offline)' });
        }
      }
      console.error(e);
    }
  };

  const fetchFloorsAndTables = async () => {
    if (!selectedBranch) return;
    try {
      const res: any = await api.get(`/owner/branches/${selectedBranch.id}/floors`);
      if (res.success && res.data) {
        setFloors(res.data);
        if (res.data.length > 0) setSelectedFloor(res.data[0]);
        else setSelectedFloor(null);

        const combined: Table[] = [];
        for (const f of res.data) {
          const tRes: any = await api.get(`/owner/floors/${f.id}/tables`);
          if (tRes.success && tRes.data) combined.push(...tRes.data);
        }
        setAllFloorTables(combined);
        if (restaurantId) {
          cacheTablesOffline(restaurantId, combined).catch(() => {});
        }
      }
    } catch (e) {
      if (restaurantId) {
        const [cached, localSess] = await Promise.all([
          getCachedTablesOffline(restaurantId).catch(() => null),
          getActiveLocalSessions().catch(() => []),
        ]);
        if (cached && cached.length > 0) {
          const activeLocalIds = new Set(localSess.map((s) => s.tableId));
          const merged = cached.map((t: any) =>
            activeLocalIds.has(t.id) ? { ...t, status: 'ORDER_PENDING' } : t
          );
          setAllFloorTables(merged);
          setOfflineOverlayTables(merged);
        }
      }
      console.error(e);
    }
  };

  useEffect(() => {
    Promise.all([fetchBranches(), fetchPendingLists()]).finally(() => setLoading(false));
  }, [restaurantId]);

  useEffect(() => {
    fetchFloorsAndTables();
  }, [selectedBranch]);

  useEffect(() => {
    if (lastTableUpdate) {
      fetchTablesLayout();
      fetchFloorsAndTables();
    }
  }, [lastTableUpdate]);

  useEffect(() => {
    if (lastVerifyPendingUpdate || lastServiceRequestUpdate) {
      fetchPendingLists();
    }
  }, [lastVerifyPendingUpdate, lastServiceRequestUpdate]);

  useEffect(() => {
    if (!activeTable) {
      setSessionDetails(null);
      setSettledResult(null);
      return;
    }

    const fetchSession = async () => {
      setLoadingSession(true);
      try {
        const sessRes: any = await api.get(`/sessions/initiate?tableId=${activeTable.id}`);
        if (sessRes.success && sessRes.data) {
          const detailsRes: any = await api.get(`/sessions/${sessRes.data.id}`);
          if (detailsRes.success && detailsRes.data) {
            setSessionDetails(detailsRes.data);
            setDiscountAmount(
              String(detailsRes.data.previewTotals?.unpaidDiscountAmount ?? detailsRes.data.discountAmount ?? 0)
            );
            setSettleRewardCode('');
            setSettleRewardMsg('');
            setLookupCustomer(null);
            const activeSub = (detailsRes.data.orders || [])
              .filter((o: any) => o.status !== 'CANCELLED')
              .reduce((s: number, o: any) => s + Number(o.subtotal), 0);
            const approxGrand =
              detailsRes.data.previewTotals?.amountDue ?? Math.round(activeSub * 1.05);
            setPaymentLegs(approxGrand > 0 ? [{ method: 'UPI', amount: String(approxGrand) }] : []);
          }
        }
      } catch {
        const localSess = await getLocalSessionForTable(activeTable.id).catch(() => null);
        if (localSess && restaurantId) {
          const cachedTax = await getCachedTaxOffline(restaurantId).catch(() => null);
          const localSub = localSess.orders.reduce((s, o) => s + Number(o.subtotal || 0), 0);
          const previewTotals = computeOfflineGstTotals(localSub, cachedTax, 0);
          setSessionDetails({
            id: localSess.serverSessionId || '',
            localSessionId: localSess.localSessionId,
            offlineOnly: !localSess.serverSessionId,
            invoiceNumber: `OFF-INV-${String(Date.now()).slice(-4)}`,
            guestName: localSess.guestName || 'Walk-In Guest (Offline)',
            guestPhone: localSess.guestPhone || '',
            verifyCode: 'OFFLINE',
            orders: localSess.orders.map((o, idx) => ({
              id: o.clientIdempotencyKey,
              roundNumber: idx + 1,
              status: 'RECEIVED',
              subtotal: o.subtotal,
              items: o.items.map((it, i) => ({ ...it, id: `${o.clientIdempotencyKey}_${i}` })),
            })),
            previewTotals,
          });
          setDiscountAmount('0');
          setPaymentLegs([{ method: 'CASH', amount: String(previewTotals.grandTotal || 0) }]);
        } else {
          setSessionDetails(null);
        }
      } finally {
        setLoadingSession(false);
      }
    };

    fetchSession();
  }, [activeTable]);

  const handleResolveService = async (reqId: string) => {
    try {
      await api.patch(`/sessions/service-requests/${reqId}/resolve`);
      setServiceRequests((prev) => prev.filter((r) => r.id !== reqId));
    } catch (e) {
      console.error(e);
    }
  };

  const handleVerifyQR = async (req: VerificationRequest) => {
    setSubmitting(true);
    try {
      const res: any = await api.post('/sessions/verify', {
        sessionId: req.sessionId,
        verifyCode: req.verifyCode,
      });
      if (res.success) {
        setVerifications((prev) => prev.filter((v) => v.id !== req.id));
        fetchTablesLayout();
      }
    } catch (e) {
      console.error(e);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransferTable = async () => {
    if (!sessionDetails || !transferTargetId) return;
    setSubmitting(true);
    try {
      const res: any = await api.post(`/sessions/${sessionDetails.id}/transfer`, {
        targetTableId: transferTargetId,
      });
      setActionMsg(res.message || 'Table transferred');
      setActiveTable(null);
      setTransferTargetId('');
      fetchTablesLayout();
      fetchFloorsAndTables();
    } catch (err: any) {
      alert(err.message || 'Transfer failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMergeTable = async () => {
    if (!sessionDetails || !mergeTargetSessionId) return;
    setSubmitting(true);
    try {
      const res: any = await api.post(`/sessions/${sessionDetails.id}/merge`, {
        targetSessionId: mergeTargetSessionId,
      });
      setActionMsg(res.message || 'Tables merged');
      setActiveTable(null);
      setMergeTargetSessionId('');
      fetchTablesLayout();
      fetchFloorsAndTables();
    } catch (err: any) {
      alert(err.message || 'Merge failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmSettle = async () => {
    if (!sessionDetails) return;
    if (sessionDetails.previewTotals?.paymentPending) {
      alert('A gateway payment is still pending. Reconcile it before closing the table.');
      return;
    }
    const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
    if ((isOfflineNow || sessionDetails.offlineOnly) && Number(sessionDetails.previewTotals?.prepaidAmount || 0) > 0) {
      alert('Reconnect before closing a table with online payments.');
      return;
    }
    if ((isOfflineNow || sessionDetails.offlineOnly) && settleRewardCode.trim()) {
      alert('Loyalty reward code redemption requires an active internet connection. Clear the code to settle offline.');
      return;
    }
    setSubmitting(true);
    const key = `settle_${sessionDetails.id || sessionDetails.localSessionId}_${Date.now()}`;
    const validPayments = paymentLegs
      .filter((l) => Number(l.amount) > 0)
      .map((l) => ({ method: l.method, amount: Number(l.amount) }));
    const settlePayload = {
      discountAmount: Number(discountAmount || 0),
      rewardCode: settleRewardCode.trim() || undefined,
      payments: validPayments,
      clientIdempotencyKey: key,
    };
    if (isOfflineNow || sessionDetails.offlineOnly) {
      try {
        await queueSettlementOffline(
          sessionDetails.id || undefined,
          settlePayload,
          sessionDetails.localSessionId,
          activeTable?.id
        );
        setSettleOpen(false);
        setOfflineOverlayTables((prev) =>
          prev.map((t) => (t.id === activeTable?.id ? { ...t, status: 'AVAILABLE' } : t))
        );
        setActionMsg(
          navigator.locks
            ? `Saved offline (${sessionDetails.invoiceNumber || 'OFF-INV'}) — settlement will sync after queued orders are verified.`
            : 'Saved on this device. This browser cannot safely sync the settlement automatically; keep this browser profile and contact support to reconcile the table.'
        );
      } catch (error: any) {
        setActionMsg(error?.message || 'Could not save the offline settlement. Keep the table open and retry.');
      } finally {
        setSubmitting(false);
      }
      return;
    }
    try {
      const res: any = await api.post(`/sessions/${sessionDetails.id}/confirm-payment`, settlePayload);
      if (res.success) {
        setSettledResult(res.data);
        setSettleOpen(false);
        fetchTablesLayout();
        fetchFloorsAndTables();
      } else {
        setActionMsg(res.message || 'Settlement failed. Verify the payment and retry.');
      }
    } catch (err: any) {
      const offline =
        (typeof navigator !== 'undefined' && !navigator.onLine) ||
        err?.message?.toLowerCase().includes('fetch') ||
        err?.message?.toLowerCase().includes('network');
      if (offline && Number(sessionDetails.previewTotals?.prepaidAmount || 0) === 0 && !settleRewardCode.trim()) {
        try {
        await queueSettlementOffline(
          sessionDetails.id || undefined,
          settlePayload,
          sessionDetails.localSessionId,
          activeTable?.id
        );
        setSettleOpen(false);
        setActionMsg(navigator.locks
          ? 'Saved offline — settlement will sync after queued orders are verified.'
          : 'Saved on this device. This browser cannot safely sync the settlement automatically; keep this browser profile and contact support to reconcile the table.');
        } catch (storageError: any) {
          setActionMsg(storageError?.message || 'Could not save the offline settlement. Keep the table open and retry.');
        }
      } else {
        setActionMsg(err.message || 'Settlement failed. Verify the payment before retrying.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetTable = async (tableId: string) => {
    setSubmitting(true);
    try {
      const res: any = await api.patch(`/owner/tables/${tableId}`, { status: 'AVAILABLE' });
      if (res.success) {
        setActiveTable(null);
        fetchTablesLayout();
      }
    } catch (e) {
      console.error(e);
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusBorder = (status: Table['status']) => {
    switch (status) {
      case 'AVAILABLE':
        return 'border-l-[#15803D]';
      case 'SEATED':
        return 'border-l-[#1D4ED8]';
      case 'BILL_REQUESTED':
      case 'PAYMENT_PENDING':
        return 'border-l-[#B91C1C]';
      default:
        return 'border-l-[#D97706]';
    }
  };

  const getStatusBadge = (status: Table['status']) => {
    switch (status) {
      case 'AVAILABLE':
        return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
      case 'SEATED':
        return 'bg-blue-50 text-blue-700 border border-blue-200';
      case 'BILL_REQUESTED':
      case 'PAYMENT_PENDING':
        return 'bg-red-50 text-red-700 border border-red-200';
      default:
        return 'bg-amber-50 text-amber-800 border border-amber-200';
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 bg-[#EFE7D8] rounded-lg w-48" />
        <div className="h-64 bg-[#EFE7D8] rounded-xl" />
      </div>
    );
  }

  const availableCount = tables.filter((t) => t.status === 'AVAILABLE').length;
  const seatedCount = tables.filter((t) => t.status === 'SEATED').length;
  const billCount = tables.filter((t) => ['BILL_REQUESTED', 'PAYMENT_PENDING'].includes(t.status)).length;
  const otherCount = tables.length - availableCount - seatedCount - billCount;

  const sessionSubtotal = (sessionDetails?.orders || [])
    .filter((o: any) => o.status !== 'CANCELLED' && (!o.gatewayOrderId || o.paymentStatus === 'CONFIRMED'))
    .reduce((sum: number, o: any) => sum + Number(o.subtotal), 0);

  const customerAppUrl = (typeof window !== 'undefined' ? window.location.origin : (process.env.NEXT_PUBLIC_WEB_URL || 'http://localhost:3000'));

  return (
    <div className="space-y-5">
      {streamStatus !== 'connected' && (
        <div
          className={`rounded-xl px-4 py-2.5 text-xs font-semibold flex flex-wrap items-center justify-between gap-2 border ${
            streamStatus === 'offline'
              ? 'bg-red-50 border-red-300 text-red-900'
              : 'bg-amber-50 border-amber-300 text-amber-900'
          }`}
        >
          <span>
            {streamStatus === 'offline'
              ? 'Offline Mode — using cached floor & tax data. Orders/settlements will sync automatically on reconnect.'
              : 'Live updates paused — polling every 10s as backup'}
          </span>
          <button
            type="button"
            onClick={() => {
              fetchTablesLayout();
              fetchPendingLists();
            }}
            className="px-2.5 py-1 rounded-lg bg-white border border-[#DDD2C3] text-[#1F1B10] font-semibold"
          >
            Refresh Floor
          </button>
        </div>
      )}

      {/* Ready Food Pickup Banner */}
      {allFloorTables.some((t) => t.status === 'READY') && (
        <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold text-emerald-900">
            Food Ready in Kitchen:{' '}
            {allFloorTables
              .filter((t) => t.status === 'READY')
              .map((t) => `Table T-${t.number}`)
              .join(', ')}
          </span>
          <span className="text-emerald-700 font-medium">Serve to guest tables now</span>
        </div>
      )}

      {/* Live Service Request Alert Banner */}
      {serviceRequests.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 space-y-2">
          <p className="text-xs font-semibold text-red-800">
            Guest Table Alerts ({serviceRequests.length})
          </p>
          <div className="flex flex-wrap gap-2">
            {serviceRequests.map((req) => (
              <div
                key={req.id}
                className="bg-white px-3 py-1.5 rounded-lg border border-red-200 flex items-center gap-3 text-xs font-medium"
              >
                <span>
                  Table {req.tableNumber} — {req.type.replace('_', ' ')}
                </span>
                <button
                  onClick={() => handleResolveService(req.id)}
                  className="bg-[#B91C1C] text-white px-2.5 py-1 rounded text-[11px] font-semibold"
                >
                  Done
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {actionMsg && (
        <div className="p-3 rounded-lg bg-[#FFF1EB] border border-[#E7DDD0] text-[#B02F00] text-xs font-medium">
          {actionMsg}
        </div>
      )}

      <div className="flex justify-between items-center flex-wrap gap-3">
        <div>
          <h2 className="text-xl font-bold text-[#1F1B10] tracking-tight">
            Floor Plan
          </h2>
          <p className="text-xs text-[#5B4B41]">
            Live table occupancy, Mode B verification, transfers & split GST billing.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {branches.length > 0 && (
            <select
              value={selectedBranch?.id || ''}
              onChange={(e) => {
                const b = branches.find((x) => x.id === e.target.value);
                if (b) setSelectedBranch(b);
              }}
              className="bg-white border border-[#DDD2C3] rounded-lg px-3 py-1.5 text-xs font-semibold text-[#1F1B10] outline-none"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          )}

          {floors.length > 0 && (
            <div className="flex bg-[#EFE7D8] p-1 rounded-lg gap-1">
              {floors.map((f) => (
                <button
                  key={f.id}
                  onClick={() => setSelectedFloor(f)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                    selectedFloor?.id === f.id
                      ? 'bg-white text-[#1F1B10] shadow-sm'
                      : 'text-[#5B4B41] hover:text-[#1F1B10]'
                  }`}
                >
                  {f.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 lg:col-span-9 space-y-3">
          <div className="flex flex-wrap gap-2 items-center text-xs font-medium text-[#5B4B41]">
            <span className="flex items-center gap-1.5 bg-white border border-[#E7DDD0] px-2.5 py-1 rounded-md tabular-nums">
              <span className="w-2 h-2 rounded-full bg-[#15803D]" /> Available ({availableCount})
            </span>
            <span className="flex items-center gap-1.5 bg-white border border-[#E7DDD0] px-2.5 py-1 rounded-md tabular-nums">
              <span className="w-2 h-2 rounded-full bg-[#1D4ED8]" /> Seated ({seatedCount})
            </span>
            <span className="flex items-center gap-1.5 bg-white border border-[#E7DDD0] px-2.5 py-1 rounded-md tabular-nums">
              <span className="w-2 h-2 rounded-full bg-[#B91C1C]" /> Bill / Pay ({billCount})
            </span>
            <span className="flex items-center gap-1.5 bg-white border border-[#E7DDD0] px-2.5 py-1 rounded-md tabular-nums">
              <span className="w-2 h-2 rounded-full bg-[#D97706]" /> Kitchen ({otherCount})
            </span>
          </div>

          {selectedFloor ? (
            <div className="bg-white p-4 rounded-xl min-h-[420px] border border-[#E7DDD0]">
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
                {tables.map((t) => (
                  <div
                    key={t.id}
                    data-testid={`table-card-${t.number}`}
                    onClick={() => setActiveTable(t)}
                    className={`bg-[#FCF9F3] hover:bg-white p-3.5 rounded-lg border border-[#E7DDD0] border-l-4 ${getStatusBorder(t.status)} flex flex-col justify-between h-32 cursor-pointer transition-colors`}
                  >
                    <div className="flex justify-between items-start gap-1">
                      <h3 className="font-mono font-bold text-sm text-[#1F1B10] tabular-nums">
                        T-{t.number.toString().padStart(2, '0')}
                      </h3>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${getStatusBadge(t.status)}`}>
                        {t.status === 'AVAILABLE' ? 'Free' : t.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#7C665B]">{t.capacity} Seats</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="bg-white border border-[#E7DDD0] p-10 rounded-xl text-center text-xs text-[#7C665B]">
              No floors/tables configured.
            </div>
          )}
        </div>

        {/* Right Sidebar: Live Mode B Verifications */}
        <div className="col-span-12 lg:col-span-3 space-y-3">
          <div className="bg-white p-4 rounded-xl border border-[#E7DDD0]">
            <h3 className="text-xs font-semibold flex items-center gap-1.5 text-[#1F1B10] mb-1">
              <span className="material-symbols-outlined text-[16px] text-[#B02F00]">qr_code_scanner</span>
              QR Verification
            </h3>
            <p className="text-[11px] text-[#7C665B] mb-3">
              Read this 2-digit code aloud to guest at table.
            </p>

            <div className="space-y-2.5">
              {verifications.length === 0 ? (
                <div className="text-center py-4 text-xs text-[#8C766D]">
                  No pending QR verifications
                </div>
              ) : (
                verifications.map((req) => (
                  <div key={req.id} className="bg-[#FCF9F3] p-3 rounded-lg border border-[#E7DDD0] space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-semibold text-[#1F1B10]">
                        Table T-{req.tableNumber.toString().padStart(2, '0')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="text-[10px] text-[#7C665B] block uppercase">Verify Code</span>
                        <span
                          data-testid="verify-code-badge"
                          className="font-mono font-bold text-xl text-[#B02F00] tracking-widest tabular-nums"
                        >
                          {req.verifyCode}
                        </span>
                      </div>
                      <button
                        onClick={() => handleVerifyQR(req)}
                        disabled={submitting}
                        className="bg-[#B02F00] hover:bg-[#962800] text-white px-3 py-1.5 rounded-lg text-xs font-semibold"
                      >
                        Approve
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Table Action Drawer */}
      {activeTable && (
        <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
          <div className="bg-white w-full max-w-md border-l border-[#E7DDD0] p-5 space-y-4 h-full flex flex-col justify-between overflow-y-auto shadow-lg">
            <div className="space-y-4">
              <div className="flex justify-between items-center border-b border-[#EFE7DA] pb-3">
                <div>
                  <h4 className="font-bold text-base text-[#1F1B10] tabular-nums">
                    Table T-{activeTable.number.toString().padStart(2, '0')}
                  </h4>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold mt-1 inline-block ${getStatusBadge(activeTable.status)}`}>
                    {activeTable.status.replace('_', ' ')}
                  </span>
                </div>
                <button
                  onClick={() => setActiveTable(null)}
                  className="p-1.5 bg-[#FBF7EF] border border-[#E7DDD0] rounded-lg"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Link
                  href={`/pos?tableId=${activeTable.id}`}
                  className="py-2.5 bg-[#1F1B10] text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  + Add Round (POS)
                </Link>
                <button
                  type="button"
                  onClick={() => setShowQrBox((v) => !v)}
                  className="py-2.5 bg-[#FBF7EF] border border-[#DDD2C3] text-[#1F1B10] rounded-lg text-xs font-semibold"
                >
                  {showQrBox ? 'Hide QR Link' : 'Show QR / Link'}
                </button>
              </div>

              {showQrBox && (
                <div className="p-3 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0] space-y-2 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="font-semibold text-[#5B4B41]">Table Code (/scan):</span>
                    <span className="font-mono font-bold text-[#B02F00]">
                      {activeTable.shortCode || activeTable.qrCode.slice(0, 6).toUpperCase()}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${customerAppUrl}/t/${activeTable.qrCode}`;
                        navigator.clipboard?.writeText(url);
                        setActionMsg(`Copied Table T-${activeTable.number} QR link`);
                      }}
                      className="flex-1 py-1.5 rounded border border-[#DDD2C3] bg-white font-semibold"
                    >
                      Copy QR URL
                    </button>
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `Order from Table ${activeTable.number}: ${customerAppUrl}/t/${activeTable.qrCode} (or visit ${customerAppUrl}/scan & enter ${activeTable.shortCode || activeTable.qrCode})`
                      )}`}
                      className="flex-1 py-1.5 rounded bg-[#15803D] text-white text-center font-semibold"
                    >
                      WhatsApp Link
                    </a>
                  </div>
                </div>
              )}

              {settledResult ? (
                <div className="bg-emerald-50 border border-emerald-200 p-4 rounded-lg space-y-2.5 text-xs">
                  <p className="font-semibold text-sm text-emerald-900">
                    Settled · {settledResult.invoiceNumber}
                  </p>
                  <p className="font-semibold tabular-nums">Grand Total: ₹{settledResult.grandTotal}</p>
                  {settledResult.changeToReturn > 0 && (
                    <p className="font-semibold text-amber-800 tabular-nums">Change to return: ₹{settledResult.changeToReturn}</p>
                  )}
                  {settledResult.newlyUnlockedCodes?.length > 0 && (
                    <div className="p-2 rounded bg-white border border-emerald-200 text-emerald-900">
                      <p className="font-semibold">Unlocked Reward Codes:</p>
                      <p className="font-mono font-bold text-[#B02F00]">
                        {settledResult.newlyUnlockedCodes
                          .map((c: any) => `${c.code} (${c.title})`)
                          .join(' · ')}
                      </p>
                    </div>
                  )}
                  <div className="flex flex-col gap-2 pt-1">
                    {settledResult.guestPhone && (
                      <a
                        target="_blank"
                        rel="noreferrer"
                        href={`https://wa.me/91${settledResult.guestPhone.replace(/\D/g, '').slice(-10)}?text=${encodeURIComponent(
                          `Hi ${settledResult.guestName || 'Guest'}! Thank you for dining with us. Your GST Bill ${settledResult.invoiceNumber} (₹${settledResult.grandTotal}): ${customerAppUrl}/bill/${settledResult.billToken}${
                            settledResult.newlyUnlockedCodes?.length
                              ? `\nUnlocked reward codes: ${settledResult.newlyUnlockedCodes
                                  .map((c: any) => `${c.code} (${c.title})`)
                                  .join(', ')}`
                              : ''
                          }`
                        )}`}
                        className="w-full py-2 bg-[#15803D] text-white rounded-lg text-center font-semibold"
                      >
                        Send Bill on WhatsApp
                      </a>
                    )}
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href={`${customerAppUrl}/bill/${settledResult.billToken}`}
                      className="w-full py-2 bg-white border border-[#E7DDD0] rounded-lg text-center font-semibold"
                    >
                      Open Public GST Bill
                    </a>
                  </div>
                </div>
              ) : loadingSession ? (
                <div className="py-8 text-center">
                  <div className="w-6 h-6 border-2 border-[#B02F00] border-t-transparent rounded-full animate-spin mx-auto" />
                </div>
              ) : sessionDetails ? (
                <div className="space-y-3 text-xs">
                  <div className="bg-[#FBF7EF] border border-[#E7DDD0] p-3 rounded-lg">
                    <p className="font-semibold text-sm text-[#1F1B10]">
                      {sessionDetails.guestName || sessionDetails.customer?.name || 'Guest'}
                    </p>
                    <p className="text-[#7C665B]">
                      {sessionDetails.guestPhone || sessionDetails.customer?.phone || 'No phone attached'} · Code: {sessionDetails.verifyCode}
                    </p>
                  </div>

                  {sessionDetails.orders?.length > 0 && (
                    <div className="bg-[#FBF7EF] border border-[#E7DDD0] rounded-lg p-3 space-y-2.5 divide-y divide-[#EFE7DA]">
                      {sessionDetails.orders
                        .filter((o: any) => o.status !== 'CANCELLED')
                        .map((o: any) => (
                          <div key={o.id} className="pt-2 first:pt-0 space-y-1">
                            <p className="font-semibold text-[11px] text-[#B02F00]">
                              Round {o.roundNumber || 1} {o.kotNumber ? `· KOT #${o.kotNumber}` : ''}
                            </p>
                            {user?.role === 'OWNER' && o.gatewayOrderId && o.paymentStatus === 'CONFIRMED' &&
                              o.serviceCharge == null && o.roundOff == null && (
                              <a className="block font-semibold text-[#B02F00] underline"
                                href={`/owner/prepaid-reconciliation?sessionId=${encodeURIComponent(sessionDetails.id)}&orderId=${encodeURIComponent(o.id)}`}>
                                Restore original prepaid charges
                              </a>
                            )}
                            {o.items.map((item: any) => (
                              <div key={item.id} className="flex justify-between">
                                <span>{item.quantity}× {item.name}</span>
                                <span className="font-semibold tabular-nums">₹{Number(item.totalPrice)}</span>
                              </div>
                            ))}
                          </div>
                        ))}
                      <div className="pt-2 flex justify-between font-semibold text-sm text-[#B02F00] tabular-nums">
                        <span>Running Subtotal</span>
                        <span>₹{sessionSubtotal.toFixed(2)}</span>
                      </div>
                    </div>
                  )}

                  {/* Transfer Table */}
                  <div className="flex gap-2">
                    <select
                      value={transferTargetId}
                      onChange={(e) => setTransferTargetId(e.target.value)}
                      className="flex-1 bg-white border border-[#DDD2C3] rounded-lg px-2.5 py-2 text-xs"
                    >
                      <option value="">Transfer to free table...</option>
                      {allFloorTables
                        .filter((t) => t.status === 'AVAILABLE')
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            Table T-{t.number}
                          </option>
                        ))}
                    </select>
                    <button
                      onClick={handleTransferTable}
                      disabled={!transferTargetId || submitting}
                      className="px-3 py-2 bg-[#EFE7D8] rounded-lg font-semibold disabled:opacity-40"
                    >
                      Move
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-[#7C665B] text-center py-6">No active session on this table.</p>
              )}
            </div>

            <div className="pt-3 border-t border-[#EFE7DA] flex flex-col gap-2">
              {sessionDetails && !settledResult && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const validOrders = (sessionDetails.orders || []).filter((o: any) => o.status !== 'CANCELLED');
                      const latest = validOrders[validOrders.length - 1];
                      if (!latest) return;
                      printKotTicket({
                        kotNumber: latest.kotNumber,
                        orderId: latest.id,
                        tableLabel: `Table T-${activeTable.number}`,
                        roundNumber: latest.roundNumber,
                        customerName: sessionDetails.guestName,
                        notes: latest.notes,
                        createdAt: latest.createdAt || new Date(),
                        items: latest.items || [],
                      });
                    }}
                    className="w-full py-2 bg-white border border-[#E7DDD0] rounded-lg text-xs font-semibold"
                  >
                    Reprint Last KOT
                  </button>
                  <button
                    onClick={() => {
                      const items = (sessionDetails.orders || [])
                        .filter((o: any) => o.status !== 'CANCELLED')
                        .flatMap((o: any) => o.items);
                      const pv = sessionDetails.previewTotals;
                      const cgst = pv?.cgstAmount ?? Number((sessionSubtotal * 0.025).toFixed(2));
                      const sgst = pv?.sgstAmount ?? Number((sessionSubtotal * 0.025).toFixed(2));
                      printGstBill({
                        restaurantName: sessionDetails.table?.floor?.branch?.restaurant?.name || 'Restaurant',
                        address: sessionDetails.table?.floor?.branch?.address,
                        gstin: sessionDetails.table?.floor?.branch?.restaurant?.gstin,
                        invoiceNumber: sessionDetails.invoiceNumber || 'ESTIMATE',
                        tableLabel: `Table T-${activeTable.number}`,
                        guestName: sessionDetails.guestName,
                        createdAt: new Date(),
                        items,
                        subtotal: sessionSubtotal,
                        cgstAmount: cgst,
                        sgstAmount: sgst,
                        grandTotal: pv?.grandTotal ?? Math.round(sessionSubtotal + cgst + sgst),
                      });
                    }}
                    className="w-full py-2.5 bg-[#F6F0E4] border border-[#E7DDD0] rounded-lg text-xs font-semibold"
                  >
                    Print 80mm Bill
                  </button>
                  <button
                    onClick={() => setSettleOpen(true)}
                    disabled={Boolean(sessionDetails.previewTotals?.paymentPending)}
                    className="w-full py-2.5 bg-[#B02F00] hover:bg-[#962800] text-white rounded-lg text-xs font-semibold disabled:opacity-50"
                  >
                    {sessionDetails.previewTotals?.paymentPending ? 'Payment reconciliation pending' : 'Settle & Split Payment'}
                  </button>
                </>
              )}

              {activeTable.status !== 'AVAILABLE' && (
                <button
                  onClick={() => handleResetTable(activeTable.id)}
                  disabled={submitting}
                  className="w-full py-2 border border-[#DDD2C3] text-[#5B4B41] rounded-lg text-xs font-semibold"
                >
                  Force Reset Table
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Split Payment Settlement Modal */}
      {settleOpen && sessionDetails && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white p-5 rounded-xl max-w-md w-full space-y-4 border border-[#E7DDD0] shadow-lg">
            <h3 className="font-bold text-base text-[#1F1B10]">
              Settle Table T-{activeTable?.number}
            </h3>

            <div className="space-y-2 text-xs">
              <div className="p-2.5 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0] space-y-2">
                <p className="font-semibold text-[#5B4B41]">Loyalty Phone Lookup / Reward Code</p>
                <div className="flex gap-1.5">
                  <input
                    type="tel"
                    value={lookupPhone}
                    onChange={(e) => setLookupPhone(e.target.value)}
                    placeholder="Guest 10-digit phone"
                    className="flex-1 h-8 px-2.5 bg-white border border-[#DDD2C3] rounded-lg text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleLookupCustomer}
                    className="px-2.5 h-8 rounded-lg bg-[#1F1B10] text-white font-semibold text-xs"
                  >
                    Lookup
                  </button>
                </div>
                {lookupCustomer?.customer && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-emerald-800">
                      {lookupCustomer.customer.name} · {lookupCustomer.pointsBalance} pts
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {(lookupCustomer.rewardCodes || []).map((rc: any) => (
                        <button
                          key={rc.id}
                          type="button"
                          onClick={() => handlePreviewCodeAtDesk(rc.code)}
                          className="px-2 py-0.5 rounded bg-white border border-[#B02F00] text-[#B02F00] font-mono font-bold text-[11px]"
                        >
                          {rc.code} ({rc.title})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={settleRewardCode}
                    onChange={(e) => setSettleRewardCode(e.target.value.toUpperCase())}
                    placeholder="FM-XXXX code"
                    className="flex-1 h-8 px-2.5 bg-white border border-[#DDD2C3] rounded-lg font-mono uppercase text-xs"
                  />
                  <button
                    type="button"
                    disabled={!settleRewardCode.trim()}
                    onClick={() => handlePreviewCodeAtDesk(settleRewardCode.trim())}
                    className="px-2.5 h-8 rounded-lg bg-[#B02F00] text-white font-semibold text-xs disabled:opacity-40"
                  >
                    Apply Code
                  </button>
                </div>
                {settleRewardMsg && (
                  <p className="text-[11px] text-[#B02F00] font-semibold">{settleRewardMsg}</p>
                )}
              </div>

              <div className="flex justify-between font-semibold tabular-nums">
                <span>Subtotal</span>
                <span>₹{sessionSubtotal.toFixed(2)}</span>
              </div>
              {Number(sessionDetails.previewTotals?.prepaidAmount || 0) > 0 && (
                <div className="flex justify-between text-emerald-700 tabular-nums">
                  <span>Already paid online</span>
                  <span>₹{Number(sessionDetails.previewTotals.prepaidAmount).toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between font-bold tabular-nums">
                <span>Amount due</span>
                <span>₹{Number(sessionDetails.previewTotals?.amountDue ?? sessionDetails.previewTotals?.grandTotal ?? 0).toFixed(2)}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <label htmlFor="settle-discount" className="font-semibold">Discount (₹)</label>
                <input
                  type="number"
                  id="settle-discount"
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(e.target.value)}
                  className="w-28 border border-[#DDD2C3] rounded-lg px-2.5 py-1.5 text-right bg-white tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-xs font-semibold text-[#5B4B41]">Payment Legs</span>
                <button
                  onClick={() => setPaymentLegs([...paymentLegs, { method: 'CASH', amount: '0' }])}
                  className="text-xs text-[#B02F00] font-semibold hover:underline"
                >
                  + Add Split
                </button>
              </div>
              {paymentLegs.map((leg, idx) => (
                <div key={idx} className="flex gap-2">
                  <select
                    aria-label={`Payment method for leg ${idx + 1}`}
                    value={leg.method}
                    onChange={(e) => {
                      const next = [...paymentLegs];
                      next[idx].method = e.target.value as any;
                      setPaymentLegs(next);
                    }}
                    className="border border-[#DDD2C3] rounded-lg px-2.5 py-2 text-xs bg-white"
                  >
                    <option value="UPI">UPI</option>
                    <option value="CASH">CASH</option>
                    <option value="CARD">CARD</option>
                  </select>
                  <input
                    aria-label={`Amount for payment leg ${idx + 1}`}
                    type="number"
                    min="0"
                    step="0.01"
                    value={leg.amount}
                    onChange={(e) => {
                      const next = [...paymentLegs];
                      next[idx].amount = e.target.value;
                      setPaymentLegs(next);
                    }}
                    className="flex-1 border border-[#DDD2C3] rounded-lg px-2.5 py-2 text-xs bg-white tabular-nums"
                  />
                </div>
              ))}
            </div>

            {paymentLegs.some((l) => l.method === 'UPI' && Number(l.amount) > 0) && (
              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-[#FFF8F3] border border-[#F2C6B0] text-xs font-semibold text-[#9A3412] cursor-pointer">
                <input
                  type="checkbox"
                  checked={upiVerified}
                  onChange={(e) => setUpiVerified(e.target.checked)}
                />
                I verified UPI Ref / Soundbox alert for this table
              </label>
            )}

            <div className="flex gap-2.5 pt-2">
              <button
                onClick={() => setSettleOpen(false)}
                className="flex-1 py-2.5 rounded-lg border border-[#DDD2C3] text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmSettle}
                disabled={
                  submitting ||
                  Boolean(sessionDetails.previewTotals?.paymentPending) ||
                  (paymentLegs.some((l) => l.method === 'UPI' && Number(l.amount) > 0) && !upiVerified)
                }
                className="flex-1 py-2.5 rounded-lg bg-[#B02F00] hover:bg-[#962800] text-white text-xs font-semibold disabled:opacity-50"
              >
                {submitting ? 'Settling...' : 'Confirm Settlement'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
