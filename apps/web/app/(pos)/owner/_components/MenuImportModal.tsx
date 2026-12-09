'use client';

import React, { useState, useRef } from 'react';
import { api, getCookie, NAMED_AVATAR_VALUE } from '@foodmart/shared';
import { Button } from '@/components/ui';
import { DishPhoto, compressImageForUpload } from '@/components/DishPhoto';

export interface PreviewMenuItem {
  name: string;
  nameHi?: string | null;
  description?: string | null;
  price: number;
  isVeg?: boolean;
  dietaryType?: 'VEG' | 'NON_VEG' | 'EGG';
  spiceLevel?: number;
  imageUrl?: string | null;
  imageQuery?: string | null;
  baseQuery?: string | null;
  photoCandidates?: string[];
  modifiers?: any[];
}

export interface PreviewCategory {
  name: string;
  items: PreviewMenuItem[];
}

const FREE_AI_PROMPT = `Extract this restaurant menu completely and return ONLY valid JSON in this exact structure:
{
  "categories": [
    {
      "name": "Category Name",
      "items": [
        {
          "name": "Dish Name",
          "price": 120,
          "dietaryType": "VEG",
          "description": "Short 1-line note or empty string",
          "imageQuery": "specific English dish photo search term",
          "baseQuery": "broader parent dish keyword",
          "modifiers": []
        }
      ]
    }
  ]
}
Rules: dietaryType must be VEG, NON_VEG, or EGG. Give single Regular price, put Half/Full or Cheese add-ons inside modifiers: [{"name":"Size","required":true,"options":[{"name":"Regular","price":0},{"name":"Large","price":80}]}].`;

export function MenuImportModal({
  open,
  onClose,
  onImported,
  adminRestaurantId,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => Promise<void> | void;
  adminRestaurantId?: string;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<{ catIdx: number; itemIdx: number } | null>(null);
  const dishPhotoInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<'PASTE' | 'MEDIA'>('PASTE');
  const [rawPaste, setRawPaste] = useState('');
  const [importMode, setImportMode] = useState<'ADD_ONLY' | 'UPSERT'>('ADD_ONLY');
  const [filterView, setFilterView] = useState<'ALL' | 'NEEDS_PHOTO'>('ALL');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [resultMsg, setResultMsg] = useState('');
  const [categories, setCategories] = useState<PreviewCategory[]>([]);
  const [candidateIndex, setCandidateIndex] = useState<Record<string, number>>({});

  if (!open) return null;

  const parsePasteUrl = adminRestaurantId
    ? `/admin/restaurants/${adminRestaurantId}/menu/parse-paste`
    : '/owner/menu/parse-paste';
  const commitUrl = adminRestaurantId
    ? `/admin/restaurants/${adminRestaurantId}/menu/import`
    : '/owner/menu/import-from-image';
  const mediaApiUrl = adminRestaurantId
    ? `/api/v1/admin/restaurants/${adminRestaurantId}/menu/import`
    : '/api/v1/owner/menu/import-from-image';
  const uploadImgUrl = adminRestaurantId
    ? `/api/v1/admin/restaurants/${adminRestaurantId}/menu/items/upload-image`
    : '/api/v1/owner/menus/items/upload-image';

  const handleCopyPrompt = async () => {
    await navigator.clipboard?.writeText(FREE_AI_PROMPT).catch(() => {});
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  const handleParsePaste = async () => {
    if (!rawPaste.trim()) {
      setError('Paste JSON or CSV from ChatGPT / Gemini first.');
      return;
    }
    setScanning(true);
    setError('');
    setResultMsg('');
    try {
      const res: any = await api.post(parsePasteUrl, { rawText: rawPaste, resolvePhotos: true });
      if (!res?.success || !res?.data?.categories) {
        throw new Error(res?.message || 'Failed to parse pasted text');
      }
      setCategories(res.data.categories);
      setCandidateIndex({});
    } catch (e: any) {
      setError(e.message || 'Invalid menu format');
    } finally {
      setScanning(false);
    }
  };

  const handleFileUpload = async (file: File) => {
    setError('');
    setResultMsg('');
    setScanning(true);
    try {
      const formData = new FormData();
      formData.append('image', file);
      formData.append('preview', 'true');
      const token = getCookie('staff_token');
      const res = await fetch(mediaApiUrl, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
        body: formData,
      });
      const data = await res.json().catch(() => ({ success: false, message: 'Import failed' }));
      if (!res.ok || !data.success) throw new Error(data.message || 'Scan failed');
      setCategories(data.data?.categories || []);
      setCandidateIndex({});
    } catch (e: any) {
      setError(e.message || 'Failed to scan menu');
    } finally {
      setScanning(false);
    }
  };

  const updateItem = (catIdx: number, itemIdx: number, patch: Partial<PreviewMenuItem>) => {
    setCategories((prev) =>
      prev.map((c, ci) =>
        ci !== catIdx
          ? c
          : {
              ...c,
              items: c.items.map((it, ii) => (ii !== itemIdx ? it : { ...it, ...patch })),
            }
      )
    );
  };

  const cycleNextPhoto = (catIdx: number, itemIdx: number, item: PreviewMenuItem) => {
    const cands = item.photoCandidates || [];
    if (cands.length === 0) return;
    const key = `${catIdx}-${itemIdx}`;
    const nextIdx = ((candidateIndex[key] ?? 0) + 1) % cands.length;
    setCandidateIndex((prev) => ({ ...prev, [key]: nextIdx }));
    updateItem(catIdx, itemIdx, { imageUrl: cands[nextIdx] });
  };

  const retryKeyword = async (catIdx: number, itemIdx: number, item: PreviewMenuItem) => {
    const custom = window.prompt('Enter food search keyword (Wikimedia Commons):', item.imageQuery || item.name);
    if (!custom || !custom.trim()) return;
    try {
      const res: any = await api.get(`/owner/menu/wikimedia-search?q=${encodeURIComponent(custom.trim())}`).catch(() => null);
      const urls: string[] = Array.isArray(res?.data) ? res.data : [];
      if (urls.length > 0) {
        updateItem(catIdx, itemIdx, {
          imageQuery: custom.trim(),
          photoCandidates: urls.slice(0, 6),
          imageUrl: urls[0],
        });
      } else {
        setError(`No photos found for "${custom}". Try Upload Downloads or Named Badge.`);
      }
    } catch {}
  };

  const triggerDownloadsUpload = (catIdx: number, itemIdx: number) => {
    uploadInputRef.current = { catIdx, itemIdx };
    dishPhotoInputRef.current?.click();
  };

  const handleDishPhotoChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = uploadInputRef.current;
    e.target.value = '';
    if (!file || !target) return;
    try {
      const compressed = await compressImageForUpload(file);
      const formData = new FormData();
      formData.append('image', compressed);
      const token = getCookie('staff_token');
      const res = await fetch(uploadImgUrl, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
        body: formData,
      });
      const json = await res.json();
      if (res.ok && json?.data?.url) {
        updateItem(target.catIdx, target.itemIdx, { imageUrl: json.data.url });
      } else {
        setError(json?.message || 'Image upload failed');
      }
    } catch {
      setError('Image upload failed');
    }
  };

  const handleCommit = async () => {
    const validCategories = categories
      .map((c) => ({
        name: c.name.trim(),
        items: c.items.filter((i) => i.name.trim() && Number(i.price) > 0),
      }))
      .filter((c) => c.name && c.items.length > 0);

    if (validCategories.length === 0) {
      setError('Keep at least one valid dish with a positive price.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res: any = await api.post(commitUrl, { categories: validCategories, mode: importMode });
      if (!res?.success) throw new Error(res?.message || 'Import failed');
      setResultMsg(res.message || 'Menu imported cleanly!');
      setCategories([]);
      setRawPaste('');
      await onImported();
    } catch (e: any) {
      setError(e.message || 'Failed to save menu');
    } finally {
      setSaving(false);
    }
  };

  const totalCount = categories.reduce((acc, c) => acc + c.items.length, 0);
  const badgeOnlyCount = categories.reduce(
    (acc, c) =>
      acc + c.items.filter((i) => !i.imageUrl || i.imageUrl === NAMED_AVATAR_VALUE).length,
    0
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
      <div className="bg-[#FCF9F3] border border-[#DDD2C3] rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E7DDD0] flex items-center justify-between bg-[#FBF7EF]">
          <div>
            <h3 className="text-base font-bold text-[#1F1B10]">Smart Menu & Free Photo Importer</h3>
            <p className="text-xs text-[#7C665B]">
              Paste ChatGPT/Gemini JSON (₹0 free) or scan Photo/PDF. Photos auto-resolve without duplicates.
            </p>
          </div>
          <button onClick={onClose} className="text-[#7C665B] hover:text-[#1F1B10] text-lg font-bold px-2">
            ×
          </button>
        </div>

        <input
          ref={dishPhotoInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={handleDishPhotoChosen}
        />

        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium">{error}</div>
          )}
          {resultMsg && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-medium">
              {resultMsg}
            </div>
          )}

          {categories.length === 0 ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('PASTE')}
                    className={`px-3 py-1.5 rounded-lg font-semibold border ${
                      activeTab === 'PASTE'
                        ? 'bg-[#B02F00] text-white border-[#B02F00]'
                        : 'bg-white text-[#5B4B41] border-[#DDD2C3]'
                    }`}
                  >
                    1. Paste AI JSON / CSV (Recommended)
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('MEDIA')}
                    className={`px-3 py-1.5 rounded-lg font-semibold border ${
                      activeTab === 'MEDIA'
                        ? 'bg-[#B02F00] text-white border-[#B02F00]'
                        : 'bg-white text-[#5B4B41] border-[#DDD2C3]'
                    }`}
                  >
                    2. Direct Photo / PDF Scan
                  </button>
                </div>

                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'ADD_ONLY' | 'UPSERT')}
                  className="px-3 py-1.5 rounded-lg border border-[#DDD2C3] bg-white font-semibold"
                >
                  <option value="ADD_ONLY">Mode: Add New Dishes Only</option>
                  <option value="UPSERT">Mode: Update Prices + Add New (Keep Custom Photos)</option>
                </select>
              </div>

              {activeTab === 'PASTE' ? (
                <div className="space-y-3 bg-white border border-[#E7DDD0] rounded-xl p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#1F1B10]">
                      Step A: Copy prompt -&gt; paste menu PDF/photo into ChatGPT/Gemini -&gt; paste output below
                    </span>
                    <Button size="sm" variant="outline" onClick={handleCopyPrompt}>
                      {copiedPrompt ? 'Copied Prompt!' : 'Copy Free AI Prompt'}
                    </Button>
                  </div>
                  <textarea
                    rows={8}
                    value={rawPaste}
                    onChange={(e) => setRawPaste(e.target.value)}
                    placeholder={'Paste AI JSON or CSV rows (e.g.\nSnacks,Cheese Vada Pav,45,VEG\nSnacks,Mumbai Vada Pav,30,VEG)'}
                    className="w-full p-3 border border-[#DDD2C3] rounded-lg font-mono text-[11px] bg-[#FCF9F3] outline-none focus:border-[#B02F00]"
                  />
                  <div className="flex justify-end">
                    <Button onClick={handleParsePaste} disabled={scanning}>
                      {scanning ? 'Finding Unique Food Photos...' : 'Parse & Auto-Match Free Photos →'}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="p-6 bg-white border border-dashed border-[#DDD2C3] rounded-xl text-center space-y-3">
                  <p className="text-sm font-semibold text-[#1F1B10]">Upload Menu Photo or PDF (Max 5MB)</p>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleFileUpload(f);
                    }}
                  />
                  <Button disabled={scanning} onClick={() => fileInputRef.current?.click()}>
                    {scanning ? 'Scanning & Matching Photos...' : 'Choose Menu Photo / PDF'}
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFilterView('ALL')}
                    className={`px-3 py-1 rounded-full font-semibold border ${
                      filterView === 'ALL'
                        ? 'bg-[#1F1B10] text-white border-[#1F1B10]'
                        : 'bg-white text-[#5B4B41] border-[#DDD2C3]'
                    }`}
                  >
                    All Dishes ({totalCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterView('NEEDS_PHOTO')}
                    className={`px-3 py-1 rounded-full font-semibold border ${
                      filterView === 'NEEDS_PHOTO'
                        ? 'bg-[#B02F00] text-white border-[#B02F00]'
                        : 'bg-white text-[#5B4B41] border-[#DDD2C3]'
                    }`}
                  >
                    Badge Only ({badgeOnlyCount})
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    value={importMode}
                    onChange={(e) => setImportMode(e.target.value as 'ADD_ONLY' | 'UPSERT')}
                    className="px-2.5 py-1 rounded-lg border border-[#DDD2C3] bg-white font-semibold"
                  >
                    <option value="ADD_ONLY">Add New Only</option>
                    <option value="UPSERT">Update + Add New</option>
                  </select>
                  <Button size="sm" variant="outline" onClick={() => setCategories([])}>
                    Back
                  </Button>
                </div>
              </div>

              {categories.map((cat, ci) => {
                const itemsToShow = cat.items
                  .map((it, ii) => ({ it, ii }))
                  .filter(
                    ({ it }) =>
                      filterView === 'ALL' || !it.imageUrl || it.imageUrl === NAMED_AVATAR_VALUE
                  );
                if (itemsToShow.length === 0) return null;

                return (
                  <div key={`${cat.name}-${ci}`} className="bg-white border border-[#E7DDD0] rounded-xl p-4 space-y-2.5">
                    <input
                      value={cat.name}
                      onChange={(e) =>
                        setCategories((prev) =>
                          prev.map((c, idx) => (idx === ci ? { ...c, name: e.target.value } : c))
                        )
                      }
                      className="font-bold text-sm text-[#1F1B10] border-b border-transparent focus:border-[#B02F00] outline-none bg-transparent"
                    />
                    <div className="space-y-2">
                      {itemsToShow.map(({ it, ii }) => (
                        <div
                          key={`${ci}-${ii}`}
                          className="flex flex-wrap items-center gap-2.5 p-2 rounded-lg bg-[#FCF9F3] border border-[#EFE7DA]"
                        >
                          <DishPhoto imageUrl={it.imageUrl} name={it.name} dietaryType={it.dietaryType} isVeg={it.isVeg} />
                          <input
                            value={it.name}
                            onChange={(e) => updateItem(ci, ii, { name: e.target.value })}
                            className="flex-1 min-w-[140px] bg-white border border-[#DDD2C3] rounded px-2 py-1 font-medium"
                          />
                          <input
                            type="number"
                            value={it.price}
                            onChange={(e) => updateItem(ci, ii, { price: Number(e.target.value) })}
                            className="w-20 bg-white border border-[#DDD2C3] rounded px-2 py-1 tabular-nums"
                          />
                          <select
                            value={it.dietaryType || (it.isVeg === false ? 'NON_VEG' : 'VEG')}
                            onChange={(e) => {
                              const dt = e.target.value as 'VEG' | 'NON_VEG' | 'EGG';
                              updateItem(ci, ii, { dietaryType: dt, isVeg: dt === 'VEG' });
                            }}
                            className="bg-white border border-[#DDD2C3] rounded px-2 py-1"
                          >
                            <option value="VEG">Veg</option>
                            <option value="NON_VEG">Non-Veg</option>
                            <option value="EGG">Egg</option>
                          </select>
                          <div className="flex flex-wrap items-center gap-1">
                            {(it.photoCandidates?.length || 0) > 1 && (
                              <button
                                type="button"
                                onClick={() => cycleNextPhoto(ci, ii, it)}
                                className="px-2 py-1 rounded border border-[#DDD2C3] bg-white hover:bg-[#FBF7EF] text-[11px] font-semibold"
                              >
                                Next Photo ({((candidateIndex[`${ci}-${ii}`] ?? 0) % (it.photoCandidates?.length || 1)) + 1}/{it.photoCandidates?.length})
                              </button>
                            )}
                            {!adminRestaurantId && (
                              <button
                                type="button"
                                onClick={() => retryKeyword(ci, ii, it)}
                                className="px-2 py-1 rounded border border-[#DDD2C3] bg-white hover:bg-[#FBF7EF] text-[11px]"
                              >
                                Keyword
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => triggerDownloadsUpload(ci, ii)}
                              className="px-2 py-1 rounded border border-[#DDD2C3] bg-white hover:bg-[#FFF4EE] text-[#B02F00] text-[11px] font-semibold"
                            >
                              Downloads
                            </button>
                            <button
                              type="button"
                              onClick={() => updateItem(ci, ii, { imageUrl: NAMED_AVATAR_VALUE })}
                              className="px-2 py-1 rounded border border-[#DDD2C3] bg-white text-[11px]"
                            >
                              Badge
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" onClick={onClose}>
                  Close
                </Button>
                <Button onClick={handleCommit} disabled={saving}>
                  {saving ? 'Saving to Menu...' : `Publish ${totalCount} Dishes`}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
