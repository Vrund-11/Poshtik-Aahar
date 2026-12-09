'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@foodmart/shared';
import { useAuth } from '../../../context/AuthContext';
import { Button, PageHeader } from '@/components/ui';

export default function AddMenuItemPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [itemName, setItemName] = useState('');
  const [description, setDescription] = useState('');
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [categoryId, setCategoryId] = useState('');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [isVeg, setIsVeg] = useState(true);
  const [spiceLevel, setSpiceLevel] = useState(1);
  const [price, setPrice] = useState('');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    if (!user?.restaurantId) return;
    api
      .get<any>(`/menus/${user.restaurantId}/menu`)
      .then((res) => {
        const cats = (res.data?.categories || res.data || []) as Array<{ id: string; name: string }>;
        if (Array.isArray(cats) && cats.length > 0) {
          setCategories(cats);
          setCategoryId(cats[0].id);
        }
      })
      .catch(() => {});
  }, [user?.restaurantId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim() || !price) return;
    setSaving(true);
    setErrMsg('');
    try {
      let targetCatId = categoryId;
      if ((!targetCatId || targetCatId === '__NEW__') && newCategoryName.trim()) {
        const catRes: any = await api.post('/owner/menus/categories', {
          name: newCategoryName.trim(),
          sortOrder: categories.length + 1,
        });
        targetCatId = catRes?.data?.id || '';
      }
      if (!targetCatId) {
        setErrMsg('Please select or create a category.');
        setSaving(false);
        return;
      }

      await api.post('/owner/menus/items', {
        categoryId: targetCatId,
        name: itemName.trim(),
        description: description.trim() || undefined,
        isVeg,
        spiceLevel,
        price: Number(price),
      });
      router.push('/owner/menu');
    } catch (err: any) {
      setErrMsg(err.message || 'Failed to add menu item.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <PageHeader
        eyebrow="Menu Catalog"
        title="Add New Dish"
        subtitle="Publish a live menu item to Guest QR Menu and Counter POS."
        actions={
          <Button variant="outline" onClick={() => router.back()}>
            Back
          </Button>
        }
      />

      {errMsg && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs font-semibold">
          {errMsg}
        </div>
      )}

      <form onSubmit={handleSave} className="fm-card p-5 space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="font-semibold text-[#5B4B41] block mb-1">Dish Name *</label>
            <input
              required
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
              placeholder="e.g. Paneer Tikka Masala"
            />
          </div>

          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Category *</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value="__NEW__">+ Create new category</option>
            </select>
          </div>

          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Price (₹) *</label>
            <input
              required
              type="number"
              min="1"
              step="0.5"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
              placeholder="299"
            />
          </div>

          {(categoryId === '__NEW__' || categories.length === 0) && (
            <div className="sm:col-span-2">
              <label className="font-semibold text-[#5B4B41] block mb-1">New Category Name *</label>
              <input
                required
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
                placeholder="e.g. Main Course"
              />
            </div>
          )}

          <div className="sm:col-span-2">
            <label className="font-semibold text-[#5B4B41] block mb-1">Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full p-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00] resize-none"
              placeholder="Key ingredients and portion notes..."
            />
          </div>

          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1.5">Dietary Preference</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsVeg(true)}
                className={`h-9 rounded-lg font-semibold border ${
                  isVeg ? 'bg-[#15803D] text-white border-[#15803D]' : 'bg-white border-[#DDD2C3] text-[#5B4B41]'
                }`}
              >
                Veg
              </button>
              <button
                type="button"
                onClick={() => setIsVeg(false)}
                className={`h-9 rounded-lg font-semibold border ${
                  !isVeg ? 'bg-[#B91C1C] text-white border-[#B91C1C]' : 'bg-white border-[#DDD2C3] text-[#5B4B41]'
                }`}
              >
                Non-Veg
              </button>
            </div>
          </div>

          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1.5">Spice Level</label>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { v: 0, l: 'None' },
                { v: 1, l: 'Mild' },
                { v: 2, l: 'Med' },
                { v: 3, l: 'Hot' },
              ].map((s) => (
                <button
                  key={s.v}
                  type="button"
                  onClick={() => setSpiceLevel(s.v)}
                  className={`h-9 rounded-lg font-semibold border ${
                    spiceLevel === s.v
                      ? 'bg-[#B02F00] text-white border-[#B02F00]'
                      : 'bg-white border-[#DDD2C3] text-[#5B4B41]'
                  }`}
                >
                  {s.l}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="pt-2 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || !itemName.trim() || !price}>
            {saving ? 'Saving...' : 'Save Dish'}
          </Button>
        </div>
      </form>
    </div>
  );
}
