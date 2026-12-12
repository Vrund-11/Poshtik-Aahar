'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, type SetupCheck } from '@foodmart/shared';
import { Badge, Button, PageHeader, Card } from '@/components/ui';

type Readiness = { checks: SetupCheck[]; configured: boolean; remainingRequired: number };

export default function OwnerReadinessPage() {
  const [data, setData] = useState<Readiness | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get<{ success: boolean; data?: Readiness; message?: string }>('/owner/onboarding/readiness');
      if (!res.success || !res.data) throw new Error(res.message || 'Could not load setup.');
      setData(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load setup.');
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const required = data?.checks.filter(c => c.state !== 'optional') ?? [];
  const complete = required.filter(c => c.state === 'complete').length;
  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">
      <PageHeader eyebrow="GETTING STARTED" title="Your restaurant setup"
        subtitle="Configure your outlet at your own pace. Progress is checked against saved records."
        actions={<><Button href="/owner" variant="outline">Dashboard</Button><Button onClick={load} disabled={loading} variant="secondary">{loading ? 'Checking…' : 'Refresh progress'}</Button></>} />
      {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error} <button className="font-semibold underline ml-2" onClick={load}>Retry</button></div>}
      {loading && !data && <Card className="p-6"><p role="status" className="text-sm text-[#5B4B41]">Checking saved restaurant settings…</p></Card>}
      {data && <>
        <section className="rounded-2xl bg-[#1F1B10] text-white p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="text-xs uppercase tracking-widest text-[#E7DDD0]">Configuration checklist</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight">{complete} of {required.length} checks complete</h2></div>
            <Badge tone={data.configured ? 'success' : 'warning'}>{data.configured ? 'Configuration complete' : data.remainingRequired + ' to review'}</Badge>
          </div>
          <progress className="h-2 w-full accent-[#F9A078]" aria-label="Configuration progress" value={complete} max={Math.max(required.length, 1)} />
          <p className="text-sm text-[#E7DDD0]">Configuration is not proof of production readiness. Verify a real practice workflow before serving customers.</p>
          <Button href={data.checks.find(c => c.state === 'required')?.href || '/pos'} size="lg">{data.configured ? 'Open POS for practice' : 'Continue setup'}</Button>
        </section>
        <div className="grid gap-3 sm:grid-cols-2">
          {data.checks.map((check, i) => <Card key={check.id} className="flex flex-col gap-4 p-5">
            <div className="flex items-center justify-between gap-3">
              <span className="rounded-lg bg-[#F6F0E4] px-3 py-2 text-xs font-bold tabular-nums text-[#5B4B41]">{String(i+1).padStart(2,'0')}</span>
              <Badge tone={check.state === 'complete' ? 'success' : check.state === 'required' ? 'warning' : 'neutral'}>{check.state === 'complete' ? 'Configured' : check.state === 'required' ? 'Needs attention' : 'Optional'}</Badge>
            </div>
            <div className="flex-1"><h2 className="font-semibold text-lg">{check.label}</h2><p className="mt-1 text-sm leading-relaxed text-[#5B4B41]">{check.description}</p></div>
            <Button href={check.href} variant="outline" className="self-start">{check.state === 'complete' ? 'Review' : 'Configure'}</Button>
          </Card>)}
        </div>
        <Card className="p-6 space-y-3">
          <h2 className="text-lg font-semibold">Before your first service</h2>
          <p className="text-sm text-[#5B4B41]">On the actual devices, run a practice order, confirm the kitchen ticket, test receipt printing, settle the bill and reconcile the day-end report. Use your training environment, not live customer data.</p>
          <div className="flex flex-wrap gap-2"><Button href="/pos" variant="outline">Open POS</Button><Button href="/kitchen" variant="outline">Kitchen display</Button><Button href="/owner/z-report" variant="outline">Day-end report</Button></div>
        </Card>
      </>}
    </div>
  );
}
