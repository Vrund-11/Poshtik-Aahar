'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@foodmart/shared';

export default function OwnerCustomersPage() {
  const [segment, setSegment] = useState<'ALL' | 'ACTIVE' | 'DORMANT_30' | 'DORMANT_60' | 'DORMANT_90'>('ALL');
  const [customers, setCustomers] = useState<any[]>([]);
  const [tierActive, setTierActive] = useState(false);
  const [silverMin, setSilverMin] = useState('5');
  const [silverDisc, setSilverDisc] = useState('5');
  const [goldMin, setGoldMin] = useState('15');
  const [goldDisc, setGoldDisc] = useState('10');
  const [platMin, setPlatMin] = useState('30');
  const [platDisc, setPlatDisc] = useState('15');
  const [stampActive, setStampActive] = useState(false);
  const [stampsReq, setStampsReq] = useState('5');
  const [msg, setMsg] = useState('');

  const loadCustomers = async (seg = segment) => {
    const res: any = await api.get(`/crm/customers?segment=${seg}`).catch(() => ({ success: false }));
    if (res.success) setCustomers(res.data || []);
  };

  useEffect(() => {
    api.get<any>('/crm/config').then((res) => {
      if (res.success && res.data) {
        if (res.data.tierConfig) {
          setTierActive(Boolean(res.data.tierConfig.isActive));
          setSilverMin(String(res.data.tierConfig.silverMinVisits));
          setSilverDisc(String(res.data.tierConfig.silverDiscount));
          setGoldMin(String(res.data.tierConfig.goldMinVisits));
          setGoldDisc(String(res.data.tierConfig.goldDiscount));
          setPlatMin(String(res.data.tierConfig.platMinVisits));
          setPlatDisc(String(res.data.tierConfig.platDiscount));
        }
        if (res.data.stampCardConfig) {
          setStampActive(Boolean(res.data.stampCardConfig.isActive));
          setStampsReq(String(res.data.stampCardConfig.stampsRequired));
        }
      }
    }).catch(() => {});
  }, []);

  useEffect(() => {
    loadCustomers(segment);
  }, [segment]);

  const handleSaveConfig = async () => {
    setMsg('');
    await api.patch('/crm/config', {
      tierConfig: {
        isActive: tierActive,
        silverMinVisits: Number(silverMin),
        silverDiscount: Number(silverDisc),
        goldMinVisits: Number(goldMin),
        goldDiscount: Number(goldDisc),
        platMinVisits: Number(platMin),
        platDiscount: Number(platDisc),
      },
      stampCardConfig: {
        isActive: stampActive,
        stampsRequired: Number(stampsReq),
        rewardType: 'FREE_ITEM',
        rewardValue: 0,
        expiryDays: 30,
      },
    });
    setMsg('Tiers & Stamp Card saved!');
  };

  return (
    <div className="space-y-lg">
      <div>
        <h2 className="font-headline-lg text-headline-lg text-primary">Customer CRM, Tiers & Win-Back</h2>
        <p className="text-sm text-on-surface-variant">
          Reward repeat diners with Silver/Gold/Platinum discounts, Digital Stamp Cards, and 1-click WhatsApp Win-Back.
        </p>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-100 text-emerald-900 font-bold text-xs">{msg}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-md bg-surface-container-low p-lg rounded-xl border border-outline-variant/30">
        <div className="space-y-3">
          <div className="flex justify-between items-center">
            <h3 className="font-headline-sm text-sm uppercase text-primary">Membership Tiers</h3>
            <label className="text-xs font-bold flex items-center gap-1.5">
              <input type="checkbox" checked={tierActive} onChange={(e) => setTierActive(e.target.checked)} />
              Enable Tiers
            </label>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="p-2 bg-surface rounded-lg border border-outline-variant/30 space-y-1">
              <p className="font-bold">Silver</p>
              <input value={silverMin} onChange={(e) => setSilverMin(e.target.value)} className="w-full px-2 py-1 border rounded" placeholder="Min Visits" />
              <input value={silverDisc} onChange={(e) => setSilverDisc(e.target.value)} className="w-full px-2 py-1 border rounded" placeholder="% Off" />
            </div>
            <div className="p-2 bg-surface rounded-lg border border-outline-variant/30 space-y-1">
              <p className="font-bold">Gold</p>
              <input value={goldMin} onChange={(e) => setGoldMin(e.target.value)} className="w-full px-2 py-1 border rounded" placeholder="Min Visits" />
              <input value={goldDisc} onChange={(e) => setGoldDisc(e.target.value)} className="w-full px-2 py-1 border rounded" placeholder="% Off" />
            </div>
            <div className="p-2 bg-surface rounded-lg border border-outline-variant/30 space-y-1">
              <p className="font-bold">Platinum</p>
              <input value={platMin} onChange={(e) => setPlatMin(e.target.value)} className="w-full px-2 py-1 border rounded" placeholder="Min Visits" />
              <input value={platDisc} onChange={(e) => setPlatDisc(e.target.value)} className="w-full px-2 py-1 border rounded" placeholder="% Off" />
            </div>
          </div>
        </div>

        <div className="space-y-3 flex flex-col justify-between">
          <div>
            <div className="flex justify-between items-center">
              <h3 className="font-headline-sm text-sm uppercase text-primary">Digital Stamp Card</h3>
              <label className="text-xs font-bold flex items-center gap-1.5">
                <input type="checkbox" checked={stampActive} onChange={(e) => setStampActive(e.target.checked)} />
                Enable Stamp Card
              </label>
            </div>
            <div className="mt-3 text-xs">
              <label className="font-bold block mb-1">Stamps needed for reward visit:</label>
              <input value={stampsReq} onChange={(e) => setStampsReq(e.target.value)} type="number" className="w-40 bg-surface border border-outline-variant rounded-xl px-3 py-2" />
            </div>
          </div>
          <button onClick={handleSaveConfig} className="self-start px-6 py-2.5 rounded-full bg-primary text-on-primary font-bold text-xs uppercase">
            Save Retention Rules
          </button>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {(['ALL', 'ACTIVE', 'DORMANT_30', 'DORMANT_60', 'DORMANT_90'] as const).map((s) => (
            <button
              key={s}
              onClick={() => setSegment(s)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold ${
                segment === s ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface-variant'
              }`}
            >
              {s.replace('_', ' ')}
            </button>
          ))}
        </div>

        <div className="bg-surface-container-low rounded-xl border border-outline-variant/30 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-outline-variant/40 text-on-surface-variant uppercase">
              <tr>
                <th className="p-3">Customer</th>
                <th className="p-3">Phone</th>
                <th className="p-3">Visits / Tier</th>
                <th className="p-3">Spend</th>
                <th className="p-3">Last Visit</th>
                <th className="p-3">Win-Back</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id} className="border-b border-outline-variant/20">
                  <td className="p-3 font-bold">{c.name}</td>
                  <td className="p-3">{c.phone}</td>
                  <td className="p-3">
                    {c.visitsCount} visits {c.tier ? `· ${c.tier}` : ''}
                  </td>
                  <td className="p-3 font-bold">₹{c.totalSpend}</td>
                  <td className="p-3">{c.daysSinceLastVisit}d ago</td>
                  <td className="p-3">
                    <a
                      href={c.waUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-block px-3 py-1 rounded-full bg-emerald-600 text-white font-bold"
                    >
                      WhatsApp
                    </a>
                  </td>
                </tr>
              ))}
              {customers.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-on-surface-variant">
                    No customers match this segment yet. Guest phone numbers automatically enroll on checkout.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
