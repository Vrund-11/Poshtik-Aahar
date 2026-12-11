'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { api } from '@foodmart/shared';
import QrCodeImg from '../../components/QrCodeImg';

export default function PublicBillPage() {
  const { billToken } = useParams();
  const [bill, setBill] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ratedItems, setRatedItems] = useState<Record<string, { rating: number; tag?: string }>>({});
  const [openTagKey, setOpenTagKey] = useState<string | null>(null);
  const [savingRateKey, setSavingRateKey] = useState<string | null>(null);

  useEffect(() => {
    if (!billToken) return;
    api
      .get<any>(`/sessions/public/bill/${billToken}`)
      .then((res) => {
        if (res.success && res.data) {
          setBill(res.data);
          if (typeof window !== 'undefined' && res.data.loyaltyToken && res.data.restaurant?.id) {
            localStorage.setItem(
              `foodmart_loyalty_${res.data.restaurant.id}`,
              res.data.loyaltyToken
            );
          }
          const orderIds: string[] = Array.from(
            new Set((res.data.orders || []).map((o: any) => String(o.id)).filter(Boolean))
          );
          orderIds.forEach((oid) => {
            api
              .get<any>(`/ratings/order/${oid}`, { headers: { 'X-Bill-Token': String(billToken) } })
              .then((rRes) => {
                if (rRes.success && Array.isArray(rRes.data)) {
                  setRatedItems((prev) => {
                    const next = { ...prev };
                    rRes.data.forEach((dr: any) => {
                      next[`${oid}:${dr.menuItemId}`] = { rating: dr.rating, tag: dr.tag || undefined };
                    });
                    return next;
                  });
                }
              })
              .catch(() => {});
          });
        } else {
          setError(res.message || 'Bill not found');
        }
      })
      .catch((err) => setError(err.message || 'Bill not found'))
      .finally(() => setLoading(false));
  }, [billToken]);

  const submitDishRating = async (
    orderId: string,
    menuItemId: string,
    rating: number,
    tag?: string
  ) => {
    if (!bill?.restaurant?.id || !menuItemId) return;
    const key = `${orderId}:${menuItemId}`;
    setSavingRateKey(key);
    try {
      const tkKey =
        typeof window !== 'undefined' ? localStorage.getItem(`foodmart_tk_key_${orderId}`) || '' : '';
      const headers: Record<string, string> = {
        'X-Bill-Token': String(billToken || ''),
      };
      if (tkKey) headers['X-Order-Key'] = tkKey;

      await api.post(
        '/ratings',
        {
          restaurantId: bill.restaurant.id,
          menuItemId,
          orderId,
          sessionId: bill.sessionId,
          rating,
          tag,
        },
        { headers }
      );
      setRatedItems((prev) => ({ ...prev, [key]: { rating, tag } }));
      if (rating <= 2 && !tag) {
        setOpenTagKey(key);
      } else {
        setOpenTagKey(null);
      }
    } catch {
    } finally {
      setSavingRateKey(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !bill) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6 text-center">
        <div className="bg-surface-container p-8 rounded-2xl border border-outline-variant/40 max-w-md space-y-3">
          <h1 className="font-headline-sm text-lg text-error uppercase">Invoice Not Found</h1>
          <p className="text-xs text-on-surface-variant">{error || 'This bill link is invalid or expired.'}</p>
        </div>
      </div>
    );
  }

  const allItems = (bill.orders || []).flatMap((o: any) => o.items || []);
  const upiId = bill.restaurant?.upiId;
  const upiUri = upiId
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(bill.restaurant.upiName || bill.restaurant.name)}&am=${Number(bill.grandTotal).toFixed(2)}&cu=INR&tn=${encodeURIComponent(bill.invoiceNumber)}`
    : '';

  return (
    <div className="min-h-screen bg-[#FCF9F3] text-[#1F1B10] py-8 px-4">
      <div className="max-w-lg mx-auto bg-white text-[#1F1B10] rounded-xl border border-[#E7DDD0] p-6 space-y-5 print:border-none">
        <div className="text-center border-b border-dashed border-[#DDD2C3] pb-4 space-y-1">
          <h1 className="text-xl font-bold tracking-tight">{bill.restaurant?.name}</h1>
          {bill.restaurant?.address && <p className="text-xs text-[#5B4B41]">{bill.restaurant.address}</p>}
          {bill.restaurant?.phone && <p className="text-xs text-[#5B4B41]">Tel: {bill.restaurant.phone}</p>}
          <div className="flex justify-center gap-3 text-[11px] font-mono text-[#7C665B] pt-1">
            {bill.restaurant?.gstin && <span>GSTIN: {bill.restaurant.gstin}</span>}
            {bill.restaurant?.fssaiNumber && <span>FSSAI: {bill.restaurant.fssaiNumber}</span>}
          </div>
        </div>

        <div className="flex justify-between text-xs border-b border-dashed border-[#DDD2C3] pb-3">
          <div className="space-y-0.5">
            <p className="font-mono font-semibold">Invoice: {bill.invoiceNumber}</p>
            <p>{bill.tableNumber > 0 ? `Table ${bill.tableNumber} (${bill.floorName})` : 'Takeaway / Parcel'}</p>
            <p>Guest: {bill.guestName || 'Guest'}</p>
          </div>
          <div className="text-right space-y-0.5">
            <p className="font-semibold uppercase text-[#15803D]">{bill.status === 'CLOSED' ? 'Paid Tax Invoice' : bill.status}</p>
            <p className="text-[#7C665B] tabular-nums">{new Date(bill.closedAt || bill.createdAt).toLocaleString('en-IN')}</p>
          </div>
        </div>

        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-[#E7DDD0] text-left text-[#7C665B]">
              <th className="py-1.5 font-semibold">Item</th>
              <th className="py-1.5 text-center font-semibold">Qty</th>
              <th className="py-1.5 text-right font-semibold">Amt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F6F0E4]">
            {allItems.map((item: any) => (
              <tr key={item.id}>
                <td className="py-2 pr-2 font-medium">{item.name}</td>
                <td className="py-2 text-center tabular-nums">{item.quantity}</td>
                <td className="py-2 text-right font-semibold tabular-nums">₹{Number(item.totalPrice).toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="border-t border-dashed border-[#DDD2C3] pt-3 space-y-1 text-xs">
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span className="tabular-nums">₹{Number(bill.subtotal).toFixed(2)}</span>
          </div>
          {Number(bill.discountAmount) > 0 && (
            <div className="flex justify-between text-[#15803D]">
              <span>Discount</span>
              <span className="tabular-nums">− ₹{Number(bill.discountAmount).toFixed(2)}</span>
            </div>
          )}
          {Number(bill.serviceCharge) > 0 && (
            <div className="flex justify-between">
              <span>Service Charge</span>
              <span className="tabular-nums">₹{Number(bill.serviceCharge).toFixed(2)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>CGST</span>
            <span className="tabular-nums">₹{Number(bill.cgstAmount).toFixed(2)}</span>
          </div>
          <div className="flex justify-between">
            <span>SGST</span>
            <span className="tabular-nums">₹{Number(bill.sgstAmount).toFixed(2)}</span>
          </div>
          {Number(bill.roundOff) !== 0 && (
            <div className="flex justify-between">
              <span>Round Off</span>
              <span className="tabular-nums">₹{Number(bill.roundOff).toFixed(2)}</span>
            </div>
          )}
          <div className="flex justify-between text-base font-bold border-t border-[#E7DDD0] pt-2 tabular-nums">
            <span>Grand Total</span>
            <span className="text-[#B02F00]">₹{Number(bill.grandTotal).toFixed(2)}</span>
          </div>
        </div>

        {bill.payments && bill.payments.length > 0 && (
          <div className="border-t border-dashed border-[#DDD2C3] pt-3 text-xs space-y-1">
            <p className="font-semibold text-[11px] text-[#7C665B]">Payments Recorded</p>
            {bill.payments.map((p: any) => (
              <div key={p.id} className="flex justify-between">
                <span>{p.method}{p.reference ? ` (${p.reference})` : ''}</span>
                <span className="font-semibold tabular-nums">₹{Number(p.amount).toFixed(2)}</span>
              </div>
            ))}
          </div>
        )}

        {upiUri && bill.status !== 'CLOSED' && (
          <div className="pt-2 text-center space-y-2 border-t border-dashed border-[#DDD2C3]">
            <p className="text-xs font-semibold">Scan to Pay ₹{bill.grandTotal}</p>
            <QrCodeImg value={upiUri} size={150} alt="UPI Payment QR" />
          </div>
        )}

        {bill.rewardCodes && bill.rewardCodes.length > 0 && (
          <div className="border-t border-dashed border-[#DDD2C3] pt-3 space-y-2 text-xs">
            <p className="font-bold text-[#1F1B10]">🎁 Your Active Reward Codes</p>
            {bill.rewardCodes.map((rc: any) => (
              <div
                key={rc.code}
                className="p-2.5 rounded-lg bg-[#FFF8F3] border border-[#F2C6B0] flex items-center justify-between gap-2"
              >
                <div>
                  <p className="font-mono font-bold text-sm text-[#B02F00]">{rc.code}</p>
                  <p className="text-[11px] text-[#5B4B41]">{rc.title}</p>
                </div>
                <a
                  target="_blank"
                  rel="noreferrer"
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `Use my reward code ${rc.code} (${rc.title}) at ${bill.restaurant?.name || 'our restaurant'}!`
                  )}`}
                  className="px-2.5 py-1 rounded bg-[#15803D] text-white font-semibold text-[11px] print:hidden"
                >
                  Save to WhatsApp
                </a>
              </div>
            ))}
          </div>
        )}

        {/* 1-Tap Verified Dish Ratings */}
        <div className="border-t border-dashed border-[#DDD2C3] pt-3 space-y-2.5 text-xs print:hidden">
          <p className="font-bold text-[#1F1B10]">Rate Your Dishes (1 Tap)</p>
          {(() => {
            const seen = new Set<string>();
            const uniqueDishes: Array<{ orderId: string; menuItemId: string; name: string }> = [];
            (bill.orders || []).forEach((o: any) => {
              (o.items || []).forEach((it: any) => {
                if (it.menuItemId && !seen.has(it.menuItemId)) {
                  seen.add(it.menuItemId);
                  uniqueDishes.push({ orderId: o.id, menuItemId: it.menuItemId, name: it.name });
                }
              });
            });
            return uniqueDishes.map((d) => {
              const key = `${d.orderId}:${d.menuItemId}`;
              const current = ratedItems[key];
              return (
                <div key={d.menuItemId} className="p-2.5 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1F1B10] truncate">{d.name}</span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          disabled={savingRateKey === key}
                          onClick={() => submitDishRating(d.orderId, d.menuItemId, star)}
                          className={`text-base leading-none px-0.5 ${
                            (current?.rating || 0) >= star ? 'text-amber-500' : 'text-[#D6CBB8]'
                          }`}
                        >
                          ★
                        </button>
                      ))}
                    </div>
                  </div>
                  {(openTagKey === key || (current?.rating && current.rating <= 2 && !current.tag)) && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <span className="text-[10px] text-[#7C665B] self-center">Quick issue tag:</span>
                      {['Cold', 'Too Salty', 'Small Portion', 'Late'].map((tg) => (
                        <button
                          key={tg}
                          type="button"
                          onClick={() => submitDishRating(d.orderId, d.menuItemId, current?.rating || 2, tg)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            current?.tag === tg
                              ? 'bg-[#B02F00] text-white border-[#B02F00]'
                              : 'bg-white text-[#5B4B41] border-[#DDD2C3]'
                          }`}
                        >
                          {tg}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            });
          })()}
        </div>

        <div className="pt-2 flex gap-3 print:hidden">
          <button
            onClick={() => window.print()}
            className="flex-1 bg-[#1F1B10] hover:bg-[#343024] text-white py-2.5 rounded-lg text-xs font-semibold transition-colors"
          >
            Print / Save PDF
          </button>
        </div>
      </div>
    </div>
  );
}
