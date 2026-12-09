'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@foodmart/shared';

export function BranchMenuSyncCard() {
  const [branches, setBranches] = useState<Array<{ id: string; name: string }>>([]);
  const [sourceBranchId, setSourceBranchId] = useState('');
  const [targetBranchIds, setTargetBranchIds] = useState<string[]>([]);
  const [includePrices, setIncludePrices] = useState(true);
  const [previews, setPreviews] = useState<any[]>([]);
  const [lastLogId, setLastLogId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api.get<any>('/owner/branches').then((res) => {
      const list = res.data || [];
      setBranches(list);
      if (list.length > 0) setSourceBranchId(list[0].id);
      if (list.length > 1) setTargetBranchIds(list.slice(1).map((b: any) => b.id));
    }).catch(() => {});
  }, []);

  if (branches.length < 2) {
    return (
      <div className="bg-surface-container-low p-md rounded-xl border border-outline-variant/30 text-xs text-on-surface-variant">
        Multi-Branch Menu Sync unlocks automatically when you add a 2nd branch in Operations.
      </div>
    );
  }

  return (
    <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-3 text-xs">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <div>
          <h3 className="font-headline-sm text-sm uppercase text-primary">Multi-Branch Menu & Price Sync</h3>
          <p className="text-on-surface-variant">Push dishes & prices cleanly to target branches while preserving per-branch sold-out flags.</p>
        </div>
        {lastLogId && (
          <button
            onClick={async () => {
              const res: any = await api.post(`/owner/menus/sync-undo/${lastLogId}`, {});
              if (res.success) {
                setMsg(res.message);
                setLastLogId(null);
              }
            }}
            className="px-3 py-1.5 rounded-full border border-error text-error font-bold"
          >
            Undo Last Price Sync
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-3 items-center">
        <div>
          <label className="font-bold mr-2">Source Branch:</label>
          <select
            value={sourceBranchId}
            onChange={(e) => setSourceBranchId(e.target.value)}
            className="bg-surface border rounded-xl px-3 py-1.5"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
        <label className="flex items-center gap-1.5 font-bold">
          <input type="checkbox" checked={includePrices} onChange={(e) => setIncludePrices(e.target.checked)} />
          Overwrite Prices
        </label>
        <button
          onClick={async () => {
            const res: any = await api.post('/owner/menus/sync-preview', {
              sourceBranchId,
              targetBranchIds,
              includePrices,
            });
            if (res.success) setPreviews(res.data || []);
          }}
          className="px-4 py-1.5 rounded-full bg-surface border font-bold"
        >
          Preview Diff
        </button>
        <button
          onClick={async () => {
            try {
              const res: any = await api.post('/owner/menus/sync-apply', {
                sourceBranchId,
                targetBranchIds,
                includePrices,
              });
              if (res.success) {
                setMsg(res.message);
                setLastLogId(res.data?.logId || null);
                setPreviews([]);
              }
            } catch (e: any) {
              setMsg(e.message || 'Sync failed');
            }
          }}
          className="px-4 py-1.5 rounded-full bg-primary text-on-primary font-bold"
        >
          Apply Sync ({targetBranchIds.length} branches)
        </button>
      </div>

      {previews.length > 0 && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 space-y-1">
          {previews.map((p) => (
            <p key={p.branchId}>
              Branch {branches.find((b) => b.id === p.branchId)?.name || p.branchId}: +{p.newDishes} new dishes · {p.priceChanges} price updates
            </p>
          ))}
        </div>
      )}
      {msg && <p className="font-bold text-emerald-700">{msg}</p>}
    </div>
  );
}
