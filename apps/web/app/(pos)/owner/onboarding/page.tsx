'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { api, OUTLET_PRESETS, ROLE_PERMISSION_TEMPLATES, type PlaceType, type OutletDefaults } from '@foodmart/shared';
import { useAuthStore } from '../../stores/authStore';
import { Button, Card, PageHeader } from '@/components/ui';

type Team = OutletDefaults['teamTemplate'];
const initial = OUTLET_PRESETS.CASUAL_DINEIN;
const field = 'w-full rounded-lg border border-[#DDD2C3] bg-white px-3 py-3 text-sm focus-visible:ring-2 focus-visible:ring-[#B02F00]/30';
const selectedClass = (selected: boolean) => 'rounded-xl border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-[#B02F00]/30 ' + (selected ? 'border-[#B02F00] bg-[#FFF1EB]' : 'border-[#E7DDD0] bg-white hover:bg-[#FCF9F3]');

export default function OwnerOnboardingQuizPage() {
  const router = useRouter();
  const refreshMe = useAuthStore(s => s.refreshMe);
  const [placeType, setPlaceType] = useState<PlaceType>('CASUAL_DINEIN');
  const [teamTemplate, setTeamTemplate] = useState<Team | ''>(initial.teamTemplate);
  const [defaults, setDefaults] = useState<OutletDefaults>(initial);
  const [upiId, setUpiId] = useState('');
  const [gstPercent, setGstPercent] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [existing, setExisting] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.get<any>('/owner/profile').then(res => {
      if (!res.success || !res.data?.restaurant) throw new Error('Unable to load current settings.');
      if (!active) return;
      const r = res.data.restaurant;
      setExisting(Boolean(r.setupCompleted));
      setUpiId(r.upiId || '');
      const suggested: PlaceType = !r.allowDineIn ? 'TAKEAWAY_CLOUD' : !r.allowTakeaway ? 'FINE_DINE' : r.allowReservations ? 'CASUAL_DINEIN' : 'CAFE_SNACKS';
      setPlaceType(suggested);
      setTeamTemplate(r.setupCompleted ? '' : OUTLET_PRESETS[suggested].teamTemplate);
      setDefaults({ ...OUTLET_PRESETS[suggested], securityMode: r.securityMode, allowDineIn: r.allowDineIn, allowTakeaway: r.allowTakeaway, allowReservations: r.allowReservations });
      // A newly provisioned placeholder tax record is not tax confirmation.
      if (r.setupCompleted && res.data.taxConfig) setGstPercent(String(res.data.taxConfig.isActive ? res.data.taxConfig.gstPercent : 0));
    }).catch(err => {
      if (active) { setLoadFailed(true); setError(err instanceof Error ? err.message : 'Unable to load settings.'); }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  function choosePreset(type: PlaceType) {
    setPlaceType(type);
    setDefaults(OUTLET_PRESETS[type]);
    setTeamTemplate(OUTLET_PRESETS[type].teamTemplate);
    setConfirmed(false);
  }

  const invalid = !teamTemplate || (!defaults.allowDineIn && !defaults.allowTakeaway) || gstPercent.trim() === '' || Number(gstPercent) < 0 || Number(gstPercent) > 28 || !Number.isFinite(Number(gstPercent)) || !confirmed;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (invalid || saving || loading || loadFailed) return;
    setSaving(true);
    setError('');
    try {
      const res = await api.post<{ success: boolean; message?: string }>('/owner/onboarding', {
        placeType, teamTemplate, securityMode: defaults.securityMode, allowDineIn: defaults.allowDineIn,
        allowTakeaway: defaults.allowTakeaway, allowReservations: defaults.allowReservations,
        upiId: upiId.trim(), gstPercent: Number(gstPercent),
      });
      if (!res.success) throw new Error(res.message || 'Unable to save settings.');
      await refreshMe();
      router.push('/owner/readiness');
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to save settings.'); }
    finally { setSaving(false); }
  }

  return <div className="mx-auto max-w-4xl space-y-6 pb-10">
    <PageHeader eyebrow="GETTING STARTED / BUSINESS DEFAULTS" title="Make Foodmart yours"
      subtitle="Choose a starting point, then adjust it to match how your restaurant actually works."
      actions={<Button href="/owner/readiness" variant="outline">Setup checklist</Button>} />
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
    {loading ? <Card className="p-6"><p role="status">Loading current settings…</p></Card> : loadFailed ? <Button onClick={() => window.location.reload()}>Retry loading settings</Button> :
    <form onSubmit={handleSubmit} className="space-y-5" onChange={() => setConfirmed(false)}>
      {existing && <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">You are reconfiguring an existing outlet. Applying this setup replaces the team permission template and service defaults. Review all choices before saving.</div>}
      <Card className="p-5 sm:p-6 space-y-4">
        <div><p className="text-xs font-bold tracking-widest text-[#B02F00]">01 / BUSINESS</p><h2 className="mt-1 text-lg font-semibold">Choose a recommended preset</h2><p className="text-sm text-[#5B4B41]">Presets never activate a payment gateway or choose a tax rate.</p></div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(Object.keys(OUTLET_PRESETS) as PlaceType[]).map(type => <button key={type} type="button" aria-pressed={placeType === type} className={selectedClass(placeType === type)} onClick={() => choosePreset(type)}>
            <span className="block font-semibold">{OUTLET_PRESETS[type].label}</span><span className="mt-1 block text-sm text-[#5B4B41]">{OUTLET_PRESETS[type].description}</span>
          </button>)}
        </div>
      </Card>
      <Card className="p-5 sm:p-6 space-y-4">
        <div><p className="text-xs font-bold tracking-widest text-[#B02F00]">02 / TEAM</p><h2 className="mt-1 text-lg font-semibold">How does your team operate?</h2></div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(Object.keys(ROLE_PERMISSION_TEMPLATES) as Team[]).map(key => <button key={key} type="button" aria-pressed={teamTemplate === key} className={selectedClass(teamTemplate === key)} onClick={() => { setTeamTemplate(key); setConfirmed(false); }}>
            <span className="block font-semibold text-sm">{ROLE_PERMISSION_TEMPLATES[key].label}</span><span className="mt-1 block text-xs leading-relaxed text-[#5B4B41]">{ROLE_PERMISSION_TEMPLATES[key].subtitle}</span>
          </button>)}
        </div>
      </Card>
      <Card className="p-5 sm:p-6 space-y-4">
        <div><p className="text-xs font-bold tracking-widest text-[#B02F00]">03 / SERVICE</p><h2 className="mt-1 text-lg font-semibold">Ordering and verification</h2></div>
        <fieldset className="flex flex-wrap gap-3"><legend className="sr-only">Ordering services</legend>
          <label className="rounded-lg border p-3 text-sm flex items-center gap-2"><input type="checkbox" checked={defaults.allowDineIn} onChange={e => setDefaults(prev => ({...prev, allowDineIn: e.target.checked, allowReservations: e.target.checked && prev.allowReservations}))}/> Dine-in and QR</label>
          <label className="rounded-lg border p-3 text-sm flex items-center gap-2"><input type="checkbox" checked={defaults.allowTakeaway} onChange={e => setDefaults(prev => ({...prev, allowTakeaway: e.target.checked}))}/> Takeaway</label>
          <label className="rounded-lg border p-3 text-sm flex items-center gap-2"><input type="checkbox" disabled={!defaults.allowDineIn} checked={defaults.allowReservations} onChange={e => setDefaults(prev => ({...prev, allowReservations: e.target.checked}))}/> Reservations</label>
        </fieldset>
        <label className="block text-sm font-semibold">QR verification<select className={field + ' mt-2'} value={defaults.securityMode} onChange={e => setDefaults(prev => ({...prev, securityMode: e.target.value as OutletDefaults['securityMode']}))}>
          <option value="VERIFY_CODE">Verify table code (recommended)</option><option value="OPEN">Open QR ordering</option><option value="PREPAID_FIRST">Online payment before preparation</option>
        </select></label>
        {defaults.securityMode === 'PREPAID_FIRST' && <p className="text-sm text-amber-800 bg-amber-50 p-3 rounded-lg">Prepaid service requires a configured and verified gateway. Configure and test it before accepting prepaid orders.</p>}
      </Card>
      <Card className="p-5 sm:p-6 space-y-4">
        <div><p className="text-xs font-bold tracking-widest text-[#B02F00]">04 / BILLING</p><h2 className="mt-1 text-lg font-semibold">Review your billing settings</h2><p className="text-sm text-[#5B4B41]">Confirm your applicable GST rate with your accountant. This setup does not determine tax eligibility.</p></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold">Restaurant UPI ID (optional)<input className={field + ' mt-2'} value={upiId} onChange={e => setUpiId(e.target.value)} placeholder="restaurant@bank"/></label>
          <label className="text-sm font-semibold">Applicable GST percentage<input required type="number" min="0" max="28" step="0.01" className={field + ' mt-2'} value={gstPercent} onChange={e => setGstPercent(e.target.value)} placeholder="Confirm applicable rate"/></label>
        </div>
        <label className="flex items-start gap-3 text-sm leading-relaxed"><input className="mt-1" type="checkbox" checked={confirmed} onChange={e => { e.stopPropagation(); setConfirmed(e.target.checked); }}/> I have reviewed the ordering rules, team permissions and applicable billing settings.</label>
      </Card>
      <div className="flex flex-wrap justify-end gap-3"><Button href="/owner/readiness" variant="outline" size="lg">Cancel</Button><Button type="submit" size="lg" disabled={invalid || saving}>{saving ? 'Saving…' : 'Save and continue'}</Button></div>
    </form>}
  </div>;
}
