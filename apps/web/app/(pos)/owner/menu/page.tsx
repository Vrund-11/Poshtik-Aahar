'use client';

import React, { useState, useEffect, useRef } from 'react';
import { api, getCookie } from '@foodmart/shared';
import { useAuth } from '../../context/AuthContext';
import { BranchMenuSyncCard } from '../_components/BranchMenuSyncCard';
import { MenuImportModal } from '../_components/MenuImportModal';
import { ModifierEditor } from './ModifierEditor';
import { Badge, Button, EmptyState, PageHeader } from '@/components/ui';
import { DietaryDot, DishPhoto, compressImageForUpload } from '@/components/DishPhoto';

interface MenuItem {
  id: string;
  name: string;
  description?: string;
  price: number;
  isAvailable: boolean;
  isVeg?: boolean;
  dietaryType?: 'VEG' | 'NON_VEG' | 'EGG';
  spiceLevel?: number;
  imageUrl?: string | null;
  categoryId?: string;
  modifiers?: unknown;
}

interface Category {
  id: string;
  name: string;
  isActive: boolean;
  items: MenuItem[];
}

export default function MenuManagementPage() {
  const { user } = useAuth();
  const [categories, setCategories] = useState<Category[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [editPrice, setEditPrice] = useState('');
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editDietary, setEditDietary] = useState<'VEG' | 'NON_VEG' | 'EGG'>('VEG');
  const [editImageUrl, setEditImageUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);

  const loadMenu = async () => {
    if (!user?.restaurantId) return;
    try {
      const res: any = await api.get('/owner/menus/categories');
      if (res.success && res.data) {
        const cats = (res.data.categories || res.data) as Category[];
        const validCats = Array.isArray(cats) ? cats : [];
        setCategories(validCats);
        if (validCats.length > 0) {
          const match = selectedCategory
            ? validCats.find((c) => c.id === selectedCategory.id) || validCats[0]
            : validCats[0];
          setSelectedCategory(match);
        }
      }
    } catch (e) {
      console.error('Failed to load menu:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMenu();
  }, [user?.restaurantId]);

  const handleAddCategory = async () => {
    const name = prompt('New menu category name:');
    if (!name || !name.trim()) return;
    try {
      await api.post('/owner/menus/categories', { name: name.trim(), sortOrder: categories.length + 1 });
      await loadMenu();
    } catch (e) {
      console.error('Failed to add category:', e);
    }
  };

  const toggleItemAvailability = async (itemId: string) => {
    try {
      const res: any = await api.patch(`/owner/menus/items/${itemId}/availability`);
      if (res.success) {
        await loadMenu();
      }
    } catch (e) {
      console.error('Failed to toggle availability:', e);
    }
  };

  const toggleCategoryActive = async (cat: Category, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res: any = await api.patch(`/owner/menus/categories/${cat.id}`, { isActive: !cat.isActive });
      if (res?.success) await loadMenu();
    } catch {}
  };

  const openEditDrawer = (item: MenuItem) => {
    setEditingItem(item);
    setEditError('');
    setEditName(item.name);
    setEditDesc(item.description || '');
    setEditPrice(String(item.price));
    setEditDietary(item.dietaryType || (item.isVeg === false ? 'NON_VEG' : 'VEG'));
    setEditImageUrl(item.imageUrl || '');
  };

  const handleSaveItem = async () => {
    if (!editingItem) return;
    const price = Number(editPrice);
    if (!editName.trim() || !editPrice.trim() || !Number.isFinite(price) || price < 0) {
      setEditError('Enter a dish name and a valid non-negative price.'); return;
    }
    setEditError('');
    setSaving(true);
    try {
      const response: any = await api.patch(`/owner/menus/items/${editingItem.id}`, {
        name: editName.trim(),
        description: editDesc.trim(),
        price,
        dietaryType: editDietary,
        isVeg: editDietary === 'VEG',
        ...(editImageUrl.trim() ? { imageUrl: editImageUrl.trim() } : {}),
      });
      if (!response?.success) throw new Error(response?.message || 'Could not save this dish.');
      setEditingItem(null);
      await loadMenu();
    } catch (e) {
      setEditError(e instanceof Error ? e.message : 'Could not save this dish. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDishImageUpload = async (file: File) => {
    try {
      const compressed = await compressImageForUpload(file);
      const fd = new FormData();
      fd.append('image', compressed);
      const token = getCookie('staff_token');
      const res = await fetch('/api/v1/owner/menus/items/upload-image', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
        body: fd,
      });
      const json = await res.json();
      if (res.ok && json?.data?.url) setEditImageUrl(json.data.url);
    } catch {}
  };

  const displayedItems = (selectedCategory?.items || []).filter((item) => {
    if (!searchQuery.trim()) return true;
    return item.name.toLowerCase().includes(searchQuery.toLowerCase());
  });

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 bg-[#EFE7D8] rounded-lg w-48" />
        <div className="h-64 bg-[#EFE7D8] rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Menu Catalog"
        title="Menu & Availability"
        subtitle="Manage categories, prices, dietary badges, and instant 86 availability toggles."
        actions={
          <>
            <Button variant="secondary" onClick={() => setImportOpen(true)}>
              Import / Paste AI Menu
            </Button>
            <Button variant="outline" onClick={handleAddCategory}>
              + New Category
            </Button>
            <Button href="/owner/menu/add">+ New Dish</Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Category Rail */}
        <div className="lg:col-span-4 fm-card p-3 space-y-1.5 h-fit">
          <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#7C665B]">
            Categories ({categories.length})
          </p>
          {categories.length === 0 ? (
            <p className="text-xs text-[#7C665B] p-3">No categories yet.</p>
          ) : (
            categories.map((cat) => {
              const active = selectedCategory?.id === cat.id;
              return (
                <div
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat)}
                  className={`w-full cursor-pointer px-3 py-2.5 rounded-lg flex items-center justify-between gap-2 transition-colors text-xs ${
                    active
                      ? 'bg-[#B02F00] text-white font-semibold'
                      : 'hover:bg-[#FBF7EF] text-[#1F1B10]'
                  }`}
                >
                  <span className={`truncate flex-1 ${!cat.isActive ? 'opacity-60 line-through' : ''}`}>
                    {cat.name}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => toggleCategoryActive(cat, e)}
                      title="Toggle entire category ON/OFF"
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        cat.isActive
                          ? active
                            ? 'bg-emerald-500 text-white border-emerald-400'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-stone-200 text-stone-700 border-stone-300'
                      }`}
                    >
                      {cat.isActive ? 'ON' : 'OFF'}
                    </button>
                    <span
                      className={`tabular-nums px-1.5 py-0.5 rounded text-[11px] ${
                        active ? 'bg-white/20 text-white' : 'bg-[#F6F0E4] text-[#5B4B41]'
                      }`}
                    >
                      {cat.items?.length || 0}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Dish List */}
        <div className="lg:col-span-8 space-y-4">
          <div className="fm-card p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#1F1B10]">
                {selectedCategory?.name || 'All Items'}
              </h2>
              <p className="text-xs text-[#7C665B] tabular-nums">
                {displayedItems.length} item{displayedItems.length === 1 ? '' : 's'} shown
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <span className="material-symbols-outlined text-[18px] text-[#7C665B] absolute left-3 top-1/2 -translate-y-1/2">
                search
              </span>
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search dishes..."
                className="w-full h-9 pl-9 pr-3 bg-[#FCF9F3] border border-[#DDD2C3] rounded-lg text-xs outline-none focus:border-[#B02F00]"
              />
            </div>
          </div>

          {displayedItems.length === 0 ? (
            <EmptyState
              icon="restaurant_menu"
              title="No menu items in this category"
              description="Add a dish to make it available on QR Menu and Counter POS."
              action={<Button href="/owner/menu/add">Add Dish</Button>}
            />
          ) : (
            <div className="space-y-2.5">
              {displayedItems.map((item) => (
                <div
                  key={item.id}
                  className="fm-card p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <DishPhoto
                    imageUrl={item.imageUrl}
                    name={item.name}
                    dietaryType={item.dietaryType}
                    isVeg={item.isVeg}
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <DietaryDot dietaryType={item.dietaryType} isVeg={item.isVeg} />
                      <h3 className="text-sm font-semibold text-[#1F1B10] truncate">{item.name}</h3>
                      <Badge tone={item.isAvailable ? 'success' : 'danger'}>
                        {item.isAvailable ? 'In Stock' : 'Sold Out'}
                      </Badge>
                    </div>
                    {item.description && (
                      <p className="text-xs text-[#7C665B] truncate">{item.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-bold text-sm text-[#B02F00] tabular-nums">
                      ₹{Number(item.price)}
                    </span>
                    <Button size="sm" variant="outline" onClick={() => openEditDrawer(item)}>
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant={item.isAvailable ? 'secondary' : 'default'}
                      onClick={() => toggleItemAvailability(item.id)}
                    >
                      {item.isAvailable ? 'Mark Sold Out' : 'Restock'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {editingItem && (
            <div className="fm-card p-5 border-t-2 border-t-[#B02F00] space-y-4 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#1F1B10]">
                  Edit Dish · {editingItem.name}
                </h3>
                <button onClick={() => setEditingItem(null)} className="text-[#7C665B] hover:text-[#1F1B10]">
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
              {editError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">{editError}</p>}
              <ModifierEditor key={editingItem.id} itemId={editingItem.id} raw={editingItem.modifiers} onSaved={() => { setEditingItem(null); void loadMenu(); }} />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-[#5B4B41] block mb-1">Dish Name</label>
                  <input
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                  />
                </div>
                <div>
                  <label className="font-semibold text-[#5B4B41] block mb-1">Price (₹)</label>
                  <input
                    type="number"
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-semibold text-[#5B4B41] block mb-1">Description</label>
                  <input
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    className="w-full h-9 px-3 bg-white border border-[#DDD2C3] rounded-lg"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <div className="flex items-center gap-3">
                  <select
                    value={editDietary}
                    onChange={(e) => setEditDietary(e.target.value as 'VEG' | 'NON_VEG' | 'EGG')}
                    className="h-9 px-2.5 bg-white border border-[#DDD2C3] rounded-lg font-semibold"
                  >
                    <option value="VEG">Veg</option>
                    <option value="NON_VEG">Non-Veg</option>
                    <option value="EGG">Contains Egg</option>
                  </select>
                  <input
                    ref={uploadRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) handleDishImageUpload(f);
                    }}
                  />
                  <Button size="sm" variant="outline" onClick={() => uploadRef.current?.click()}>
                    Upload Photo
                  </Button>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditingItem(null)}>
                    Cancel
                  </Button>
                  <Button size="sm" onClick={handleSaveItem} disabled={saving}>
                    {saving ? 'Saving...' : 'Save Dish'}
                  </Button>
                </div>
              </div>
            </div>
          )}

          <BranchMenuSyncCard />
        </div>
      </div>

      <MenuImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={loadMenu}
      />
    </div>
  );
}
