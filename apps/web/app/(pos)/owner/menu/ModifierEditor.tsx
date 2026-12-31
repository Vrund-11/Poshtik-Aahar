'use client';

import { useState } from 'react';
import { api } from '@foodmart/shared';

type Entry = { name: string; price?: number; required?: boolean; minSelections?: number; maxSelections?: number; options?: { name: string; price: number }[]; [key: string]: unknown };

export function ModifierEditor({ itemId, raw, onSaved }: { itemId: string; raw: unknown; onSaved: () => void }) {
  const [initial] = useState(() => {
    try {
      const value = raw === null ? [] : typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!Array.isArray(value) || value.some((e: any) => !e || typeof e.name !== 'string' ||
        (e.options !== undefined && (!Array.isArray(e.options) || e.options.some((o: any) => !o || typeof o.name !== 'string' || typeof o.price !== 'number'))) ||
        (e.options === undefined && typeof e.price !== 'number'))) return null;
      return value as Entry[];
    } catch { return null; }
  });
  const [entries, setEntries] = useState<Entry[] | null>(initial);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const update = (i: number, patch: Partial<Entry>) => setEntries(current => current!.map((entry, n) => n === i ? { ...entry, ...patch } : entry));
  const save = async () => {
    if (!entries || raw === undefined) return;
    const names = new Set<string>();
    for (const entry of entries) {
      const key = entry.name.trim().toLowerCase();
      const options = entry.options;
      if (!key || (options && names.has(key)) || (!options && (!Number.isFinite(entry.price) || Number(entry.price) < 0)) ||
        (options && (!options.length || !Number.isInteger(entry.minSelections ?? 0) || !Number.isInteger(entry.maxSelections ?? 1) || (entry.minSelections ?? 0) < 0 || Math.max(entry.required ? 1 : 0, entry.minSelections ?? 0) > options.length || (entry.maxSelections !== undefined && (entry.maxSelections < Math.max(1, entry.required ? 1 : 0, entry.minSelections ?? 0) || entry.maxSelections > options.length)) || options.some(o => !o.name.trim() || !Number.isFinite(o.price) || o.price < 0) || new Set(options.map(o => o.name.trim().toLowerCase())).size !== options.length))) {
        setError('Check names, prices and selection limits before saving.'); return;
      }
      if (options) names.add(key);
    }
    setError(''); setSaving(true);
    try {
      const result: any = await api.patch('/owner/menus/items/' + encodeURIComponent(itemId), { modifiers: entries, expectedModifiers: raw });
      if (!result?.success) throw new Error(result?.message || 'Could not save options');
      onSaved();
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save options'); }
    finally { setSaving(false); }
  };
  if (!entries) return <p role="alert">These options cannot be edited safely here. Contact support before changing this dish.</p>;
  return <section className="space-y-3 rounded-lg border border-[#DDD2C3] p-3">
    <h4 className="font-semibold">Dish options</h4>
    <p>Changes are checked against the version you opened. If another person changes these options, refresh before saving.</p>
    {entries.map((entry, i) => <fieldset key={i} className="space-y-2 rounded border p-2" disabled={saving}>
      <legend>{entry.options ? 'Option group' : 'Extra option'}</legend>
      <label className="block">Name <input aria-label={`Name ${i + 1}`} value={entry.name} onChange={e => update(i, { name: e.target.value })} className="border p-1" /></label>
      {entry.options ? <>
        <label className="block"><input type="checkbox" checked={Boolean(entry.required)} onChange={e => update(i, { required: e.target.checked })} /> Required</label>
        <label className="block">Minimum <input aria-label={`Minimum ${i + 1}`} type="number" min="0" value={entry.minSelections ?? 0} onChange={e => update(i, { minSelections: Number(e.target.value) })} className="border p-1" /></label>
        <label className="block">Maximum (leave blank for no limit) <input aria-label={`Maximum ${i + 1}`} type="number" min="1" value={entry.maxSelections ?? ''} onChange={e => update(i, { maxSelections: e.target.value === '' ? undefined : Number(e.target.value) })} className="border p-1" /></label>
        {entry.options.map((option, j) => <div key={j} className="flex gap-2">
          <input aria-label={`Option name ${i + 1} ${j + 1}`} value={option.name} onChange={e => update(i, { options: entry.options!.map((o, n) => n === j ? { ...o, name: e.target.value } : o) })} className="border p-1" />
          <input aria-label={`Option price ${i + 1} ${j + 1}`} type="number" min="0" value={Number.isFinite(option.price) ? option.price : ''} onChange={e => update(i, { options: entry.options!.map((o, n) => n === j ? { ...o, price: e.target.value === '' ? NaN : Number(e.target.value) } : o) })} className="border p-1" />
          <button type="button" onClick={() => update(i, { options: entry.options!.filter((_, n) => n !== j) })}>Remove option</button>
        </div>)}
        <button type="button" onClick={() => update(i, { options: [...entry.options!, { name: '', price: 0 }] })}>Add option</button>
      </> : <label className="block">Price <input aria-label={`Price ${i + 1}`} type="number" min="0" value={Number.isFinite(entry.price) ? entry.price : ''} onChange={e => update(i, { price: e.target.value === '' ? NaN : Number(e.target.value) })} className="border p-1" /></label>}
      <button type="button" onClick={() => setEntries(entries.filter((_, n) => n !== i))}>Remove {entry.options ? 'group' : 'extra'}</button>
    </fieldset>)}
    <button type="button" onClick={() => setEntries([...entries, { name: '', required: false, minSelections: 0, maxSelections: 1, options: [{ name: '', price: 0 }] }])}>Add option group</button>
    {error && <p role="alert">{error}</p>}
    <button type="button" disabled={saving || raw === undefined} onClick={save} className="rounded bg-[#B02F00] px-3 py-2 text-white">Save options</button>
  </section>;
}
