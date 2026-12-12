'use client';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api, OUTLET_PRESETS, type PlaceType } from '@foodmart/shared';
import { Button, Card, PageHeader, Badge } from '@/components/ui';

type Plan = 'TRIAL' | 'BASIC' | 'GROWTH';
type Created = { restaurant: { id: string; name: string }; owner: { email: string; temporaryPassword: string }; provisioning: { branches: number; tables: number; credentialDelivery: 'MANUAL' } };
const field = 'w-full rounded-lg border border-[#DDD2C3] bg-white px-3 py-2.5 text-sm';
export default function SetupRestaurant() {
  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [plan, setPlan] = useState<Plan>('TRIAL');
  const [days, setDays] = useState('30');
  const [type, setType] = useState<PlaceType>('CASUAL_DINEIN');
  const [branch, setBranch] = useState('Main outlet');
  const [address, setAddress] = useState('');
  const [floor, setFloor] = useState('Ground floor');
  const [count, setCount] = useState('5');
  const [capacity, setCapacity] = useState('4');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<Created | null>(null);
  const [copied, setCopied] = useState(false);
  const preset = OUTLET_PRESETS[type];
  const tableCount = preset.allowDineIn ? Number(count) : 0;
  const maxTables = plan === 'BASIC' ? 5 : 100;
  const valid = name.trim().length >= 2 && ownerName.trim().length >= 2 && address.trim().length >= 5 && branch.trim().length >= 2 && Number.isInteger(Number(days)) && Number(days) >= 1 && Number(days) <= 3660 && Number.isInteger(tableCount) && tableCount >= 0 && tableCount <= maxTables && (!preset.allowDineIn || (floor.trim().length > 0 && Number.isInteger(Number(capacity)) && Number(capacity) >= 1 && Number(capacity) <= 30));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy || created) return;
    setBusy(true); setError('');
    try {
      const res = await api.post<{success: boolean; data?: Created; message?: string}>('/admin/restaurants', {
        name, ownerName, ownerEmail, ownerPhone, plan, planDurationDays: Number(days),
        allowDineIn: preset.allowDineIn, allowTakeaway: preset.allowTakeaway, allowReservations: preset.allowReservations,
        initialOutlet: { name: branch, address, floorName: floor, tableCount, tableCapacity: Number(capacity) },
      });
      if (!res.success || !res.data) throw new Error(res.message || 'Could not create restaurant');
      setCreated(res.data);
    } catch (e) { setError(e instanceof Error ? e.message : 'Creation failed. Check restaurant list before retrying.'); }
    finally { setBusy(false); }
  }
  return <div className="mx-auto max-w-4xl space-y-5 pb-10">
    <PageHeader eyebrow="PARTNERS / PROVISIONING" title="Onboard a restaurant" subtitle="Create the account and outlet together. The owner confirms business rules and tax settings after sign-in." actions={<Button href="/admin/restaurants" variant="outline">All restaurants</Button>}/>
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
    {created ? <Card className="p-6 space-y-5">
      <Badge tone="success">Account created</Badge><h2 className="text-xl font-semibold">{created.restaurant.name}</h2>
      <p className="text-sm">{created.provisioning.branches} outlet · {created.provisioning.tables} tables · Owner account ready for first sign-in.</p>
      <div className="rounded-xl border border-[#DDD2C3] p-4 space-y-2"><h3 className="font-semibold">Private owner handoff</h3><p className="text-sm">No email was sent. Share these credentials privately with the verified owner. The password is shown here once and must be changed on first login.</p>
        <p className="text-sm">Email: {created.owner.email}</p><p className="font-mono break-all text-sm">Temporary password: {created.owner.temporaryPassword}</p>
        <Button variant="outline" onClick={async()=>{try {await navigator.clipboard.writeText('Owner email: '+created.owner.email+'\nTemporary password: '+created.owner.temporaryPassword+'\nSign in: '+window.location.origin+'/login');setCopied(true);} catch {setError('Clipboard unavailable. Copy the credentials manually.');}}}>{copied?'Copied':'Copy private credentials'}</Button>
      </div>
      <p className="text-sm text-[#5B4B41]">Next: import the real menu, ask the owner to review GST and team permissions, verify printing and settlement, then enable QR ordering. Configuration is not launch approval.</p>
      <div className="flex flex-wrap gap-3"><Button href={'/admin/restaurants/'+created.restaurant.id}>Open restaurant workspace</Button><Button href="/admin/restaurants" variant="outline">Back to list</Button></div>
    </Card> : <form onSubmit={submit} className="space-y-5">
      <Card className="p-5 sm:p-6 space-y-4"><h2 className="font-semibold text-lg">01 · Restaurant and owner</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="text-sm font-semibold">Restaurant name<input className={field+' mt-1'} required minLength={2} maxLength={120} value={name} onChange={e=>setName(e.target.value)}/></label>
          <label className="text-sm font-semibold">Owner name<input className={field+' mt-1'} required minLength={2} maxLength={120} value={ownerName} onChange={e=>setOwnerName(e.target.value)}/></label>
          <label className="text-sm font-semibold">Owner email<input className={field+' mt-1'} required type="email" value={ownerEmail} onChange={e=>setOwnerEmail(e.target.value)}/></label>
          <label className="text-sm font-semibold">Owner mobile<input className={field+' mt-1'} required type="tel" pattern="(?:[+]91[ -]?)?[6-9][0-9]{9}" placeholder="9876543210" value={ownerPhone} onChange={e=>setOwnerPhone(e.target.value)}/></label>
        </div></Card>
      <Card className="p-5 sm:p-6 space-y-4"><h2 className="font-semibold text-lg">02 · Business type</h2>
        <div className="grid sm:grid-cols-2 gap-3">{(Object.keys(OUTLET_PRESETS) as PlaceType[]).map(key=><button type="button" key={key} aria-pressed={key===type} onClick={()=>setType(key)} className={'rounded-xl border p-4 text-left '+(key===type?'border-[#B02F00] bg-[#FFF1EB]':'border-[#E7DDD0]')}><span className="block font-semibold">{OUTLET_PRESETS[key].label}</span><span className="block text-sm text-[#5B4B41] mt-1">{OUTLET_PRESETS[key].description}</span></button>)}</div>
      </Card>
      <Card className="p-5 sm:p-6 space-y-4"><h2 className="font-semibold text-lg">03 · Outlet and tables</h2>
        <label className="block text-sm font-semibold">Outlet name<input className={field+' mt-1'} required value={branch} onChange={e=>setBranch(e.target.value)}/></label>
        <label className="block text-sm font-semibold">Outlet address<textarea className={field+' mt-1'} required minLength={5} maxLength={500} value={address} onChange={e=>setAddress(e.target.value)}/></label>
        {preset.allowDineIn?<div className="grid sm:grid-cols-3 gap-3"><label className="text-sm font-semibold">Floor name<input className={field+' mt-1'} required value={floor} onChange={e=>setFloor(e.target.value)}/></label><label className="text-sm font-semibold">Number of tables<input className={field+' mt-1'} required type="number" min="0" max={maxTables} step="1" value={count} onChange={e=>setCount(e.target.value)}/></label><label className="text-sm font-semibold">Seats per table<input className={field+' mt-1'} required type="number" min="1" max="30" step="1" value={capacity} onChange={e=>setCapacity(e.target.value)}/></label></div>:<p className="text-sm text-[#5B4B41]">Takeaway-only setup creates no dining tables.</p>}
        <p className="text-sm text-[#5B4B41]">Table codes are generated automatically. QR ordering starts paused.</p>
      </Card>
      <Card className="p-5 sm:p-6 space-y-4"><h2 className="font-semibold text-lg">04 · Subscription</h2><div className="grid sm:grid-cols-2 gap-4">
        <label className="text-sm font-semibold">Plan<select className={field+' mt-1'} value={plan} onChange={e=>{setPlan(e.target.value as Plan);if(e.target.value==='BASIC'&&Number(count)>5)setCount('5');}}><option value="TRIAL">Trial</option><option value="BASIC">Starter</option><option value="GROWTH">Growth</option></select></label>
        <label className="text-sm font-semibold">Duration in days<input className={field+' mt-1'} required type="number" min="1" max="3660" step="1" value={days} onChange={e=>setDays(e.target.value)}/></label>
        </div><p className="text-sm text-[#5B4B41]">This configures access only. It does not charge the restaurant or enable online payments.</p></Card>
      <Card className="p-5 space-y-3"><h2 className="font-semibold">Review before creating</h2><p className="text-sm">One owner, one outlet, {tableCount} tables, an empty menu and {plan.toLowerCase()} access. GST is not assumed; the owner confirms applicable tax settings.</p><div className="flex flex-wrap justify-end gap-2"><Button href="/admin/restaurants" variant="outline">Cancel</Button><Button type="submit" disabled={!valid||busy}>{busy?'Creating…':'Create restaurant and outlet'}</Button></div></Card>
    </form>}
  </div>;
}
