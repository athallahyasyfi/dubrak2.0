'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { MenuItem, Category, Order } from '@/types';
import { ArrowLeft, Plus, Edit2, Trash2, Tag, ArrowUp, ArrowDown, Power } from 'lucide-react';
import { StaffAuthGate } from '@/components/auth/StaffAuthGate';
import { AdminReportTab } from '@/components/admin/AdminReportTab';
import { CategoryManagerModal } from '@/components/admin/CategoryManagerModal';
import { MenuEditorModal } from '@/components/admin/MenuEditorModal';

const getTodayWIB = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
const getThisMonthWIB = () => getTodayWIB().slice(0, 7);

function AdminDashboardContent() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [activeTab, setActiveTab] = useState<'laporan' | 'menu'>('menu');
  const [dateFilter, setDateFilter] = useState<string>(getTodayWIB);

  // Sakelar Buka / Tutup Toko (Khusus Admin)
  const [storeManualClosed, setStoreManualClosed] = useState(false);
  const [storeWithinHours, setStoreWithinHours] = useState(true);
  const [togglingStore, setTogglingStore] = useState(false);

  // Modals
  const [isMenuModalOpen, setIsMenuModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);

  const fetchMenuData = async () => {
    try {
      const res = await fetch('/api/menu');
      if (res.ok) {
        const data = await res.json();
        setCategories(data.categories || []);
        setMenuItems(data.menuItems || []);
      }
    } catch (err) {
      console.warn('Gagal memuat menu:', err);
    }
  };

  const fetchOrders = async (targetDate: string = dateFilter) => {
    try {
      const query = targetDate && targetDate !== 'ALL' ? `?date=${encodeURIComponent(targetDate)}` : '';
      const res = await fetch(`/api/orders${query}`);
      if (res.ok) {
        const data = await res.json();
        if (data.orders) setOrders(data.orders);
      }
    } catch (err) {
      console.warn(err);
    }
  };

  useEffect(() => {
    fetchMenuData();
    fetch('/api/store-status', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) {
          setStoreManualClosed(Boolean(data.manualClosed));
          setStoreWithinHours(Boolean(data.withinHours));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchOrders(dateFilter);
  }, [dateFilter]);

  const handleToggleStore = async () => {
    const nextClosed = !storeManualClosed;
    const msg = nextClosed
      ? 'Tutup pemesanan online sekarang? Pelanggan tidak akan bisa membuat pesanan sampai dibuka kembali.'
      : 'Buka kembali pemesanan online sekarang?';
    if (!confirm(msg)) return;

    setTogglingStore(true);
    try {
      const res = await fetch('/api/store-status', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manualClosed: nextClosed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal mengubah status toko');
      setStoreManualClosed(Boolean(data.manualClosed));
      setStoreWithinHours(Boolean(data.withinHours));
    } catch (err: any) {
      alert(err.message || 'Gagal mengubah status toko');
    } finally {
      setTogglingStore(false);
    }
  };

  const toggleItemAvailability = async (id: string, currentStatus: boolean) => {
    try {
      const res = await fetch('/api/menu', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, is_available: !currentStatus }),
      });
      if (res.ok) {
        setMenuItems((prev) =>
          prev.map((item) => (item.id === id ? { ...item, is_available: !currentStatus } : item))
        );
      }
    } catch (err) {
      console.warn(err);
    }
  };

  const toggleAdminModifierStock = async (item: MenuItem, groupId: string, optionId: string) => {
    const updatedGroups = (item.modifier_groups || []).map((g) =>
      g.id === groupId
        ? {
            ...g,
            options: g.options.map((opt) =>
              opt.id === optionId ? { ...opt, is_available: opt.is_available === false } : opt
            ),
          }
        : g
    );
    try {
      const res = await fetch('/api/menu', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, modifier_groups: updatedGroups }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Gagal mengubah stok opsi');
      }
      setMenuItems((prev) =>
        prev.map((m) => (m.id === item.id ? { ...m, modifier_groups: updatedGroups } : m))
      );
    } catch (err: any) {
      alert(err.message);
    }
  };

  const moveMenuItem = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= menuItems.length) return;
    const reordered = [...menuItems];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);
    setMenuItems(reordered);
    try {
      await fetch('/api/menu', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderedIds: reordered.map((m) => m.id) }),
      });
    } catch (err) {
      console.warn('Gagal menyimpan urutan menu:', err);
    }
  };

  const handleDeleteMenu = async (id: string, name: string) => {
    if (!confirm(`Hapus menu "${name}"?`)) return;
    try {
      const res = await fetch(`/api/menu?id=${id}`, { method: 'DELETE' });
      if (res.ok) {
        setMenuItems((prev) => prev.filter((item) => item.id !== id));
      } else {
        alert('Gagal menghapus menu');
      }
    } catch (err) {
      console.warn(err);
    }
  };

  const handleDeleteOrder = async (orderId: string, queueCode: string, customerName: string) => {
    if (!confirm(`Hapus transaksi pesanan ${queueCode} (${customerName})?`)) return;
    try {
      const res = await fetch(`/api/orders?id=${encodeURIComponent(orderId)}`, { method: 'DELETE' });
      if (res.ok) {
        setOrders((prev) => prev.filter((o) => o.id !== orderId));
      } else {
        const err = await res.json();
        alert(err.error || 'Gagal menghapus transaksi');
      }
    } catch (e: any) {
      alert(`Terjadi kesalahan: ${e.message}`);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF6F3] text-[#1C1917] flex flex-col">
      {/* Header Admin */}
      <header className="bg-white border-b border-[#E6DCD5] px-6 py-4 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="p-2 rounded-md bg-[#FAF6F3] border border-[#E6DCD5] hover:bg-[#EFE8E2] transition text-[#1C1917]"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="font-bold text-base text-[#1C1917] tracking-tight">
                Admin Kios — Ayam Dubrak!
              </h1>
              <p className="text-xs text-[#78716C]">
                Kelola menu, stok sambal &amp; add-on, dan laporan omzet harian/bulanan.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={handleToggleStore}
              disabled={togglingStore}
              className={`px-3 py-1.5 rounded-md border text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-50 ${
                storeManualClosed
                  ? 'border-red-300 bg-red-50 text-red-700 hover:bg-red-100'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
              }`}
              title={
                storeManualClosed
                  ? 'Toko ditutup manual. Klik untuk membuka kembali (jam operasional 09:45–18:45 WIB).'
                  : storeWithinHours
                    ? 'Toko sedang buka (09:45–18:45 WIB). Klik untuk tutup manual.'
                    : 'Di luar jam operasional (09:45–18:45 WIB). Klik untuk mengunci tutup manual.'
              }
            >
              <Power className="w-3.5 h-3.5" />
              <span>
                {storeManualClosed ? 'Toko Tutup' : storeWithinHours ? 'Toko Buka' : 'Tutup (Jam)'}
              </span>
            </button>

            <div className="flex bg-[#FAF6F3] p-1 rounded-md border border-[#E6DCD5]">
              <button
                onClick={() => setActiveTab('menu')}
                className={`px-3 py-1.5 rounded text-xs font-medium transition ${
                  activeTab === 'menu'
                    ? 'bg-white text-[#1C1917] font-semibold shadow-2xs border border-[#E6DCD5]'
                    : 'text-[#78716C] hover:text-[#1C1917]'
                }`}
              >
                Menu Kios
              </button>
              <button
                onClick={() => setActiveTab('laporan')}
                className={`px-3 py-1.5 rounded text-xs font-medium transition ${
                  activeTab === 'laporan'
                    ? 'bg-white text-[#1C1917] font-semibold shadow-2xs border border-[#E6DCD5]'
                    : 'text-[#78716C] hover:text-[#1C1917]'
                }`}
              >
                Laporan Penjualan
              </button>
            </div>

            {activeTab === 'menu' && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsCategoryModalOpen(true)}
                  className="bg-white hover:bg-[#FAF6F3] text-[#44403C] border border-[#DCD2CB] px-3 py-2 rounded-md text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Tag className="w-3.5 h-3.5 text-[#D9381E]" />
                  <span>Kelola Kategori ({categories.length})</span>
                </button>
                <button
                  onClick={() => {
                    setEditingItem(null);
                    setIsMenuModalOpen(true);
                  }}
                  className="bg-[#D9381E] hover:bg-[#C02E16] text-white px-3.5 py-2 rounded-md text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Tambah Menu</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto w-full p-6 flex-1 pb-20">
        {activeTab === 'menu' ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[#1C1917]">Daftar Menu Kios ({menuItems.length})</h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {menuItems.map((item, idx) => (
                <div
                  key={item.id}
                  className="bg-white rounded-lg p-4 border border-[#E6DCD5] flex flex-col justify-between"
                >
                  <div className="space-y-3">
                    <div className="flex items-start gap-3">
                      <div className="w-16 h-16 rounded-md overflow-hidden bg-[#FAF6F3] border border-[#E6DCD5] shrink-0">
                        {item.image_url ? (
                          <img src={item.image_url} alt={item.name} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center font-semibold text-xs text-[#D9381E]">
                            Dubrak
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-medium text-[#78716C] truncate">
                            {categories.find((c) => c.id === item.category_id)?.name || 'Tanpa Kategori'}
                          </span>
                          <span className="text-[10px] font-mono font-semibold text-[#78716C] bg-[#FAF6F3] px-1.5 py-0.5 rounded border border-[#E6DCD5] shrink-0">
                            #{idx + 1}
                          </span>
                        </div>
                        <h3 className="font-semibold text-sm text-[#1C1917] line-clamp-1">{item.name}</h3>
                        <span className="text-sm font-mono font-semibold text-[#D9381E] tabular-nums block mt-0.5">
                          Rp {item.base_price.toLocaleString('id-ID')}
                        </span>
                      </div>
                    </div>

                    {item.description && (
                      <p className="text-xs text-[#57534E] line-clamp-2 leading-relaxed">{item.description}</p>
                    )}

                    {/* Breakdown Modifiers (1-klik stok Habis/Tersedia) */}
                    {item.modifier_groups && item.modifier_groups.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-[#EFE8E2]">
                        {item.modifier_groups.map((g) => (
                          <div key={g.id} className="text-[11px] text-[#57534E]">
                            <div className="flex items-center justify-between font-semibold text-[#1C1917]">
                              <span>{g.title}</span>
                              <span className="text-[10px] text-[#78716C] font-mono">
                                {g.is_required ? 'Wajib (1)' : 'Opsional'} · {g.options.length} opsi
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1 mt-1">
                              {g.options.map((opt) => (
                                <button
                                  type="button"
                                  key={opt.id}
                                  onClick={() => toggleAdminModifierStock(item, g.id, opt.id)}
                                  title={opt.is_available !== false ? 'Klik untuk tandai Habis' : 'Klik untuk tandai Tersedia'}
                                  className={`px-1.5 py-0.5 rounded text-[10px] border transition ${
                                    opt.is_available !== false
                                      ? 'bg-[#FAF6F3] text-[#44403C] border-[#E6DCD5] hover:border-red-300'
                                      : 'bg-red-50 text-red-600 border-red-200 line-through'
                                  }`}
                                >
                                  {opt.name} {opt.price > 0 && `(+${opt.price / 1000}k)`} {opt.is_available === false && '(Habis)'}
                                </button>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Actions Bar */}
                  <div className="pt-3 mt-3 border-t border-[#EFE8E2] flex items-center justify-between text-xs">
                    <button
                      onClick={() => toggleItemAvailability(item.id, item.is_available)}
                      className={`px-2.5 py-1 rounded text-[11px] font-semibold transition border ${
                        item.is_available
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                      }`}
                    >
                      {item.is_available ? 'Tersedia' : 'Habis'}
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => moveMenuItem(idx, -1)}
                        disabled={idx === 0}
                        className="p-1.5 rounded text-[#78716C] hover:text-[#1C1917] hover:bg-[#FAF6F3] disabled:opacity-30 transition"
                        title="Geser Urutan Naik"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => moveMenuItem(idx, 1)}
                        disabled={idx === menuItems.length - 1}
                        className="p-1.5 rounded text-[#78716C] hover:text-[#1C1917] hover:bg-[#FAF6F3] disabled:opacity-30 transition"
                        title="Geser Urutan Turun"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => {
                          setEditingItem(item);
                          setIsMenuModalOpen(true);
                        }}
                        className="p-1.5 rounded text-[#78716C] hover:text-[#1C1917] hover:bg-[#FAF6F3] transition"
                        title="Edit Menu & Kustomisasi"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeleteMenu(item.id, item.name)}
                        className="p-1.5 rounded text-red-600 hover:text-red-700 hover:bg-red-50 transition"
                        title="Hapus Menu"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <AdminReportTab
            orders={orders}
            dateFilter={dateFilter}
            todayWIB={getTodayWIB()}
            thisMonthWIB={getThisMonthWIB()}
            onDateFilterChange={setDateFilter}
            onDeleteOrder={handleDeleteOrder}
          />
        )}
      </main>

      {isMenuModalOpen && (
        <MenuEditorModal
          key={editingItem?.id || 'new'}
          editingItem={editingItem}
          categories={categories}
          onClose={() => setIsMenuModalOpen(false)}
          onSaved={fetchMenuData}
        />
      )}

      {isCategoryModalOpen && (
        <CategoryManagerModal
          categories={categories}
          menuItems={menuItems}
          onClose={() => setIsCategoryModalOpen(false)}
          onChanged={fetchMenuData}
        />
      )}
    </div>
  );
}

export default function AdminPage() {
  return (
    <StaffAuthGate role="admin" title="Login Admin">
      <AdminDashboardContent />
    </StaffAuthGate>
  );
}
