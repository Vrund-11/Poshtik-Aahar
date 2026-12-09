'use client';

import React, { useState, useEffect } from 'react';
import { api } from '@foodmart/shared';
import { useAuth } from '../../context/AuthContext';
import { Badge, Button, EmptyState, PageHeader } from '@/components/ui';

interface TableItem {
  id: string;
  number: number;
  capacity: number;
  status: string;
}

interface FloorItem {
  id: string;
  name: string;
  tables: TableItem[];
}

interface Branch {
  id: string;
  name: string;
  address?: string;
  phone?: string;
  isActive: boolean;
}

export default function RestaurantSetupPage() {
  const { user } = useAuth();
  const [restaurantName, setRestaurantName] = useState('');
  const [cuisineType, setCuisineType] = useState('');
  const [description, setDescription] = useState('');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState<Branch | null>(null);
  const [floors, setFloors] = useState<FloorItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const [newBranchName, setNewBranchName] = useState('');
  const [newBranchAddress, setNewBranchAddress] = useState('');
  const [addingBranch, setAddingBranch] = useState(false);

  const loadSetup = async () => {
    if (!user?.restaurantId) return;
    try {
      const [restRes, branchRes]: any = await Promise.all([
        api.get(`/api/v1/restaurants/${user.restaurantId}`),
        api.get('/owner/branches'),
      ]);
      if (restRes?.success && restRes.data) {
        setRestaurantName(restRes.data.name || '');
        setCuisineType(restRes.data.cuisineType || '');
        setDescription(restRes.data.description || '');
      }
      if (branchRes?.success && Array.isArray(branchRes.data)) {
        setBranches(branchRes.data);
        if (branchRes.data.length > 0 && !selectedBranch) {
          setSelectedBranch(branchRes.data[0]);
        }
      }
    } catch (e) {
      console.error('Failed to load outlet setup:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSetup();
  }, [user?.restaurantId]);

  const loadFloorsAndTables = async (branchId: string) => {
    try {
      const fRes: any = await api.get(`/owner/branches/${branchId}/floors`);
      if (fRes?.success && Array.isArray(fRes.data)) {
        const enriched: FloorItem[] = await Promise.all(
          fRes.data.map(async (fl: any) => {
            const tRes: any = await api.get(`/owner/floors/${fl.id}/tables`).catch(() => ({ data: [] }));
            return {
              id: fl.id,
              name: fl.name,
              tables: Array.isArray(tRes?.data) ? tRes.data : [],
            };
          })
        );
        setFloors(enriched);
      } else {
        setFloors([]);
      }
    } catch {
      setFloors([]);
    }
  };

  useEffect(() => {
    if (selectedBranch?.id) {
      loadFloorsAndTables(selectedBranch.id);
    }
  }, [selectedBranch?.id]);

  const handleSaveProfile = async () => {
    setSaving(true);
    setMsg('');
    try {
      await api.patch('/owner/profile', {
        name: restaurantName.trim() || undefined,
        cuisineType: cuisineType.trim() || undefined,
        description: description.trim() || undefined,
      });
      setMsg('Restaurant profile updated.');
    } catch (e: any) {
      setMsg(e.message || 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBranchName.trim() || !newBranchAddress.trim()) return;
    setSaving(true);
    setMsg('');
    try {
      const res: any = await api.post('/owner/branches', {
        name: newBranchName.trim(),
        address: newBranchAddress.trim(),
      });
      if (res?.success && res.data) {
        setNewBranchName('');
        setNewBranchAddress('');
        setAddingBranch(false);
        await loadSetup();
        setSelectedBranch(res.data);
        setMsg('Branch created.');
      }
    } catch (e: any) {
      setMsg(e.message || 'Could not create branch.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddFloor = async () => {
    if (!selectedBranch) return;
    const floorName = prompt('Floor name (e.g. Rooftop, First Floor):');
    if (!floorName || !floorName.trim()) return;
    try {
      await api.post(`/owner/branches/${selectedBranch.id}/floors`, {
        name: floorName.trim(),
        sortOrder: floors.length + 1,
      });
      await loadFloorsAndTables(selectedBranch.id);
    } catch (e: any) {
      setMsg(e.message || 'Failed to add floor.');
    }
  };

  const handleAddTable = async (floorId: string, existingTables: TableItem[]) => {
    const nextNum =
      existingTables.reduce((max, t) => Math.max(max, t.number), 0) + 1;
    const capStr = prompt(`Seat capacity for Table T-${String(nextNum).padStart(2, '0')}:`, '4');
    if (!capStr) return;
    try {
      await api.post(`/owner/floors/${floorId}/tables`, {
        number: nextNum,
        capacity: Math.max(1, Number(capStr) || 4),
      });
      if (selectedBranch) await loadFloorsAndTables(selectedBranch.id);
    } catch (e: any) {
      setMsg(e.message || 'Failed to add table.');
    }
  };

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
        eyebrow="Outlet Configuration"
        title="Branches & Floor Setup"
        subtitle="Manage restaurant identity, active branches, floor sections, and dine-in tables."
        actions={
          <Button onClick={handleSaveProfile} disabled={saving}>
            {saving ? 'Saving...' : 'Save Profile'}
          </Button>
        }
      />

      {msg && (
        <div className="p-3 rounded-lg bg-[#FFF1EB] border border-[#FAD4C5] text-[#B02F00] text-xs font-semibold">
          {msg}
        </div>
      )}

      {/* Restaurant Identity Card */}
      <div className="fm-card p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[#1F1B10]">Brand Profile</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Restaurant Name</label>
            <input
              value={restaurantName}
              onChange={(e) => setRestaurantName(e.target.value)}
              className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
              placeholder="Restaurant Name"
            />
          </div>
          <div>
            <label className="font-semibold text-[#5B4B41] block mb-1">Cuisine Type</label>
            <input
              value={cuisineType}
              onChange={(e) => setCuisineType(e.target.value)}
              className="w-full h-10 px-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00]"
              placeholder="e.g. North Indian, Italian"
            />
          </div>
          <div className="md:col-span-2">
            <label className="font-semibold text-[#5B4B41] block mb-1">Description</label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full p-3 bg-white border border-[#DDD2C3] rounded-lg outline-none focus:border-[#B02F00] resize-none"
              placeholder="Brief tagline shown to diners on PostiKK Aaharr Discover"
            />
          </div>
        </div>
      </div>

      {/* Branches + Real DB Floor Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-4 fm-card p-4 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1F1B10]">Branches ({branches.length})</h2>
            <Button size="sm" variant="outline" onClick={() => setAddingBranch(!addingBranch)}>
              {addingBranch ? 'Cancel' : '+ Add Branch'}
            </Button>
          </div>

          {addingBranch && (
            <form onSubmit={handleAddBranch} className="p-3 rounded-lg bg-[#FBF7EF] border border-[#E7DDD0] space-y-2 text-xs">
              <input
                required
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                placeholder="Branch name (e.g. Bodakdev)"
                className="w-full h-9 px-3 bg-white border border-[#DDD2C3] rounded-md"
              />
              <input
                required
                value={newBranchAddress}
                onChange={(e) => setNewBranchAddress(e.target.value)}
                placeholder="Street address"
                className="w-full h-9 px-3 bg-white border border-[#DDD2C3] rounded-md"
              />
              <Button type="submit" size="sm" className="w-full" disabled={saving}>
                Create Branch
              </Button>
            </form>
          )}

          {branches.length === 0 ? (
            <p className="text-xs text-[#7C665B] py-4">No branches created yet.</p>
          ) : (
            <div className="space-y-2">
              {branches.map((b) => {
                const selected = selectedBranch?.id === b.id;
                return (
                  <button
                    key={b.id}
                    onClick={() => setSelectedBranch(b)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors ${
                      selected
                        ? 'bg-[#FFF1EB] border-[#B02F00]'
                        : 'bg-[#FCF9F3] border-[#E7DDD0] hover:border-[#B02F00]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#1F1B10] truncate">{b.name}</span>
                      <Badge tone={b.isActive ? 'success' : 'neutral'}>
                        {b.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    {b.address && <p className="text-[11px] text-[#7C665B] mt-1 truncate">{b.address}</p>}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-8 space-y-4">
          {selectedBranch ? (
            <>
              <div className="fm-card p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#1F1B10]">
                    Floor & Table Map · {selectedBranch.name}
                  </h2>
                  <p className="text-xs text-[#7C665B]">{selectedBranch.address || 'Configure seating capacity and QR access points'}</p>
                </div>
                <Button size="sm" variant="outline" onClick={handleAddFloor}>
                  + Add Floor
                </Button>
              </div>

              {floors.length === 0 ? (
                <EmptyState
                  icon="table_restaurant"
                  title="No floors in this branch yet"
                  description="Add a dining floor or zone before placing dine-in tables."
                  action={<Button onClick={handleAddFloor}>Add First Floor</Button>}
                />
              ) : (
                floors.map((floor) => (
                  <div key={floor.id} className="fm-card p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-semibold text-[#1F1B10]">{floor.name}</h3>
                        <Badge tone="neutral">{floor.tables.length} tables</Badge>
                      </div>
                      <Button size="sm" variant="secondary" onClick={() => handleAddTable(floor.id, floor.tables)}>
                        + Add Table
                      </Button>
                    </div>

                    {floor.tables.length === 0 ? (
                      <p className="text-xs text-[#7C665B]">No tables on this floor yet.</p>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {floor.tables.map((t) => (
                          <div
                            key={t.id}
                            className="p-3 rounded-lg bg-[#FCF9F3] border border-[#E7DDD0] flex flex-col justify-between gap-2"
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-mono font-bold text-sm text-[#1F1B10] tabular-nums">
                                T-{String(t.number).padStart(2, '0')}
                              </span>
                              <span className="material-symbols-outlined text-[16px] text-[#7C665B]">
                                qr_code_2
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-[#5B4B41]">
                              <span className="tabular-nums">{t.capacity} seats</span>
                              <span className="font-semibold text-[#B02F00]">
                                {t.status === 'AVAILABLE' ? 'Free' : t.status}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </>
          ) : (
            <EmptyState
              icon="storefront"
              title="Select or add a branch"
              description="Choose a branch on the left to manage its floors and tables."
            />
          )}
        </div>
      </div>
    </div>
  );
}
