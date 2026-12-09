'use client';

import React, { useEffect, useState } from 'react';
import { api } from '@foodmart/shared';
import { useAuthStore } from '../../stores/authStore';

export default function OwnerInventoryPage() {
  const user = useAuthStore((s) => s.user);
  const [tab, setTab] = useState<'STOCK' | 'RECIPES' | 'FORECAST'>('STOCK');
  const [materials, setMaterials] = useState<any[]>([]);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [selectedMenuItem, setSelectedMenuItem] = useState('');
  const [recipeLines, setRecipeLines] = useState<Array<{ rawMaterialId: string; qtyPerServing: string }>>([]);
  const [forecast, setForecast] = useState<any>(null);

  const [name, setName] = useState('');
  const [unit, setUnit] = useState('kg');
  const [stock, setStock] = useState('10');
  const [minQty, setMinQty] = useState('2');
  const [cost, setCost] = useState('0');

  const loadMaterials = async () => {
    const res: any = await api.get('/inventory/materials').catch(() => ({ success: false }));
    if (res.success) setMaterials(res.data || []);
  };

  useEffect(() => {
    loadMaterials();
    if (user?.restaurantId) {
      api.get<any>(`/menus/${user.restaurantId}/menu`).then((res) => {
        const cats = Array.isArray(res.data) ? res.data : res.data?.categories || [];
        const flat = cats.flatMap((c: any) => c.items || []);
        setMenuItems(flat);
        if (flat.length > 0) setSelectedMenuItem(flat[0].id);
      }).catch(() => {});
    }
    api.get<any>('/inventory/forecast').then((res) => {
      if (res.success) setForecast(res.data);
    }).catch(() => {});
  }, [user?.restaurantId]);

  useEffect(() => {
    if (!selectedMenuItem) return;
    api.get<any>(`/inventory/recipes/${selectedMenuItem}`).then((res) => {
      if (res.success) {
        setRecipeLines(
          (res.data || []).map((r: any) => ({
            rawMaterialId: r.rawMaterialId,
            qtyPerServing: String(r.qtyPerServing),
          }))
        );
      }
    }).catch(() => {});
  }, [selectedMenuItem]);

  const lowStockCount = materials.filter((m) => m.isLowStock).length;

  return (
    <div className="space-y-lg">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h2 className="font-headline-lg text-headline-lg text-primary">Inventory, BOM Recipes & Prep Forecast</h2>
          <p className="text-sm text-on-surface-variant">
            Track raw ingredients, auto-deduct on every kitchen order, and forecast tomorrow&apos;s prep list.
          </p>
        </div>
        {lowStockCount > 0 && (
          <span className="px-4 py-1.5 rounded-full bg-error-container text-on-error-container text-xs font-bold">
            {lowStockCount} Low Stock Alert(s)
          </span>
        )}
      </div>

      <div className="flex gap-2">
        {(['STOCK', 'RECIPES', 'FORECAST'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-full text-xs font-bold ${tab === t ? 'bg-primary text-on-primary' : 'bg-surface-container'}`}
          >
            {t === 'STOCK' ? 'Raw Materials' : t === 'RECIPES' ? 'Dish BOM Recipes' : 'Tomorrow Prep Forecast'}
          </button>
        ))}
      </div>

      {tab === 'STOCK' && (
        <div className="space-y-md">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await api.post('/inventory/materials', {
                name,
                unit,
                currentStock: Number(stock),
                minAlertQty: Number(minQty),
                costPerUnit: Number(cost),
              });
              setName('');
              loadMaterials();
            }}
            className="bg-surface-container-low p-md rounded-xl border border-outline-variant/30 grid grid-cols-2 md:grid-cols-6 gap-2 items-end text-xs"
          >
            <div className="col-span-2">
              <label className="font-bold block mb-1">Material Name</label>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Paneer" required className="w-full bg-surface border rounded-xl px-3 py-2" />
            </div>
            <div>
              <label className="font-bold block mb-1">Unit</label>
              <input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="kg / L / pcs" className="w-full bg-surface border rounded-xl px-3 py-2" />
            </div>
            <div>
              <label className="font-bold block mb-1">Stock</label>
              <input type="number" step="0.1" value={stock} onChange={(e) => setStock(e.target.value)} className="w-full bg-surface border rounded-xl px-3 py-2" />
            </div>
            <div>
              <label className="font-bold block mb-1">Min Alert</label>
              <input type="number" step="0.1" value={minQty} onChange={(e) => setMinQty(e.target.value)} className="w-full bg-surface border rounded-xl px-3 py-2" />
            </div>
            <button type="submit" className="py-2.5 rounded-full bg-primary text-on-primary font-bold">Add</button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-md">
            {materials.map((m) => (
              <div key={m.id} className={`p-md rounded-xl border text-xs space-y-2 ${m.isLowStock ? 'bg-red-50 border-red-400' : 'bg-surface-container-low border-outline-variant/30'}`}>
                <div className="flex justify-between items-start">
                  <div>
                    <p className="font-bold text-sm">{m.name}</p>
                    <p className="text-on-surface-variant">Alert below {m.minAlertQty} {m.unit}</p>
                  </div>
                  <span className="font-headline-sm text-lg text-primary">{m.currentStock} {m.unit}</span>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={async () => {
                      const val = prompt(`Purchase quantity added (${m.unit}):`, '5');
                      if (val) {
                        await api.post(`/inventory/materials/${m.id}/adjust`, { deltaQty: Number(val), reason: 'PURCHASE' });
                        loadMaterials();
                      }
                    }}
                    className="flex-1 py-1.5 rounded-full bg-emerald-600 text-white font-bold"
                  >
                    + Purchase
                  </button>
                  <button
                    onClick={async () => {
                      const val = prompt(`Wastage quantity (${m.unit}):`, '0.5');
                      if (val) {
                        await api.post(`/inventory/materials/${m.id}/adjust`, { deltaQty: Number(val), reason: 'WASTAGE' });
                        loadMaterials();
                      }
                    }}
                    className="flex-1 py-1.5 rounded-full bg-amber-600 text-white font-bold"
                  >
                    - Wastage
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'RECIPES' && (
        <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-md max-w-2xl text-xs">
          <div>
            <label className="font-bold block mb-1 uppercase">Select Dish</label>
            <select
              value={selectedMenuItem}
              onChange={(e) => setSelectedMenuItem(e.target.value)}
              className="w-full bg-surface border border-outline-variant rounded-xl px-3 py-2.5 text-sm"
            >
              {menuItems.map((it) => (
                <option key={it.id} value={it.id}>{it.name}</option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            {recipeLines.map((rl, idx) => (
              <div key={idx} className="flex gap-2 items-center">
                <select
                  value={rl.rawMaterialId}
                  onChange={(e) => setRecipeLines((prev) => prev.map((x, i) => (i === idx ? { ...x, rawMaterialId: e.target.value } : x)))}
                  className="flex-1 bg-surface border rounded-xl px-3 py-2"
                >
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>{m.name} ({m.unit})</option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.001"
                  value={rl.qtyPerServing}
                  onChange={(e) => setRecipeLines((prev) => prev.map((x, i) => (i === idx ? { ...x, qtyPerServing: e.target.value } : x)))}
                  placeholder="Qty/serving"
                  className="w-28 bg-surface border rounded-xl px-3 py-2"
                />
                <button onClick={() => setRecipeLines((p) => p.filter((_, i) => i !== idx))} className="text-error font-bold px-2">X</button>
              </div>
            ))}
            <button
              onClick={() => materials[0] && setRecipeLines((p) => [...p, { rawMaterialId: materials[0].id, qtyPerServing: '0.15' }])}
              className="px-4 py-1.5 rounded-full bg-surface-container border font-bold"
            >
              + Add Ingredient
            </button>
          </div>
          <button
            onClick={async () => {
              await api.put(`/inventory/recipes/${selectedMenuItem}`, {
                ingredients: recipeLines.map((r) => ({ rawMaterialId: r.rawMaterialId, qtyPerServing: Number(r.qtyPerServing) })),
              });
              alert('Recipe BOM saved! Orders for this dish now auto-deduct ingredients.');
            }}
            className="px-6 py-2.5 rounded-full bg-primary text-on-primary font-bold"
          >
            Save Recipe
          </button>
        </div>
      )}

      {tab === 'FORECAST' && forecast && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-md text-xs">
          <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-2">
            <h3 className="font-headline-sm text-sm uppercase text-primary">Expected Dish Demand ({forecast.tomorrowWeekday})</h3>
            {(forecast.dishes || []).map((d: any) => (
              <div key={d.menuItemId} className="flex justify-between py-1.5 border-b border-outline-variant/20">
                <span className="font-bold">{d.name}</span>
                <span>{d.predictedQty} servings</span>
              </div>
            ))}
          </div>
          <div className="bg-surface-container-low p-lg rounded-xl border border-outline-variant/30 space-y-2">
            <h3 className="font-headline-sm text-sm uppercase text-primary">Ingredients Required vs Current Stock</h3>
            {(forecast.materialsNeeded || []).map((m: any) => (
              <div key={m.id} className="flex justify-between py-1.5 border-b border-outline-variant/20">
                <span className="font-bold">{m.name}</span>
                <span>Need {m.neededQty} {m.unit} (Have {m.currentStock}) {m.shortfallQty > 0 ? `· Buy ${m.shortfallQty}!` : ''}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
